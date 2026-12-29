"""Binary UP/DOWN for the next candle. No martingale.
The AIs are asked early enough to answer; the code checks the newest price again just before showing.
A published signal is never edited."""
import json, os, threading, time
import ai, engine, room, store

STORE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "binary.json")
CHOICE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "tf.json")
SKIP = {"BTCUSD", "XAUUSD"}  # not offered in Binary; Forex keeps them
signals, note, history, pending = [], {}, {}, {}
checking = {}  # (tf, pair) -> code setup the AIs are judging now
TFS = {"M1": 1, "M2": 2, "M3": 3, "M5": 5, "M10": 10, "M15": 15, "H1": 60}
INTERVAL = {"M5": "5min", "M10": "5min", "M15": "15min", "H1": "1h"}
HIGHER = {"M1": ("M5", "M15"), "M2": ("M5", "M15"), "M3": ("M5", "M15"), "M5": ("M15", "H1"),
          "M10": ("M15", "H1"), "M15": ("H1",), "H1": ()}
# seconds left in the candle: (ask the AIs, stop taking answers, check again and show)
# Asked late so they judge an almost finished candle; short candles get the latest signal.
CLOCK = {"M1": (40, 7, 5), "M2": (45, 9, 7), "M3": (45, 9, 7), "M5": (45, 12, 10),
         "M10": (50, 14, 12), "M15": (50, 14, 12), "H1": (60, 17, 15)}


def load_on():
    try:
        with open(CHOICE) as f:
            return [t for t in TFS if t in json.load(f)]
    except (OSError, ValueError, TypeError):
        first = os.getenv("BINARY_TF", "M1").upper().split(",")
        return [t for t in TFS if t in first]


on = load_on()  # timeframes that give Binary signals


def choose(frames):
    """Turns timeframes on or off. Results of signals already sent are still followed."""
    on[:] = [t for t in TFS if t in frames]
    store.write(CHOICE, lambda: list(on))
    return list(on)


def rows_for(tf, pair, m1rows, group):
    period = TFS[tf]
    if tf not in INTERVAL:
        return group(m1rows, period)
    old = history.get((pair, tf))
    if not old:
        return group(m1rows, period) if tf in ("M5", "M15") else []
    for c in group(m1rows, period)[1:]:  # keep the loaded history current from live M1 prices
        old[c["time"]] = c
    return [old[t] for t in sorted(old)][-500:]


def look(tf, pair, m1rows, group, now):
    rows = rows_for(tf, pair, m1rows, group)
    higher = [rows_for(t, pair, m1rows, group) for t in HIGHER[tf]]
    setup, why = engine.analyse(rows, pair, "binary", higher, m1rows, 0, now)
    return rows, setup, why


def resting(pair, tf, now):
    done = [s for s in signals if s["pair"] == pair and s["tf"] == tf and s["result"] in ("WIN", "LOSS")][-2:]
    return len(done) == 2 and all(s["result"] == "LOSS" for s in done) and now - done[-1]["time"] - TFS[tf] * 60 < 900


def ask_team(tf, jobs, seconds):
    try:
        items = [{"id": j["pair"], "market": "binary", "pair": j["pair"], "timeframe": tf, 
                  "indicators": engine.facts(j["rows"]),
                  "higher_timeframes": j["higher"], "recent_results": j["recent"],
                  "candles": [[c["open"], c["high"], c["low"], c["close"]] for c in j["rows"][-15:]]} for j in jobs]
        checking.update({(tf, j["pair"]): {"pair": j["pair"], "tf": tf, "until": time.time() + seconds} for j in jobs})
        votes = room.judge("bin", [(j["pair"], j["pair"], tf, j["setup"]["side"]) for j in jobs], items, seconds)
        for j in jobs:
            j["votes"] = votes[j["pair"]]
    finally:
        for j in jobs:
            checking.pop((tf, j["pair"]), None)
            j["ready"] = True


def publish(tf, start, job, m1rows, group, now):
    pair, side, span = job["pair"], job["setup"]["side"], TFS[tf] * 60
    _, again, why = look(tf, pair, m1rows, group, now)
    if not again or again["side"] != side:
        note[tf] = f"{pair} cancelled at the last check: " + ("direction changed" if again else why)
        return
    votes = job.get("votes", [])
    show, strength, yes, no = ai.decide(side, again["strength"], votes)
    row = {"pair": pair, "tf": tf, "side": side, "time": start + span, "made": int(now), "result": "Running"}
    if not show:
        note[tf] = f"{pair} {side} not sent: {yes} AI agreed, {no} against, {len(ai.team()) - yes - no} no answer (at least {ai.MIN_AGREE} must agree)"
        return
    if any(s["pair"] == pair and s["tf"] == tf and s["time"] == start + span for s in signals):
        return
    signals.append({**row, "why": again["why"], "votes": votes, "asked": ai.team(), "strength": strength, "code": again["strength"],
                    "verified": True, "kind": again["kind"]})
    note[tf] = f"{pair} {side} signal, strength {strength}%"
    save()


