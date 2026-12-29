"""Forex scanner: the code finds setups on M1, M2, M3 and M5, then every AI judges them in one request.
One running Forex trade per pair. Nothing already published is ever changed or moved."""
import json, os, threading, time
import ai, engine

FRAMES = {"M1": 1, "M2": 2, "M3": 3, "M5": 5}
HIGHER = {"M1": (5, 15), "M2": (5, 15), "M3": (5, 15), "M5": (15, 60)}
WAIT = {"M1": 20, "M2": 25, "M3": 25, "M5": 30}  # seconds the AIs get
STORE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "shadow.json")
scan = {}    # pair -> {"time", "text"}: what happened at the last check
shadow = []  # every code setup, shown or not, to compare "code only" with "code + AI"
busy = set()  # pairs waiting for the AIs


def note(pair, text):
    if scan.get(pair, {}).get("text") != text:
        print("scan", pair, text, flush=True)
    scan[pair] = {"time": int(time.time()), "text": text}


def fresh(m1, lock, pair, now):
    with lock:
        rows = [c for _, c in sorted(m1[pair].items())]
    return rows if rows and now - rows[-1]["time"] < 150 else []


def bias(m1, lock, pair):
    """Currency strength over the last 30 minutes, -1..1. Positive: the first currency is stronger."""
    total, count = {}, {}
    with lock:
        for name, book in m1.items():
            if name in ("BTCUSD", "XAUUSD") or len(book) < 31:
                continue
            times = sorted(book)[-31:]
            change = (book[times[-1]]["close"] / book[times[0]]["close"] - 1) * 100
            for ccy, x in ((name[:3], change), (name[3:], -change)):
                total[ccy] = total.get(ccy, 0) + x
                count[ccy] = count.get(ccy, 0) + 1
    value = {c: total[c] / count[c] for c in total}
    if pair[:3] not in value or pair[3:] not in value:
        return 0
    return max(-1, min(1, (value[pair[:3]] - value[pair[3:]]) / 0.05))


def blocked(rows_of_pair, setup, tf, now):
    """Reason why this pair takes no new trade right now, or None."""
    trades = sorted(rows_of_pair.values(), key=lambda s: s["time"])
    if any(s["result"] == "Running" for s in trades):
        return "Following the running signal"
    ended = [s for s in trades if s["result"] in ("TP1", "SL")]
    ended.sort(key=lambda s: s.get("exitTime", 0))
    if not ended:
        return None
    last = ended[-1]
    if len(ended) >= 2 and all(s["result"] == "SL" for s in ended[-2:]) and now - last.get("exitTime", 0) < 900:
        return "Resting 15 minutes after two losses"
    if now - last.get("exitTime", 0) < 60 * FRAMES[tf]:
        return "Waiting one candle after the last trade"
    side = "BUY" if setup["side"] == "UP" else "SELL"
    if last["result"] == "SL" and now - last.get("exitTime", 0) < 1800 and last["side"] == side \
            and last.get("tf") == tf and last.get("kind") == setup["kind"]:
        return "Same setup just lost here, waiting for a new reason"
    return None


