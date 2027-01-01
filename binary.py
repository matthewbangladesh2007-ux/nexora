"""Binary UP/DOWN for the next candle. No martingale.
The AIs are asked early enough to answer; the code checks the newest price again just before showing.
A published signal is never edited."""
import json, os, threading, time
import ai, engine, room, store

STORE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "binary.json")
CHOICE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "tf.json")
SKIP = {"XAUUSD"}  # not offered in Binary; Forex keeps them
signals, note, history, pending = [], {}, {}, {}
regimes = {}  # pair -> Uptrend / Downtrend / Sideways / Conflict
checking = {}  # (tf, pair) -> code setup the AIs are judging now
TFS = {"M1": 1, "M2": 2, "M5": 5, "M10": 10, "M15": 15, "H1": 60}
INTERVAL = {"M5": "5min", "M10": "5min", "M15": "15min", "H1": "1h"}
HIGHER = {"M1": ("M5", "M15"), "M2": ("M5", "M15"), "M5": ("M15", "H1"),
          "M10": ("M15", "H1"), "M15": ("H1",), "H1": ()}
# seconds left in the candle: (ask the AIs, stop taking answers, check again and show)
# Asked late so they judge an almost finished candle; short candles get the latest signal.
CLOCK = {"M1": (45, 9, 7), "M2": (45, 9, 7), "M5": (45, 12, 10),
         "M10": (50, 14, 12), "M15": (50, 14, 12), "H1": (60, 17, 15)}


ENGINES = ("pro", "ultra")  # pro: code only. ultra: code + AI


ALLOWED = ("M1",)  # Binary gives signals for 1 minute only
SUPER = 75
MEDIUM = 64  # Medium and Super go to the AIs and are shown; Normal never

# AI Zone: the Super setups of the last 24 hours.
ZONE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "zone.json")
zone, zlock = [], threading.Lock()


OFF_FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "pairs.json")
off = set()  # pairs the owner has switched off: no analysis, no AI, no signals
try:
    with open(OFF_FILE) as f:
        off.update(json.load(f))
except (OSError, ValueError, TypeError):
    pass


def switch(pair, enabled):
    (off.discard if enabled else off.add)(pair)
    store.write(OFF_FILE, lambda: sorted(off))


def zone_add(pair, tf, setup, start, now):
    ident = f"{pair}-{start + TFS[tf] * 60}"
    if setup["strength"] < MEDIUM:
        return
    with zlock:
        if any(z["id"] == ident for z in zone):
            return
        zone.append({"id": ident, "pair": pair, "tf": tf, "side": setup["side"], "stage": "Super" if setup["strength"] >= SUPER else "Medium",
                     "strength": setup["strength"], "why": setup["why"], "time": start + TFS[tf] * 60, "made": now,
                     "status": "checking", "reason": "",
                     "votes": [], "asked": [], "result": "Running"})
    zone_save()


def zone_set(pair, tf, start, **change):
    ident = f"{pair}-{start + TFS[tf] * 60}"
    with zlock:
        for z in zone:
            if z["id"] == ident:
                z.update(change)
    zone_save()


def zone_settle(base, group, now):
    changed = False
    with zlock:
        zone[:] = [z for z in zone if z["time"] >= now - 86400]
        due = [z for z in zone if z["result"] == "Running" and now >= z["time"] + TFS[z["tf"]] * 60 + 2]
        for z in due:
            span, m1rows = TFS[z["tf"]] * 60, base.get(z["pair"])
            rows = rows_for(z["tf"], z["pair"], m1rows, group) if m1rows else []
            bar = next((c for c in rows if c["time"] == z["time"]), None)
            if bar and rows[-1]["time"] > z["time"]:
                move = (bar["close"] - bar["open"]) * (1 if z["side"] == "UP" else -1)
                z["result"], changed = "WIN" if move > 0 else "LOSS" if move < 0 else "DRAW", True
            elif now > z["time"] + span + 600:
                z["result"], changed = "NO DATA", True
    if changed:
        zone_save()


