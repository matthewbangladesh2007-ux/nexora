"""Binary UP/DOWN, one M1 candle. Separate from the Forex engine. No martingale.
Ask the AIs early, publish 5 s before the candle, only if ai.agrees() passes. Never edited afterwards."""
import json, os, threading, time
from concurrent.futures import ThreadPoolExecutor
import ai, engine

STORE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "binary.json")
GRID = {"XAUUSD": 5, "USDJPY": 0.25}
SKIP = {"BTCUSD", "XAUUSD"}  # not offered in Binary; Forex keeps them
signals, pending, note, history = [], {}, {}, {}
TFS = {"M1": 1, "M2": 2, "M3": 3, "M5": 5, "M10": 10, "M15": 15, "M30": 30, "H1": 60}
INTERVAL = {"M5": "5min", "M10": "5min", "M15": "15min", "M30": "30min", "H1": "1h"}

def find(pair, rows, group, period=1):
    """rows: M1 candles, the last one still forming. Returns (side, score, why) or None."""
    if len(rows) < 300:
        return None
    last, prev = rows[-1], rows[-2]
    a, size = engine.atr(rows[:-1]), last["high"] - last["low"]
    if a <= 0 or not 0.4 * a <= size <= 2.5 * a:
        return None
    price, m5 = last["close"], group(rows[:-1], 5 * period)[:-1]
    profile = engine.PROFILES[period]
    fast, slow = profile[:2]
    close = [c["close"] for c in rows[-120:]]
    ema_pull = engine.ema(close, profile[2])
    step = GRID.get(pair, 0.0025)
    best = None
    for d, side in ((1, "UP"), (-1, "DOWN")):
        tip = last["low"] if d > 0 else last["high"]
        wick = (min(last["open"], price) - tip if d > 0 else tip - max(last["open"], price)) / size
        engulf = (price - last["open"]) * d > 0 and (prev["close"] - prev["open"]) * d < 0 and (price - prev["open"]) * d > 0
        # momentum: a strong candle closing past the previous one, only with the higher trend
        push = (price - last["open"]) * d > 0.6 * size and (price - prev["high" if d > 0 else "low"]) * d > 0 and engine.trend(m5, fast, slow) == d
        if (price - last["open"]) * d <= 0 or not (wick >= 0.3 or engulf or push):
            continue
        if engine.exhausted(close, d, profile):
            continue
        near = lambda values: any(abs(tip - v) <= 0.35 * a and (price - v) * d > 0 for v in values)
        short = near(engine.levels(rows[-121:-1], -d))
        long = near(engine.levels(m5[-150:], -d))
        round_no = near([round(tip / step) * step])
        trend = engine.trend(m5, fast, slow) == d
        pullback = trend and (tip - ema_pull) * d <= 0.3 * a and (price - ema_pull) * d > 0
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

scan = {}  # pair -> {"time", "text"} for the Why no signal panel
# minutes: (ask AIs this many seconds before the candle opens, AI time limit)
TIMING = {1: (45, 35), 2: (50, 40), 3: (50, 40)}
SHOW_AT = 5  # the signal appears this many seconds before its candle
QUIET = "No signal right now"  # a rejected setup must not be visible anywhere

def why_not(pair, tf, text):
    scan[pair] = {"time": int(time.time()), "text": f"{tf}: {text}"}

def ask(pair, tf, job, rows, seconds):
    text = (f"Binary option on {pair}. Code proposes {job['side']} for exactly the NEXT {tf} candle. Evidence: {job['why']}. "
            f"Candles [open,high,low,close], last one forming: {[[c['open'], c['high'], c['low'], c['close']] for c in rows[-20:]]}. "
            f"Indicators: {ai.indicators(rows, engine.PROFILES[TFS[tf]])}. {ai.RULES}Judge both directions fairly. "
            'Reply only JSON: {"vote":"UP|DOWN|SKIP","conf":0-100,"reason":"short English"}')
    job["votes"], job["connected"] = ai.poll(text, seconds)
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
        ask_at, limit = TIMING.get(period, (60, 45))
        if ask_at - 5 < left <= ask_at and pending.get(tf) != start:
            pending[tf] = start  # one scan per candle, every pair on its own
            busy = {s["pair"] for s in signals if s["tf"] == tf and s["time"] >= start - 2 * span}
            found = sorted(((f[1], p, f) for p, r in live.items() if p not in busy for f in [find(p, r, group, period)] if f), reverse=True)
            for p in live:
                why_not(p, tf, "A recent signal is still active" if p in busy else QUIET)
            note[tf] = QUIET
            for score, pair, (side, _, why) in found:
                job = pending[tf, pair] = {"start": start, "pair": pair, "side": side, "why": why, "score": score, "votes": [], "connected": 0}
                threading.Thread(target=ask, args=(pair, tf, job, live[pair], limit), daemon=True).start()
        for pair in list(live):
            job = pending.get((tf, pair))
            if not job or job["start"] != start or job.get("done") or left > SHOW_AT:
                continue
            job["done"] = True
            side, votes = job["side"], list(job["votes"])
            again = find(pair, live[pair], group, period)
            ok = left >= 2 and again and again[0] == side and ai.agrees(votes, side, job["connected"])
            if ok:
                ai.tally("binary", pair, votes)
                signals.append({"pair": pair, "tf": tf, "side": side, "time": start + span, "made": int(now), "why": again[2],
                                "votes": votes, "result": "Running"})
                note[tf] = f"{pair} {side} signal"
                why_not(pair, tf, note[tf])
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
            signals.extend({"tf": "M1", **s} for s in json.load(f)
                           if sum(v["vote"] == s["side"] for v in s.get("votes", [])) >= ai.MIN_YES)
    except (OSError, ValueError):
        pass
    threading.Thread(target=load_history, args=(fetch, list(m1), group), daemon=True).start()
    while True:
        try:
            step(m1, lock, group, time.time())
        except Exception as error:
            print("binary error", type(error).__name__, error, flush=True)
        time.sleep(0.5)
