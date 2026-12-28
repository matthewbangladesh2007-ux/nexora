"""Every AI reads every market on its own, then they see each other's picks and vote again.
The Power level is set on /dashboard, and HOLD / SKIP is not counted: one side must lead by the chosen Power level."""
import json, os, re, time, threading
from concurrent.futures import ThreadPoolExecutor, wait
import ai, binary, engine

TFS = [t for t in os.getenv("COUNCIL_TFS", "M5,M15").replace(" ", "").split(",") if t in binary.TFS]
pool = ThreadPoolExecutor(60)

def parse(raw):
    raw = re.sub(r"<think>.*?</think>", "", raw, flags=re.S)
    found = json.loads(raw[raw.index("{"):raw.rindex("}") + 1])["picks"]
    return {(p["pair"], p["side"]): p for p in found if p.get("side") in ("UP", "DOWN")}

def round_(team, text, seconds):
    jobs = {pool.submit(lambda s=s: parse(ai.ask(*s["use"], text))): s["name"] for s in team}
    done, _ = wait(jobs, timeout=seconds)
    return {jobs[j]: j.result() for j in done if not j.exception()}

def meet(data, tf, first=22, second=18, market="binary", extra=None):
    """data: {pair: candles}. Returns ([(pair, side, votes)], number of AIs that answered)."""
    team = [s for s in list(ai.state.values()) if s["online"]][:10]
    if len(team) < ai.need[market] or not data:
        return [], 0
    candles = {p: [[c["open"], c["high"], c["low"], c["close"]] for c in r[-15:]] for p, r in data.items()}
    reply = 'Reply only JSON: {"picks":[{"pair":"..","side":"UP|DOWN","conf":0-100,"reason":"short English"}]}'
    a = round_(team, f"You are a strict {tf} analyst. Candles [open,high,low,close], oldest first, last one still forming: "
               f"{json.dumps(candles)}. Indicators and higher timeframes: {json.dumps({p: {**ai.indicators(r), **(extra or {}).get(p, {})} for p, r in data.items()})}. {ai.RULES}Pick only markets where the NEXT {tf} candle has a clear direction; an empty list is fine. " + reply, first)
    count = {}
    for picks in a.values():
        for key in picks:
            count[key] = count.get(key, 0) + 1
    short = [k for k, n in count.items() if n >= min(2, ai.need[market]) and k[0] in data]
    if not short:
        return [], len(a)
    talk = [{"pair": p, "side": d, "arguments": [f"{n}: {v[p, d].get('reason', '')}"[:120] for n, v in a.items() if (p, d) in v]} for p, d in short]
    b = {**a, **round_(team, f"Your team proposed these for the next {tf} candle: {json.dumps(talk)}. Candles: "
               f"{json.dumps({p: candles[p] for p, _ in short})}. Indicators: {json.dumps({p: ai.indicators(data[p]) for p, _ in short})}. {ai.RULES}Challenge the arguments, then list only the proposals you truly agree with. " + reply, second)}
    out = []
    for pair, side in short:
        yes = [n for n, v in b.items() if (pair, side) in v]
        other = "DOWN" if side == "UP" else "UP"
        against = [n for n, v in b.items() if (pair, other) in v and n not in yes]
        no = len(against)
        if len(yes) - no >= ai.need[market]:
            votes = []
            for n in b:
                pick = side if n in yes else other if n in against else None
                said = b[n][pair, pick] if pick else {}
                votes.append({"name": n, "role": "council", "vote": pick or "SKIP",
                              "conf": max(0, min(100, int(said.get("conf") or 0))),
                              "reasons": [str(said.get("reason", ""))[:140]] if pick else []})
            out.append((pair, side, votes))
        said = lambda n, d: {"name": n, "vote": d, "conf": b[n].get((pair, d), {}).get("conf", 0), "reasons": [str(b[n].get((pair, d), {}).get("reason", ""))[:140]]}
        ai.tally(market, pair, [said(n, side) for n in yes] + [said(n, other) for n in against]
                 + [{"name": n, "vote": "SKIP", "conf": 0} for n in b if n not in yes and n not in against])
    return out, len(a)