def candidates(m1, lock, group, signals, due, now, reasons):
    """Best setup of each pair over the timeframes whose candle just closed."""
    out = []
    for pair in signals:
        if pair in busy:
            continue
        rows = fresh(m1, lock, pair, now)
        if not rows:
            note(pair, "Market closed or no fresh prices")
            continue
        closed = [c for c in rows if c["time"] < int(now) // 60 * 60]
        with lock:
            for s in signals[pair].values():
                if s["result"] == "Running" and len(closed) > 30:
                    engine.manage(s, closed, group, int(now) // 60 * 60)
        best = None
        for tf in due:
            minutes = FRAMES[tf]
            bars = [c for c in group(closed, minutes) if c["time"] + minutes * 60 <= now]
            setup, why = engine.analyse(bars, pair, "forex", [group(closed, m)[:-1] for m in HIGHER[tf]],
                                        closed, bias(m1, lock, pair), now)
            if not setup:
                reasons.setdefault(pair, []).append(f"{tf}: {why}")
                continue
            stops = engine.stop_and_target(bars, setup, pair)
            if not stops:
                reasons.setdefault(pair, []).append(f"{tf}: safe stop would be too far")
                continue
            with lock:
                stop_reason = blocked(signals[pair], setup, tf, now)
            if stop_reason:
                reasons.setdefault(pair, []).append(stop_reason)
                continue
            if not best or setup["strength"] > best["setup"]["strength"]:
                best = {"id": f"{pair}-{tf}", "pair": pair, "tf": tf, "setup": setup, "sl": stops[0], "bars": bars}
        if best:
            out.append(best)
        elif pair in reasons:
            note(pair, " | ".join(dict.fromkeys(reasons[pair])))
    return out


def publish(job, votes, m1, lock, signals, save, now):
    pair, tf, setup, sl = job["pair"], job["tf"], job["setup"], job["sl"]
    side, d = ("BUY", 1) if setup["side"] == "UP" else ("SELL", -1)
    show, verified, strength, yes, no = ai.decide(setup["side"], setup["strength"], votes)
    with lock:
        price = m1[pair][max(m1[pair])]["close"]
        risk = (price - sl) * d
        if abs(price - setup["price"]) > setup["atr"] or risk <= 0:
            return note(pair, f"{tf} {side}: price moved away before entry")
        tp = round(price + d * 3 * risk, 5)  # always 1:3
        when = int(now) // 60 * 60 + 60
        shadow.append({"pair": pair, "tf": tf, "side": side, "time": when, "entry": price, "sl": sl, "tp": [tp],
                       "shown": show, "verified": verified, "result": "Running"})
        del shadow[:-600]
        if not show:
            return note(pair, f"{tf} {side} {setup['strength']}% hidden: AI agreed {yes}, against {no}")
        if blocked(signals[pair], setup, tf, now):
            return
        signals[pair][when] = {
            "time": when, "tf": tf, "side": side, "entry": price, "sl": sl, "tp": [tp], "lv": [tp], "plan": {"tp": tp},
            "moves": [], "result": "Running", "alt": {}, "why": setup["why"], "kind": setup["kind"],
            "strength": strength, "code": setup["strength"], "verified": verified, "source": f"{tf} {setup['kind']}",
            "votes": [{**v, "vote": {"UP": "BUY", "DOWN": "SELL"}.get(v["vote"], "WAIT")} for v in votes]}
    note(pair, f"{tf} {side} signal, strength {strength}%" + ("" if verified else " (not AI verified)"))
    save()


def judge_and_publish(jobs, seconds, m1, lock, signals, save):
    try:
        items = [{"id": j["id"], "market": "forex", "pair": j["pair"], "timeframe": j["tf"], "proposed": j["setup"]["side"],
                  "entry": j["setup"]["price"], "stop": j["sl"], "why": j["setup"]["why"], "indicators": engine.facts(j["bars"]),
                  "candles": [[c["open"], c["high"], c["low"], c["close"]] for c in j["bars"][-20:]]} for j in jobs]
        votes = ai.judge(items, seconds)
        for job in jobs:
            try:
                publish(job, votes[job["id"]], m1, lock, signals, save, time.time())
            except Exception as error:
                note(job["pair"], "Check failed: " + type(error).__name__)
    finally:
        busy.difference_update(j["pair"] for j in jobs)


def settle(m1, lock, outcome):
    """Follows the comparison list exactly like real trades."""
    with lock:
        for s in shadow:
            if s["result"] == "Running" and s["pair"] in m1:
                s.update({k: v for k, v in outcome(s, [c for _, c in sorted(m1[s["pair"]].items())]).items()
                          if k in ("result", "exitTime")})


def compare():
    def rate(rows):
        done = [s for s in rows if s["result"] in ("TP1", "SL")]
        return {"closed": len(done), "won": sum(s["result"] == "TP1" for s in done)}
    rows = list(shadow)
    return {"code": rate(rows), "ai": rate([s for s in rows if s["shown"] and s["verified"]]),
            "hidden": rate([s for s in rows if not s["shown"]])}


def run(m1, lock, group, signals, save, outcome):
    try:
        with open(STORE) as f:
            shadow.extend(json.load(f))
    except (OSError, ValueError):
        pass
    last, saved = {}, 0
    while True:
        try:
            now = time.time()
            due = []
            for tf, minutes in FRAMES.items():
                slot = int(now - 3) // (minutes * 60)  # 3 s for the closing price to arrive
                if last.get(tf) != slot:
                    last[tf] = slot
                    due.append(tf)
            if due:
                reasons = {}
                jobs = candidates(m1, lock, group, signals, due, now, reasons)
                if jobs:
                    busy.update(j["pair"] for j in jobs)
                    threading.Thread(target=judge_and_publish, daemon=True,
                                     args=(jobs, min(WAIT[j["tf"]] for j in jobs), m1, lock, signals, save)).start()
            if now - saved > 30:
                saved = now
                settle(m1, lock, outcome)
                with open(STORE, "w") as f:
                    json.dump(shadow, f)
        except Exception as error:
            print("scanner error", type(error).__name__, error, flush=True)
        time.sleep(1)