def zone_view(recent=False):
    """recent: only the last few minutes, a small reply for frequent polling."""
    now = time.time()
    with zlock:
        items = [dict(z) for z in zone if z["time"] >= now - (600 if recent else 86400)]
    live = [r for r in room.view()["rooms"] if r["market"] == "bin"]
    for z in items:
        if z["status"] != "checking":
            continue
        if now > z["time"] + 5:
            z.update(status="rejected", reason="Check ended without a result")
            continue
        r = next((r for r in live if r["pair"] == z["pair"] and r["start"] >= z["made"] - 1), None)
        if r:
            z["asked"] = r["team"]
            z["votes"] = [{"name": n, "vote": v.get("vote"), "conf": v.get("conf"), "sec": v.get("sec"),
                           "reasons": [v.get("reason") or v.get("problem", "")]} for n, v in r["votes"].items()]
    return {"now": now, "items": sorted(items, key=lambda z: (z["time"], z["strength"]), reverse=True)}


def zone_save():
    def snapshot():
        with zlock:
            return [dict(z) for z in zone]
    store.write(ZONE, snapshot)


def load_on():
    return {e: list(ALLOWED) for e in ENGINES}


on = load_on()  # timeframes that give Binary signals, for each engine
coded = {}  # tf -> candle start already handled by Pro


def choose(kind, frames):
    """Turns timeframes on or off. Results of signals already sent are still followed."""
    on[kind] = [t for t in ALLOWED if t in frames]
    store.write(CHOICE, lambda: dict(on))
    return on[kind]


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
    regimes[pair] = engine.regime(rows[:-1], higher)
    return rows, setup, why


def resting(pair, tf, now, kind="ultra"):
    done = [s for s in signals if s.get("engine", "ultra") == kind and s["pair"] == pair and s["tf"] == tf and s["result"] in ("WIN", "LOSS")][-2:]
    return len(done) == 2 and all(s["result"] == "LOSS" for s in done) and now - done[-1]["time"] - TFS[tf] * 60 < 600


def ask_team(tf, jobs, seconds):
    try:
        items = [{"id": j["pair"], "market": "binary", "pair": j["pair"], "timeframe": tf, 
                  "indicators": engine.facts(j["rows"]),
                  "higher_timeframes": j["higher"], "recent_results": j["recent"],
                  "candles": [[c["open"], c["high"], c["low"], c["close"]] for c in j["rows"][-30:]],
                  "last_candle": ["incomplete, still forming"]} for j in jobs]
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
    if pair in off:
        note[tf] = f"{pair} is switched off"
        return
    _, again, why = look(tf, pair, m1rows, group, now)
    if not again or again["side"] != side or again["strength"] < MEDIUM:
        note[tf] = f"{pair} cancelled at the last check: " + ("no longer Medium or Super, or direction changed" if again else why)
        return
    votes = job.get("votes", [])
    show, strength, yes, no = ai.decide(side, again["strength"], votes)
    if show and strength < MEDIUM:
        note[tf] = f"{pair} {side} not sent: strength fell to Normal"
        return
    row = {"pair": pair, "tf": tf, "side": side, "time": start + span, "made": int(now), "result": "Running"}
    if not show:
        note[tf] = f"{pair} {side} not sent: {yes} AI agreed, {no} against, {len(ai.team()) - yes - no} no answer (at least {ai.MIN_AGREE} must agree)"
        return
    if any(s.get("engine", "ultra") == "ultra" and s["pair"] == pair and s["tf"] == tf and s["time"] == start + span for s in signals):
        return
    signals.append({**row, "why": again["why"], "votes": votes, "asked": ai.team(), "strength": again["strength"], "code": again["strength"],
                    "verified": True, "kind": again["kind"]})
    note[tf] = f"{pair} {side} signal, strength {again['strength']}%"
    save()