def fresh(m1, lock):
    with lock:
        base = {p: [c for _, c in sorted(m1[p].items())][-1500:] for p in m1}
    return {p: r for p, r in base.items() if len(r) > 300 and time.time() - r[-1]["time"] < 90}

def rested(tf, pair, span):
    if any(s["pair"] == pair and s["tf"] == tf and time.time() - s["time"] < 3 * span for s in binary.signals):
        return False
    if binary.weak(pair, tf):
        return False
    done = [s for s in binary.signals if s["pair"] == pair and s["tf"] == tf and s["result"] in ("WIN", "LOSS")][-2:]
    return not (len(done) == 2 and all(s["result"] == "LOSS" for s in done) and time.time() - done[-1]["time"] < 10 * span)

def binary_round(tf, start, m1, lock, group):
    span = binary.TFS[tf] * 60
    data = {p: binary.rows_for(tf, p, r, group) for p, r in fresh(m1, lock).items() if p not in binary.SKIP and rested(tf, p, span)}
    data = {p: r for p, r in data.items() if r and r[-1]["time"] == start}
    higher = {p: {f"{t}_trend": engine.trend(rows) for t in ("M15", "H1") for rows in [binary.rows_for(t, p, fresh(m1, lock).get(p, []), group)] if rows} for p in data}
    found, answered = meet(data, tf, extra=higher)
    # if fewer than 4 AIs answer, the rule scanner takes this timeframe back
    binary.taken.add(tf) if answered >= 4 else binary.taken.discard(tf)
    if time.time() > start + span - 8:
        return
    for pair, side, votes in found:
        if not any(s["pair"] == pair and s["tf"] == tf and s["time"] == start + span for s in binary.signals):
            binary.signals.append({"pair": pair, "tf": tf, "side": side, "time": start + span, "made": int(time.time()),
                                   "why": ["AI council agreed"], "votes": votes, "result": "Running"})
            binary.save()
    if answered:
        binary.note[tf] = f"AI council: {len(found)} agreed signal(s)" if found else "AI council: no agreement this candle"

def forex_round(m1, lock, group, signals, save):
    data = {p: r[:-1] for p, r in fresh(m1, lock).items()}  # closed M1 candles
    for pair, side, votes in meet(data, "M1", 25, 18, "forex", {p: {m: ai.indicators(group(r, n)) for m, n in (("M5", 5), ("M15", 15))} for p, r in data.items()})[0]:
        with lock:
            own = signals[pair].values()
            side, d = ("BUY", 1) if side == "UP" else ("SELL", -1)
            if any((s["result"] == "Running" and s["side"] == side) or time.time() - s.get("exitTime", 0) < 600 for s in own):
                continue
            price, risk = m1[pair][max(m1[pair])]["close"], 2 * engine.atr(data[pair])
            if risk <= 0:
                continue
            tp, when = round(price + d * 3 * risk, 5), int(time.time()) // 60 * 60 + 60
            engine.close_previous(signals[pair], price, time.time())
            signals[pair][when] = {"time": when, "side": side, "entry": price, "sl": round(price - d * risk, 5), "tp": [tp], "lv": [tp],
                                   "plan": {"tp": tp}, "moves": [], "result": "Running", "alt": {}, "why": ["AI council agreed"],
                                   "votes": [{**v, "vote": {"UP": "BUY", "DOWN": "SELL"}.get(v["vote"], "WAIT")} for v in votes], "source": "AI council"}
        save()

def run(m1, lock, group, signals, save):
    last = {}
    while True:
        now = time.time()
        for tf in TFS:
            span = binary.TFS[tf] * 60
            start = int(now) // span * span
            if 45 < start + span - now <= 58 and last.get(tf) != start:
                last[tf] = start
                threading.Thread(target=binary_round, args=(tf, start, m1, lock, group), daemon=True).start()
        if int(now) // 180 != last.get("fx") and now % 180 > 5:
            last["fx"] = int(now) // 180
            threading.Thread(target=forex_round, args=(m1, lock, group, signals, save), daemon=True).start()
        time.sleep(1)
