"""Forex scanner: the code finds setups on M1, M2, M3 and M5, then every AI judges them in one request.
One running Forex trade per pair. Nothing already published is ever changed or moved."""
import threading, time
import ai, engine, room

FRAMES = {"M5": 5}  # M5 has less noise than M1; use {"M1": 1} for the old behaviour
FOREX_AI = False  # False: Forex sends nothing to the AIs, to save the key limits
CONTEXT = (2, 3, 5, 15, 30, 60)  # every one of these trends is shown to the AIs
HIGHER = {"M1": (5, 15), "M2": (5, 15), "M3": (5, 15), "M5": (15, 60)}
import store
WAIT = {"M1": 40, "M2": 48, "M3": 48, "M5": 50}  # seconds the AIs get
scan = {}    # pair -> {"time", "text"}: what happened at the last check
checking = {}  # pair -> code setup the AIs are judging now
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


def candidates(m1, lock, group, signals, due, now, reasons, say=note, skip=busy):
    """Best setup of each pair over the timeframes whose candle just closed."""
    out = []
    for pair in signals:
        if pair in skip:
            continue
        rows = fresh(m1, lock, pair, now)
        if not rows:
            say(pair, "Market closed or no fresh prices")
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
                with lock:
                    recent = [s["result"] for _, s in sorted(signals[pair].items()) if s["result"] in ("TP1", "SL")][-6:]
                best = {"id": f"{pair}-{tf}", "pair": pair, "tf": tf, "setup": setup, "sl": stops[0], "bars": bars,
                        "higher": engine.context([(f"M{m}", group(closed, m)[:-1]) for m in HIGHER[tf]]),
                        "trends": {f"M{m}": {1: "up", -1: "down", 0: "flat"}[engine.trend(bars_m[-120:])]
                                   for m in CONTEXT for bars_m in [group(closed, m)[:-1]] if len(bars_m) >= 22},
                        "recent": ["win" if r == "TP1" else "loss" for r in recent]}
        if best:
            out.append(best)
        elif pair in reasons:
            say(pair, " | ".join(dict.fromkeys(reasons[pair])))
    return out


def publish(job, votes, m1, lock, signals, save, now, code_only=False):
    pair, tf, setup, sl = job["pair"], job["tf"], job["setup"], job["sl"]
    side, d = ("BUY", 1) if setup["side"] == "UP" else ("SELL", -1)
    show, strength, yes, no = (True, setup["strength"], 0, 0) if code_only else ai.decide(setup["side"], setup["strength"], votes)
    note_ = (lambda *a: None) if code_only else note  # Pro never overwrites the Ultra status
    with lock:
        price = m1[pair][max(m1[pair])]["close"]
        risk = (price - sl) * d
        if abs(price - setup["price"]) > setup["atr"] or risk <= 0:
            return note_(pair, f"{tf} {side}: price moved away before entry")
        tp = round(price + d * 3 * risk, 5)  # always 1:3
        when = int(now) // 60 * 60 + 60
        if not show:
            return note_(pair, f"{tf} {side} not sent: {yes} AI agreed, {no} against, {len(ai.team()) - yes - no} no answer (at least {ai.MIN_AGREE} must agree)")
        reason = blocked(signals[pair], setup, tf, now)
        if reason:
            return note_(pair, f"{tf} {side} not sent: {reason}")
        signals[pair][when] = {
            "time": when, "tf": tf, "side": side, "entry": price, "sl": sl, "tp": [tp], "lv": [tp], "plan": {"tp": tp},
            "moves": [], "result": "Running", "alt": {}, "why": setup["why"], "kind": setup["kind"],
            "strength": strength, "code": setup["strength"], "verified": True, "made": now, "spread": engine.SPREAD.get(pair, 0.00012), "asked": [] if code_only else ai.team(), "source": f"{tf} {setup['kind']}",
            "votes": [{**v, "vote": {"UP": "BUY", "DOWN": "SELL"}.get(v["vote"], "WAIT")} for v in votes]}
    note_(pair, f"{tf} {side} signal, strength {strength}%")
    save()


def judge_and_publish(jobs, seconds, m1, lock, signals, save):
    begin = time.time()
    try:
        items = [{"id": j["id"], "market": "forex", "pair": j["pair"], "timeframe": j["tf"], 
                  "price": j["setup"]["price"], "stop_distance": round(abs(j["setup"]["price"] - j["sl"]), 5), "indicators": engine.facts(j["bars"]),
                  "higher_timeframes": j["higher"], "trend_by_timeframe": j["trends"], "recent_results": j["recent"],
                  "candles": [[c["open"], c["high"], c["low"], c["close"]] for c in j["bars"][-15:]]} for j in jobs]
        checking.update({j["pair"]: {"pair": j["pair"], "tf": j["tf"], "until": time.time() + seconds} for j in jobs})
        votes = room.judge("fx", [(j["id"], j["pair"], j["tf"], j["setup"]["side"]) for j in jobs], items, seconds)
        for job in jobs:
            try:
                publish(job, votes[job["id"]], m1, lock, signals, save, time.time())
            except Exception as error:
                note(job["pair"], "Check failed: " + type(error).__name__)
            taken = any(s.get("made", 0) >= begin for s in list(signals[job["pair"]].values()))
            room.close("fx", job["pair"], job["tf"], taken, "" if taken else scan.get(job["pair"], {}).get("text", ""))
    except Exception as error:
        print("council error", type(error).__name__, error, flush=True)
        for j in jobs:
            note(j["pair"], "Check failed: " + type(error).__name__)
            room.close("fx", j["pair"], j["tf"], False, scan[j["pair"]]["text"])
    finally:
        for j in jobs:
            checking.pop(j["pair"], None)
        busy.difference_update(j["pair"] for j in jobs)


def run(m1, lock, group, signals, save, pro):
    last = {}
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
                chosen = store.mode()
                try:  # Pro: published at once, never waits for AI
                    for job in (candidates(m1, lock, group, pro, due, now, {}, lambda *a: None, ()) if chosen == "pro" else []):
                        publish(job, [], m1, lock, pro, save, time.time(), True)
                except Exception as error:
                    print("pro error", type(error).__name__, error, flush=True)
                reasons = {}
                jobs = candidates(m1, lock, group, signals, due, now, reasons) if chosen == "ultra" and FOREX_AI else []
                if jobs and ai.ready() < ai.MIN_AGREE:
                    for job in jobs:
                        note(job["pair"], f"Setup found, but only {ai.ready()} AI ready, others offline or rate limited ({ai.MIN_AGREE} must agree)")
                    jobs = []
                if jobs:
                    busy.update(j["pair"] for j in jobs)
                    threading.Thread(target=judge_and_publish, daemon=True,
                                     args=(jobs, min(WAIT[j["tf"]] for j in jobs), m1, lock, signals, save)).start()
        except Exception as error:
            print("scanner error", type(error).__name__, error, flush=True)
        time.sleep(1)