def settle(tf, pair, rows, now):
    span, changed = TFS[tf] * 60, False
    for s in signals:
        if s["tf"] != tf or s["pair"] != pair or s["result"] != "Running" or now < s["time"] + span + 2:
            continue
        bar = next((c for c in rows if c["time"] == s["time"]), None)
        if bar and rows[-1]["time"] > s["time"]:
            move = (bar["close"] - bar["open"]) * (1 if s["side"] == "UP" else -1)
            s.update(entry=bar["open"], exit=bar["close"], result="WIN" if move > 0 else "LOSS" if move < 0 else "DRAW")
            changed = True
        elif now > s["time"] + span + 600:
            s["result"], changed = "NO DATA", True
    return changed


def step(m1, lock, group, now):
    with lock:
        base = {p: [c for _, c in sorted(m1[p].items())][-5000:] for p in m1 if p not in SKIP}
    for tf, period in TFS.items():
        span = period * 60
        start = int(now) // span * span
        left = start + span - now
        ask_at, stop_at, show_at = CLOCK[tf]
        state = pending.get(tf)
        if state and state["start"] != start:
            state = pending.pop(tf) and None
        waiting = any(s["tf"] == tf and s["result"] == "Running" and now >= s["time"] + span + 2 for s in signals)
        if waiting and sum([settle(tf, p, rows_for(tf, p, r, group), now) for p, r in base.items() if r]):
            save()
        if tf in on and stop_at + 8 < left <= ask_at and not state:
            jobs, reasons = [], []
            for pair, m1rows in base.items():
                if not m1rows or now - m1rows[-1]["time"] > 90:
                    continue
                if resting(pair, tf, now):
                    reasons.append(f"{pair}: resting 15 minutes after two losses")
                    continue
                rows, setup, why = look(tf, pair, m1rows, group, now)
                if rows and rows[-1]["time"] == start and setup:
                    jobs.append({"pair": pair, "setup": setup, "rows": rows,
                                 "higher": engine.context([(t, rows_for(t, pair, m1rows, group)) for t in HIGHER[tf]]),
                                 "recent": [s["result"].lower() for s in signals if s["pair"] == pair and s["tf"] == tf
                                            and s["result"] in ("WIN", "LOSS")][-6:]})
                else:
                    reasons.append(f"{pair}: {why if not setup else 'no price yet for this candle'}")
            pending[tf] = {"start": start, "jobs": jobs, "done": False}
            if jobs and ai.ready() < ai.MIN_AGREE:
                pending[tf]["jobs"] = []
                note[tf] = f"Setup found, but only {ai.ready()} AI ready, others offline or rate limited ({ai.MIN_AGREE} must agree)"
            elif jobs:
                note[tf] = "Checking " + ", ".join(j["pair"] for j in jobs)
                threading.Thread(target=ask_team, args=(tf, jobs, left - stop_at), daemon=True).start()
            else:
                note[tf] = "; ".join(reasons[:6]) or "Market closed or no fresh prices"
        elif state and not state["done"] and left <= show_at:
            state["done"] = True
            for job in state["jobs"]:
                if tf not in on:
                    note[tf] = f"{tf} is turned off"
                elif left < 3:
                    note[tf] = f"{job['pair']} skipped: too late to send"
                elif base.get(job["pair"]):
                    publish(tf, start, job, base[job["pair"]], group, now)
                taken = any(s["pair"] == job["pair"] and s["tf"] == tf and s["time"] == start + TFS[tf] * 60 for s in signals)
                room.close("bin", job["pair"], tf, taken, "" if taken else note.get(tf, ""))


def load_history(fetch, pairs, group):
    loaded = {}
    while True:
        for tf, interval in INTERVAL.items():
            for pair in pairs:
                if pair in SKIP or time.time() - loaded.get((pair, tf), 0) < (86400 if (pair, tf) in history else 60):
                    continue
                try:
                    rows = fetch(pair, interval, 1000 if tf == "M10" else 500)
                    if tf == "M10":
                        rows = group(rows, 10)
                    if rows:
                        history[pair, tf] = {c["time"]: c for c in rows}
                        loaded[pair, tf] = time.time()
                except Exception as error:
                    print("binary history", pair, tf, type(error).__name__, flush=True)
                time.sleep(10)  # stay inside the data plan's per minute limit
        time.sleep(30)


def view():
    cut = time.time() - 86400
    return {"now": time.time(), "on": list(on), "notes": note, "signals": [s for s in signals if s["time"] >= cut and s["pair"] not in SKIP]}


def save():
    store.write(STORE, lambda: view()["signals"])


def run(m1, lock, group, fetch):
    try:
        with open(STORE) as f:
            signals.extend({"tf": "M1", **s} for s in json.load(f) if ai.approved(s))
    except (OSError, ValueError):
        pass
    threading.Thread(target=load_history, args=(fetch, list(m1), group), daemon=True).start()
    while True:
        try:
            step(m1, lock, group, time.time())
        except Exception as error:
            print("binary error", type(error).__name__, error, flush=True)
        time.sleep(0.5)
