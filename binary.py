"""Binary UP/DOWN, one M1 candle. Separate from the Forex engine. No martingale.
Second 30: find the best setup and ask the AIs. Second 55: check again and publish. Never edited afterwards."""
import json, os, threading, time
from concurrent.futures import ThreadPoolExecutor, wait
import ai, engine

STORE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "binary.json")
GRID = {"XAUUSD": 5, "BTCUSD": 100, "USDJPY": 0.25}
signals, pending, note, asked = [], {}, {"text": "Scanning markets"}, [0]
pool = ThreadPoolExecutor(10)

def find(pair, rows, group):
    """rows: M1 candles, the last one still forming. Returns (side, score, why) or None."""
    if len(rows) < 300:
        return None
    last, prev = rows[-1], rows[-2]
    a, size = engine.atr(rows[:-1]), last["high"] - last["low"]
    if a <= 0 or not 0.4 * a <= size <= 2.5 * a:
        return None
    price, m5 = last["close"], group(rows[:-1], 5)[:-1]
    ema21 = engine.ema([c["close"] for c in rows[-120:]], 21)
    step = GRID.get(pair, 0.0025)
    best = None
    for d, side in ((1, "UP"), (-1, "DOWN")):
        tip = last["low"] if d > 0 else last["high"]
        wick = (min(last["open"], price) - tip if d > 0 else tip - max(last["open"], price)) / size
        engulf = (price - last["open"]) * d > 0 and (prev["close"] - prev["open"]) * d < 0 and (price - prev["open"]) * d > 0
        if (price - last["open"]) * d <= 0 or not (wick >= 0.35 or engulf):
            continue
        near = lambda values: any(abs(tip - v) <= 0.35 * a and (price - v) * d > 0 for v in values)
        short = near(engine.levels(rows[-121:-1], -d))
        long = near(engine.levels(m5[-150:], -d))
        round_no = near([round(tip / step) * step])
        trend = engine.trend(m5) == d
        pullback = trend and (tip - ema21) * d <= 0.3 * a and (price - ema21) * d > 0
        if not (short or long or round_no or pullback):
            continue
        if any(0 < (v - price) * d < 0.5 * a for v in engine.levels(m5[-150:], d)):
            continue  # a strong opposite level is right in front
        parts = [(short, 2, "short term level"), (long, 3, "M5 level"), (round_no, 1, "round number"),
                 (trend, 1, "M5 trend"), (pullback, 2, "trend pullback")]
        score = 1 + sum(p for ok, p, _ in parts if ok)
        if score >= 3 and (not best or score > best[1]):
            best = (side, score, ["Engulfing" if engulf else "Wick rejection"] + [t for ok, _, t in parts if ok])
    return best

def ask(pair, job, rows):
    text = (f"Binary option review on {pair}. Proposal: {job['side']} for exactly the NEXT 1-minute candle. Evidence: {job['why']}. "
            f"M1 candles [open,high,low,close], oldest first, the last one is still forming: "
            f"{[[c['open'], c['high'], c['low'], c['close']] for c in rows[-40:]]}. "
            'Judge strictly. Reply only JSON: {"vote":"UP|DOWN|SKIP","conf":0-100}')
    def one(st):
        f = ai.read_json(ai.ask(*st["use"], text))
        return {"name": st["name"], "vote": f["vote"], "conf": max(0, min(100, int(f.get("conf") or 0)))}
    jobs = [pool.submit(one, s) for s in list(ai.state.values()) if s["online"]]
    done, _ = wait(jobs, timeout=20)  # late answers are ignored
    job["votes"] = [j.result() for j in done if not j.exception() and j.result()["vote"] in ("UP", "DOWN", "SKIP")]

def step(m1, lock, group, now):
    minute, second = int(now) // 60 * 60, now % 60
    with lock:
        data = {p: [c for _, c in sorted(m1[p].items())][-1500:] for p in m1}
    for s in signals:  # settle
        if s["result"] == "Running" and now >= s["time"] + 62:
            bar = next((c for c in data[s["pair"]] if c["time"] == s["time"]), None)
            if bar and data[s["pair"]][-1]["time"] > s["time"]:
                move = (bar["close"] - bar["open"]) * (1 if s["side"] == "UP" else -1)
                s.update(entry=bar["open"], exit=bar["close"], result="WIN" if move > 0 else "LOSS" if move < 0 else "DRAW")
                save()
            elif now > s["time"] + 600:
                s["result"] = "NO DATA"
    live = {p: r for p, r in data.items() if r and r[-1]["time"] == minute}
    if 30 <= second < 36 and pending.get("minute") != minute and now - asked[0] >= 110:
        busy = {s["pair"] for s in signals if now - s["time"] < 300}
        found = [(f[1], p, f) for p, r in live.items() if p not in busy for f in [find(p, r, group)] if f]
        if found:
            _, pair, (side, _, why) = max(found)
            job = {"minute": minute, "pair": pair, "side": side, "why": why, "votes": []}
            pending.clear(); pending.update(job)
            asked[0] = now
            note["text"] = f"Checking {pair} with AI"
            threading.Thread(target=ask, args=(pair, pending, live[pair]), daemon=True).start()
        else:
            note["text"] = "No clean setup right now"
    if 54 <= second < 58 and pending.get("minute") == minute and not pending.get("done"):
        pending["done"] = True
        pair, side, votes = pending["pair"], pending["side"], pending["votes"]
        again = find(pair, live[pair], group) if pair in live else None
        yes = sum(v["vote"] == side for v in votes)
        if not again or again[0] != side:
            note["text"] = f"{pair} skipped: the setup faded"
        elif yes < 3 or yes <= len(votes) / 2:
            note["text"] = f"{pair} skipped: AI agreed {yes} of {len(votes)}"
        else:
            signals.append({"pair": pair, "side": side, "time": minute + 60, "made": int(now), "why": again[2],
                            "votes": votes, "result": "Running"})
            note["text"] = f"{pair} {side} signal"
            save()

def view():
    cut = time.time() - 86400
    return {"now": time.time(), "note": note["text"], "signals": [s for s in signals if s["time"] >= cut]}

def save():
    with open(STORE, "w") as f:
        json.dump(view()["signals"], f)

def run(m1, lock, group):
    try:
        with open(STORE) as f:
            signals.extend(json.load(f))
    except (OSError, ValueError):
        pass
    while True:
        try:
            step(m1, lock, group, time.time())
        except Exception as error:
            print("binary error", type(error).__name__, error, flush=True)
        time.sleep(0.5)
