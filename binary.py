"""Binary UP/DOWN, one M1 candle. Separate from the Forex engine. No martingale.
35 s before a candle opens: ask the AIs. Publish as soon as they answer, at the latest 18 s before. Never edited afterwards."""
import json, os, threading, time
from concurrent.futures import ThreadPoolExecutor, wait
import ai, engine

STORE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "binary.json")
GRID = {"XAUUSD": 5, "USDJPY": 0.25}
SKIP = {"BTCUSD", "XAUUSD"}  # not offered in Binary; Forex keeps them
signals, pending, note, history = [], {}, {}, {}
TFS = {"M1": 1, "M2": 2, "M3": 3, "M5": 5, "M10": 10, "M15": 15, "H1": 60}
INTERVAL = {"M5": "5min", "M10": "5min", "M15": "15min", "H1": "1h"}
pool = ThreadPoolExecutor(60)
taken = set()  # timeframes the AI council is handling

def find(pair, rows, group, period=1):
    """rows: M1 candles, the last one still forming. Returns (side, score, why) or None."""
    if len(rows) < 300:
        return None
    last, prev = rows[-1], rows[-2]
    a, size = engine.atr(rows[:-1]), last["high"] - last["low"]
    if a <= 0 or not 0.4 * a <= size <= 2.5 * a:
        return None
    price, m5 = last["close"], group(rows[:-1], 5 * period)[:-1]
    ema21 = engine.ema([c["close"] for c in rows[-120:]], 21)
    step = GRID.get(pair, 0.0025)
    best = None
    for d, side in ((1, "UP"), (-1, "DOWN")):
        tip = last["low"] if d > 0 else last["high"]
        wick = (min(last["open"], price) - tip if d > 0 else tip - max(last["open"], price)) / size
        engulf = (price - last["open"]) * d > 0 and (prev["close"] - prev["open"]) * d < 0 and (price - prev["open"]) * d > 0
        # momentum: a strong candle closing past the previous one, only with the higher trend
        push = (price - last["open"]) * d > 0.6 * size and (price - prev["high" if d > 0 else "low"]) * d > 0 and engine.trend(m5) == d
        if (price - last["open"]) * d <= 0 or not (wick >= 0.3 or engulf or push):
            continue
        near = lambda values: any(abs(tip - v) <= 0.35 * a and (price - v) * d > 0 for v in values)
        short = near(engine.levels(rows[-121:-1], -d))
        long = near(engine.levels(m5[-150:], -d))
        round_no = near([round(tip / step) * step])
        trend = engine.trend(m5) == d
        pullback = trend and (tip - ema21) * d <= 0.3 * a and (price - ema21) * d > 0
        if not (short or long or round_no or pullback or push):
            continue
        if any(0 < (v - price) * d < 0.5 * a for v in engine.levels(m5[-150:], d)):
            continue  # a strong opposite level is right in front
        parts = [(short, 2, "short term level"), (long, 3, "higher timeframe level"), (round_no, 1, "round number"),
                 (trend, 1, "higher timeframe trend"), (pullback, 2, "trend pullback"), (push, 1, "momentum")]
        score = 1 + sum(p for ok, p, _ in parts if ok)
        if trend and score >= 4 and (not best or score > best[1]):
            best = (side, score, ["Engulfing" if engulf else "Wick rejection" if wick >= 0.3 else "Breakout candle"] + [t for ok, _, t in parts if ok])
    return best