def publish_pro(tf, start, base, group, now):
    for pair, m1rows in base.items():
        if not m1rows or now - m1rows[-1]["time"] > 90 or resting(pair, tf, now, "pro"):
            continue
        rows, setup, _ = look(tf, pair, m1rows, group, now)
        if rows and rows[-1]["time"] == start and setup:
            signals.append({"pair": pair, "tf": tf, "side": setup["side"], "time": start + TFS[tf] * 60, "made": int(now),
                            "result": "Running", "why": setup["why"], "votes": [], "asked": [], "strength": setup["strength"],
                            "code": setup["strength"], "verified": True, "kind": setup["kind"], "engine": "pro"})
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
    for tf in ALLOWED:
        period = TFS[tf]
        span = period * 60
        start = int(now) // span * span
        left = start + span - now
        ask_at, stop_at, show_at = CLOCK[tf]
        state = pending.get(tf)
        if state and state["start"] != start:
            state = pending.pop(tf) and None
        zone_settle(base, group, now)
        waiting = any(s["tf"] == tf and s["result"] == "Running" and now >= s["time"] + span + 2 for s in signals)
        if waiting and sum([settle(tf, p, rows_for(tf, p, r, group), now) for p, r in base.items() if r]):
            save()
        if tf in on["ultra"] and stop_at + 8 < left <= ask_at and not state:
            jobs, reasons = [], []
            for pair, m1rows in base.items():
                if pair in off or not m1rows or now - m1rows[-1]["time"] > 90:
                    continue
                if resting(pair, tf, now):
                    reasons.append(f"{pair}: resting 10 minutes after two losses")
                    continue
                rows, setup, why = look(tf, pair, m1rows, group, now)
                if rows and rows[-1]["time"] == start and setup:
                    zone_add(pair, tf, setup, start, now)  # Super only
                    jobs.append({"pair": pair, "setup": setup, "rows": rows,
                                 "higher": engine.context([(t, rows_for(t, pair, m1rows, group)) for t in HIGHER[tf]]),
                                 "recent": [s["result"].lower() for s in signals if s["pair"] == pair and s["tf"] == tf
                                            and s["result"] in ("WIN", "LOSS")][-6:]})
                else:
                    reasons.append(f"{pair}: {why if not setup else 'no price yet for this candle'}")
            jobs = sorted((j for j in jobs if j["setup"]["strength"] >= MEDIUM),
                          key=lambda j: j["setup"]["strength"], reverse=True)
            pending[tf] = {"start": start, "jobs": jobs, "done": False}
            if jobs and ai.ready() < ai.MIN_AGREE:
                pending[tf]["jobs"] = []
                note[tf] = f"Setup found, but only {ai.ready()} AI ready, others offline or rate limited ({ai.MIN_AGREE} must agree)"
                for j in jobs:
                    zone_set(j["pair"], tf, start, status="rejected", reason=note[tf])
            elif jobs:
                note[tf] = "; ".join(["Checking " + ", ".join(j["pair"] for j in jobs), *reasons])
                threading.Thread(target=ask_team, args=(tf, jobs, left - stop_at), daemon=True).start()
            else:
                note[tf] = "; ".join(reasons) or "No Medium or Super setup on this candle"
        elif state and not state["done"] and left <= show_at:
            state["done"] = True
            for job in state["jobs"]:
                if tf not in on["ultra"]:
                    note[tf] = f"{tf} is turned off"
                elif left < 3:
                    note[tf] = f"{job['pair']} skipped: too late to send"
                elif base.get(job["pair"]):
                    publish(tf, start, job, base[job["pair"]], group, now)
                taken = any(s.get("engine", "ultra") == "ultra" and s["pair"] == job["pair"] and s["tf"] == tf and s["time"] == start + TFS[tf] * 60 for s in signals)
                room.close("bin", job["pair"], tf, taken, "" if taken else note.get(tf, ""))
                zone_set(job["pair"], tf, start, status="taken" if taken else "rejected",
                         reason="" if taken else note.get(tf, ""), votes=job.get("votes", []), asked=ai.team())


def load_history(fetch, pairs, group):
    loaded = {}
    while True:
        for tf, interval in [(t, INTERVAL[t]) for t in HIGHER["M1"]]:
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
    return {"now": time.time(), "on": dict(on), "regimes": dict(regimes), "notes": note, "signals": [s for s in signals if s["time"] >= cut and s["pair"] not in SKIP and s["tf"] in ALLOWED
                                                   and s.get("engine", "ultra") == "ultra" and s.get("code", 0) >= MEDIUM]}


def save():
    store.write(STORE, lambda: view()["signals"])


def run(m1, lock, group, fetch):
    try:
        with open(STORE) as f:
            signals.extend({"tf": "M1", **s} for s in json.load(f) if s.get("engine") == "pro" or ai.approved(s))
    except (OSError, ValueError):
        pass
    try:
        with open(ZONE) as f:
            zone.extend(z for z in json.load(f) if z.get("stage") in ("Super", "Medium") and z.get("tf") in ALLOWED)
        for z in zone:
            if z["status"] == "checking":
                z.update(status="rejected", reason="Server restarted during the check")
    except (OSError, ValueError, KeyError, TypeError):
        pass
    threading.Thread(target=load_history, args=(fetch, list(m1), group), daemon=True).start()
    while True:
        try:
            step(m1, lock, group, time.time())
        except Exception as error:
            print("binary error", type(error).__name__, error, flush=True)
        time.sleep(0.5)
