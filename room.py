"""Live AI Room: what each AI says about a code setup, as it arrives. Display only, never counted."""
import threading, time
import ai

rooms, lock = [], threading.Lock()


def judge(market, setups, items, seconds):
    """setups: [(item id, pair, timeframe, code side)]."""
    now, team, mine = time.time(), ai.team(), {}
    with lock:
        for key, pair, tf, side in setups:
            mine[key] = {"market": market, "pair": pair, "tf": tf, "side": side, "start": now, "until": now + seconds,
                         "team": team, "votes": {}, "status": "checking", "reason": ""}
            rooms.append(mine[key])
        for m in ("fx", "bin"):  # each market keeps its own last 30
            for old in [r for r in rooms if r["market"] == m][:-30]:
                rooms.remove(old)

    def got(name, found, sec, problem=""):
        with lock:
            for key, room in mine.items():
                vote = found.get(key)
                room["votes"][name] = {"vote": vote["vote"], "conf": vote["conf"], "reason": vote["reason"], "sec": round(sec, 1)} if vote else {"problem": problem or "No answer"}

    return ai.judge(items, seconds, got)


def close(market, pair, tf, taken, reason):
    with lock:
        for room in rooms:
            if (room["market"], room["pair"], room["tf"], room["status"]) == (market, pair, tf, "checking"):
                room.update(status="taken" if taken else "rejected", reason=reason)


def view():
    with lock:
        for r in rooms:  # nothing may stay "checking" for ever
            if r["status"] == "checking" and time.time() > r["until"] + 20:
                r.update(status="rejected", reason="Check ended without a result")
        return {"now": time.time(), "rooms": [{**r, "votes": dict(r["votes"])} for r in reversed(rooms)]}