def team(pair, start):
    """All online AIs (up to 10), so every vote is counted."""
    online = [s for s in ai.state.values() if s["online"]]
    k = (int(start) // 60 + sum(map(ord, pair))) % max(len(online), 1)
    return (online[k:] + online[:k])[:10]

def ask(pair, tf, job, rows):
    text = (f"Binary option review on {pair}. Proposal: {job['side']} for exactly the NEXT {tf} candle. Evidence: {job['why']}. "
            f"{tf} candles [open,high,low,close], oldest first, the last one is still forming: "
            f"{[[c['open'], c['high'], c['low'], c['close']] for c in rows[-40:]]}. Indicators: {ai.indicators(rows)}. {ai.RULES}"
            'Judge fairly: vote the opposite direction only if it is clearly more likely, SKIP if neither is clear. Reply only JSON: {"vote":"UP|DOWN|SKIP","conf":0-100,"reason":"short English"}')
    def one(st):
        f = ai.read_json(ai.ask(*st["use"], text))
        return {"name": st["name"], "vote": f["vote"], "conf": max(0, min(100, int(f.get("conf") or 0))), "reasons": [str(f.get("reason", ""))[:140]]}
    jobs = [pool.submit(one, s) for s in team(pair, job["start"])]
    done, _ = wait(jobs, timeout=24)  # late answers are ignored
    job["votes"] = [j.result() for j in done if not j.exception() and j.result()["vote"] in ("UP", "DOWN", "SKIP")]
    job["ready"] = True

def rows_for(tf, pair, m1rows, group):
    period = TFS[tf]
    if tf not in INTERVAL:
        return group(m1rows, period)
    old = history.get((pair, tf))
    if not old:
        return []
    for c in group(m1rows, period)[1:]:  # keep the loaded history current from live M1 prices
        old[c["time"]] = c
    return [old[t] for t in sorted(old)][-500:]

def weak(pair, tf):
    """True when the last 24 hours show this pair on this timeframe, or the whole timeframe, losing."""
    cut = time.time() - 86400
    done = [s for s in signals if s["tf"] == tf and s["time"] >= cut and s["result"] in ("WIN", "LOSS")]
    for rows, least in (([s for s in done if s["pair"] == pair][-8:], 4), (done[-20:], 10)):
        if len(rows) >= least and sum(s["result"] == "WIN" for s in rows) * 2 < len(rows):
            # not for ever: one new try after 12 candles (at least 30 minutes)
            return time.time() - rows[-1]["time"] < max(1800, 12 * TFS[tf] * 60)
    return False

def load_history(fetch, pairs, group):
    while True:
        for tf, interval in INTERVAL.items():
            for pair in pairs:
                if pair not in SKIP and (pair, tf) not in history:
                    try:
                        rows = fetch(pair, interval, 1000 if tf == "M10" else 500)
                        if tf == "M10":
                            rows = group(rows, 10)
                        if rows:
                            history[pair, tf] = {c["time"]: c for c in rows}
                    except Exception as error:
                        print("binary history", pair, tf, type(error).__name__, flush=True)
                    time.sleep(10)  # stay inside the data plan's per minute limit
        time.sleep(30)

def step(m1, lock, group, now):
    with lock:
        base = {p: [c for _, c in sorted(m1[p].items())][-1500:] for p in m1 if p not in SKIP}
    for tf, period in TFS.items():
        span = period * 60
        start = int(now) // span * span
        left = start + span - now
        data = {p: rows_for(tf, p, r, group) for p, r in base.items()}
        for s in signals:  # settle
            if s["tf"] == tf and s["result"] == "Running" and now >= s["time"] + span + 2:
                rows = data.get(s["pair"]) or []
                bar = next((c for c in rows if c["time"] == s["time"]), None)
                if bar and rows[-1]["time"] > s["time"]:
                    move = (bar["close"] - bar["open"]) * (1 if s["side"] == "UP" else -1)
                    s.update(entry=bar["open"], exit=bar["close"], result="WIN" if move > 0 else "LOSS" if move < 0 else "DRAW")
                    save()
                elif now > s["time"] + span + 600:
                    s["result"] = "NO DATA"
        live = {p: r for p, r in data.items() if r and r[-1]["time"] == start and base[p] and now - base[p][-1]["time"] < 90}
        if 38 < left <= 45 and pending.get(tf) != start:
            pending[tf] = start  # one scan per candle, every pair on its own
            busy = {s["pair"] for s in signals if s["tf"] == tf and s["time"] >= start - 2 * span}
            busy.update(p for p in live if weak(p, tf))
            for p in list(live):  # two losses in a row: rest this pair for 10 candles
                done = [s for s in signals if s["pair"] == p and s["tf"] == tf and s["result"] in ("WIN", "LOSS")][-2:]
                if len(done) == 2 and all(s["result"] == "LOSS" for s in done) and now - done[-1]["time"] < 10 * span:
                    busy.add(p)
            found = sorted(((f[1], p, f) for p, r in live.items() if p not in busy for f in [find(p, r, group, period)] if f), reverse=True)
            note[tf] = "Checking " + ", ".join(p for _, p, _ in found) if found else "No clean setup right now"
            for rank, (score, pair, (side, _, why)) in enumerate(found):
                job = pending[tf, pair] = {"start": start, "pair": pair, "side": side, "why": why, "score": score, "votes": []}
                if rank >= (1 if period == 1 else 2):  # save AI quota for the higher timeframes
                    job["ready"] = True
                    continue
                threading.Thread(target=ask, args=(pair, tf, job, live[pair]), daemon=True).start()
        for pair in list(live):
            job = pending.get((tf, pair))
            if not job or job["start"] != start or job.get("done") or not (job.get("ready") or left <= 18):
                continue
            job["done"] = True
            side, votes = job["side"], list(job["votes"])
            again = find(pair, live[pair], group, period)
            if votes:
                ai.tally("binary", pair, votes)
            lead = ai.winner(votes, "binary")  # power level set on /dashboard
            if left < 10:
                note[tf] = f"{pair} skipped: too late to send"
            elif not again or again[0] != side:
                note[tf] = f"{pair} skipped: the setup faded"
            elif any(s["pair"] == pair and s["tf"] == tf and s["time"] == start + span for s in signals):
                pass  # the council already sent this one
            elif not lead:
                up, down, _ = ai.count(votes)
                note[tf] = f"{pair} skipped: UP {up}, DOWN {down}, lead of {ai.need['binary']} needed"
            else:
                why = again[2] if lead == side else ["AI majority voted against the scanner setup"]
                signals.append({"pair": pair, "tf": tf, "side": lead, "time": start + span, "made": int(now),
                                "why": why, "votes": votes, "result": "Running"})
                note[tf] = f"{pair} {lead} signal"
                save()

def view():
    cut = time.time() - 86400
    return {"now": time.time(), "notes": note, "signals": [s for s in signals if s["time"] >= cut and s["pair"] not in SKIP]}

def save():
    with open(STORE, "w") as f:
        json.dump(view()["signals"], f)

def run(m1, lock, group, fetch):
    try:
        with open(STORE) as f:
            signals.extend({"tf": "M1", **s} for s in json.load(f))
    except (OSError, ValueError):
        pass
    threading.Thread(target=load_history, args=(fetch, list(m1), group), daemon=True).start()
    while True:
        try:
            step(m1, lock, group, time.time())
        except Exception as error:
            print("binary error", type(error).__name__, error, flush=True)
        time.sleep(0.5)
