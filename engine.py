"""The code side of every signal: indicators, candlestick patterns, setups and a 0-100 strength.
No AI is needed here. Strength is a setup score, not a chance of winning."""
import os, time

# Starting weights. Tune them from the recorded results.
WEIGHTS = {"forex": {"trend": 30, "level": 25, "pattern": 15, "pressure": 15, "indicator": 15},
           "binary": {"trend": 15, "level": 25, "pattern": 25, "pressure": 25, "indicator": 10}}
# Setup types that get a small bonus on each pair (assumptions, to be checked against results)
FOCUS = {"EURUSD": ("Pullback",), "GBPUSD": ("Breakout",), "USDJPY": ("Pullback",), "USDCHF": ("Reversal",),
         "AUDUSD": ("Reversal",), "USDCAD": ("Reversal",), "XAUUSD": ("Reversal",), "BTCUSD": ("Breakout",)}
GRID = {"XAUUSD": 5, "BTCUSD": 500, "USDJPY": 0.5}  # round numbers, others every 0.005
SPREAD = {"XAUUSD": 0.3, "BTCUSD": 15, "USDJPY": 0.012}  # rough typical spread, others 0.00012
MIN_STRENGTH = 64  # Medium (64-74) and Super (75+); Normal setups are dropped here and never listed
# Raw score -> shown strength, so that "Super" stays rare (about 1 signal in 7), "Medium" about 1 in 3
SCALE = {"forex": [(0, 0), (50, 50), (75, 63), (86, 74), (100, 92), (130, 95)],
         "binary": [(0, 0), (46, 50), (72, 63), (83, 74), (97, 92), (130, 95)]}


def scaled(raw, market):
    for (a, b), (c, d) in zip(SCALE[market], SCALE[market][1:]):
        if raw <= c:
            return b + (max(raw, a) - a) * (d - b) / (c - a)
    return 95


def ema(values, n):
    e = values[0]
    for v in values:
        e += (v - e) * 2 / (n + 1)
    return e


def trend(candles):
    close = [c["close"] for c in candles]
    fast, slow = ema(close, 9), ema(close, 21)
    return 1 if fast > slow else -1 if fast < slow else 0


def atr(rows):
    return sum(c["high"] - c["low"] for c in rows[-14:]) / 14


def rsi(close, n=14):
    moves = [b - a for a, b in zip(close, close[1:])][-n:]
    total = sum(map(abs, moves))
    return 100 * sum(m for m in moves if m > 0) / total if total else 50


def adx(rows, n=14):
    """How strong the trend is, whatever its direction."""
    plus, minus, ranges = [], [], []
    rows = rows[-(n * 8):]
    for p, c in zip(rows, rows[1:]):
        up, down = c["high"] - p["high"], p["low"] - c["low"]
        plus.append(up if up > down and up > 0 else 0)
        minus.append(down if down > up and down > 0 else 0)
        ranges.append(max(c["high"] - c["low"], abs(c["high"] - p["close"]), abs(c["low"] - p["close"])))
    if len(ranges) < n * 2:
        return 0
    s = [sum(x[:n]) for x in (ranges, plus, minus)]
    dx = []
    for i in range(n, len(ranges)):
        s = [s[k] - s[k] / n + x[i] for k, x in enumerate((ranges, plus, minus))]
        if s[0]:
            a, b = 100 * s[1] / s[0], 100 * s[2] / s[0]
            dx.append(100 * abs(a - b) / (a + b) if a + b else 0)
    if not dx:
        return 0
    value = sum(dx[:n]) / len(dx[:n])
    for x in dx[n:]:
        value = (value * (n - 1) + x) / n
    return value


def stochastic(rows, n=5, smooth=3):
    out = []
    for i in range(len(rows) - smooth * 2, len(rows)):
        part = rows[max(0, i - n + 1):i + 1]
        low, high = min(c["low"] for c in part), max(c["high"] for c in part)
        out.append(100 * (rows[i]["close"] - low) / (high - low) if high > low else 50)
    k = [sum(out[i - smooth + 1:i + 1]) / smooth for i in range(smooth - 1, len(out))]
    return k[-1], sum(k[-smooth:]) / smooth


def bollinger(close, n=20):
    last = close[-n:]
    mean = sum(last) / len(last)
    dev = (sum((x - mean) ** 2 for x in last) / len(last)) ** 0.5
    return mean - 2 * dev, mean, mean + 2 * dev


def levels(candles, d):
    """Swing highs (d=1) or swing lows (d=-1)."""
    key, pick = ("high", max) if d > 0 else ("low", min)
    return [candles[i][key] for i in range(3, len(candles) - 3)
            if candles[i][key] == pick(c[key] for c in candles[i - 3:i + 4])]


def rounds(price, pair):
    step = GRID.get(pair, 0.005)
    base = int(price / step)
    return [round((base + i) * step, 5) for i in range(-3, 5)]


def patterns(rows):
    """Candlestick patterns ending on the last candle: [(name, direction, weight)]. Direction 0 is indecision."""
    a, b, c = rows[-3], rows[-2], rows[-1]
    def part(k):
        size = (k["high"] - k["low"]) or 1e-12
        body = k["close"] - k["open"]
        return size, body, k["high"] - max(k["open"], k["close"]), min(k["open"], k["close"]) - k["low"]
    size, body, upper, lower = part(c)
    psize, pbody, _, _ = part(b)
    asize, abody, _, _ = part(a)
    avg = atr(rows[:-1]) or size
    out = []
    before = rows[-8:-2]
    fell = before and b["close"] < before[0]["close"]
    rose = before and b["close"] > before[0]["close"]
    if abs(body) <= 0.1 * size:
        out.append(("Doji", 0, 0))
    elif abs(body) <= 0.3 * size and upper > 0.25 * size and lower > 0.25 * size:
        out.append(("Spinning Top", 0, 0))
    if lower >= 0.55 * size and upper <= 0.2 * size and fell:
        out.append(("Hammer", 1, 0.8))
    if upper >= 0.55 * size and lower <= 0.2 * size and rose:
        out.append(("Shooting Star", -1, 0.8))
    for d in (1, -1):
        now_d, prev_d = body * d > 0, pbody * d < 0
        if now_d and prev_d and (c["close"] - b["open"]) * d >= 0 and (c["open"] - b["close"]) * d <= 0 and abs(body) > abs(pbody):
            out.append(("Engulfing", d, 1.0))
        inside_body = max(c["open"], c["close"]) <= max(b["open"], b["close"]) and min(c["open"], c["close"]) >= min(b["open"], b["close"])
        if now_d and prev_d and inside_body and abs(pbody) > 0.6 * avg:
            out.append(("Harami", d, 0.5))
        if abody * d < 0 and abs(abody) > 0.6 * avg and abs(pbody) < 0.4 * abs(abody) and now_d \
                and (c["close"] - (a["open"] + a["close"]) / 2) * d > 0:
            out.append(("Morning Star" if d > 0 else "Evening Star", d, 1.0))
        extreme = "low" if d > 0 else "high"
        if now_d and prev_d and abs(c[extreme] - b[extreme]) <= 0.1 * avg and (fell if d > 0 else rose):
            out.append(("Tweezer", d, 0.6))
        middle = (b["open"] + b["close"]) / 2
        if now_d and prev_d and abs(pbody) > 0.6 * avg and (c["open"] - b["close"]) * d <= 0 \
                and (c["close"] - middle) * d > 0 and (c["close"] - b["open"]) * d < 0:
            out.append(("Piercing" if d > 0 else "Dark Cloud", d, 0.7))
        three = (a, b, c)
        if all((k["close"] - k["open"]) * d > 0.5 * part(k)[0] for k in three) \
                and (b["close"] - a["close"]) * d > 0 and (c["close"] - b["close"]) * d > 0:
            out.append(("Three White Soldiers" if d > 0 else "Three Black Crows", d, 0.8))
        if body * d >= 0.85 * size and size >= avg:
            out.append(("Marubozu", d, 0.8))
        if b["high"] <= a["high"] and b["low"] >= a["low"] and (c["close"] - (a["high"] if d > 0 else a["low"])) * d > 0:
            out.append(("Inside Bar breakout", d, 0.8))
    return out


def _previous_day(rows):
    day = rows[-1]["time"] // 86400
    older = [c for c in rows if c["time"] // 86400 < day]
    if not older:
        return None
    last = older[-1]["time"] // 86400
    part = [c for c in older if c["time"] // 86400 == last]
    return max(c["high"] for c in part), min(c["low"] for c in part)


def session_penalty(pair, now):
    """A few points off outside the pair's busy hours (UTC). It never blocks a signal."""
    if pair == "BTCUSD":
        return 0
    hour = time.gmtime(now).tm_hour
    busy = []
    for ccy in (pair[:3], pair[3:]):
        busy += {"EUR": [(7, 17)], "GBP": [(7, 17)], "CHF": [(7, 17)], "XAU": [(7, 21)], "USD": [(12, 21)],
                 "CAD": [(12, 21)], "JPY": [(0, 9)], "AUD": [(0, 9)]}.get(ccy, [])
    return 0 if any(a <= hour < b for a, b in busy) else 4


def analyse_forex(rows, pair, market, higher=(), history=None, bias=0, now=None):
    """rows: candles of the signal timeframe. higher: candle lists of bigger timeframes, nearest first.
    history: longer candles for the previous day's high and low. bias: currency strength, -1..1.
    Returns (setup or None, reason)."""
    if len(rows) < 60:
        return None, "Waiting for more candles"
    rows = rows[-600:]
    a = atr(rows[:-1])
    if a <= 0:
        return None, "Market is not moving"
    last, price = rows[-1], rows[-1]["close"]
    close = [c["close"] for c in rows]
    size = (last["high"] - last["low"]) or 1e-12
    body = last["close"] - last["open"]
    forex = market == "forex"
    e9, e21, e50 = ema(close[-80:], 9), ema(close[-150:], 21), ema(close[-250:], 50)
    e200 = ema(close, 200) if len(close) >= 200 else None
    strong = adx(rows) >= 20
    own = 1 if e9 > e21 else -1
    htf = [trend(h[-120:]) if len(h) >= 22 else 0 for h in higher]
    htf_strong = [len(h) >= 40 and adx(h) >= 20 for h in higher]
    r = rsi(close, 14 if forex else 7)
    low_band, _, high_band = bollinger(close)
    found = patterns(rows)
    volumes = [c.get("volume") for c in rows[-21:]]
    real = all(v is not None for v in volumes)
    sizes = volumes if real else [c["high"] - c["low"] for c in rows[-21:]]
    average = sum(sizes[:-1]) / len(sizes[:-1]) or 1e-12
    ratio = sizes[-1] / average
    if size > 4 * a:
        return None, "Candle is far bigger than normal, waiting"

    prior = rows[-21:-1]
    best, why_not = None, "No setup yet"
    for d, side in ((1, "UP"), (-1, "DOWN")):
        if body * d <= 0:
            continue
        kinds = []
        # trend pullback: price came back to the average and turned with the trend again
        if own == d and (e21 - e50) * d > 0 and (price - e9) * d > 0 \
                and any(((c["low"] if d > 0 else c["high"]) - ema(close[-150:], 21)) * d <= 0.4 * a for c in rows[-6:]):
            kinds.append("Pullback")
        edge = max(c["high"] for c in prior) if d > 0 else min(c["low"] for c in prior)
        if (price - edge) * d > 0 and body * d > 0.6 * size and size > 0.8 * a:
            kinds.append("Breakout")
        key, pick = ("low", min) if d > 0 else ("high", max)
        tip = pick(c[key] for c in rows[-4:])
        at_extreme = (pick(c[key] for c in rows[-30:]) == tip)
        turned = (price - (max(c["high"] for c in rows[-3:-1]) if d > 0 else min(c["low"] for c in rows[-3:-1]))) * d > 0
        reverse_pattern = any(p[1] == d and p[2] >= 0.6 for p in found)
        stretched = (r < 30 if d > 0 else r > 70) or (tip - (low_band if d > 0 else high_band)) * d <= 0.2 * a
        if at_extreme and (turned or reverse_pattern) and (stretched or reverse_pattern):
            kinds.append("Reversal")
        if not kinds:
            continue
        # Never against two strong higher timeframes. Against a strong own trend only after a swing breaks.
        if len(htf) >= 2 and all(t == -d for t in htf[:2]) and all(htf_strong[:2]):
            why_not = f"{side} skipped: both higher timeframes trend strongly the other way"
            continue
        if own == -d and strong and "Breakout" not in kinds:
            swings = levels(rows[-60:-1], d)
            if not swings or (price - swings[-1]) * d <= 0:
                why_not = f"{side} skipped: strong trend against it and no swing has broken"
                continue
        if htf and htf[0] != d:  # trade only with the next higher timeframe
            why_not = f"{side} skipped: higher timeframe does not agree"
            continue
        kind = kinds[0]

        t = 0.3 * (own == d) + 0.3 * (bool(htf) and htf[0] == d) + 0.2 * (len(htf) > 1 and htf[1] == d)
        t += 0.2 * ((price - (e200 if forex and e200 else e50)) * d > 0)
        if kind == "Reversal" and not strong:
            t = max(t, 0.5)

        span = rows[-(100 if forex else 60):-4]
        behind = levels(span, -d) + levels(span, d)  # old support and old resistance both count
        base = last["low"] if d > 0 else last["high"]
        base = pick(base, tip)
        lv, reasons = 0.0, []
        if any(abs(base - v) <= 0.5 * a and (price - v) * d > 0 for v in behind):
            lv += 0.6
            reasons.append("Holding a support level" if d > 0 else "Rejected at a resistance level")
        if any(abs(base - v) <= 0.4 * a for v in rounds(price, pair)):
            lv += 0.2
            reasons.append("Round number")
        day = _previous_day(history) if history else None
        if day and any(abs(base - v) <= 0.6 * a for v in day):
            lv += 0.3
            reasons.append("Previous day high or low")
        if any((rows[i + 1]["low"] - rows[i - 1]["high"] > 0.2 * a and rows[i - 1]["high"] - a * .3 <= base <= rows[i + 1]["low"]) if d > 0 else
               (rows[i - 1]["low"] - rows[i + 1]["high"] > 0.2 * a and rows[i + 1]["high"] <= base <= rows[i - 1]["low"] + a * .3)
               for i in range(len(rows) - 25, len(rows) - 2)):
            lv += 0.2
            reasons.append("Price gap (FVG)")
        if kind == "Breakout":
            lv = max(lv, 0.8)
            reasons.append("Broke the last 20 candle high" if d > 0 else "Broke the last 20 candle low")
        elif kind == "Pullback":
            lv = max(lv, 0.5)
        ahead = [v for v in levels(rows[-120:], d) if 0 < (v - price) * d < 0.6 * a]
        if ahead:
            lv -= 0.5
            reasons.append("A level is close in front")

        if ahead and "Breakout" not in kinds:
            why_not = f"{side} skipped: a level is close in front"
            continue

        names = [p[0] for p in found if p[1] == d]
        pat = max([p[2] for p in found if p[1] == d] or [0]) - max([p[2] for p in found if p[1] == -d] or [0]) * 0.6

        n = 5 if forex else 3
        push = sum(((c["close"] - c["low"]) - (c["high"] - c["close"])) / ((c["high"] - c["low"]) or 1e-12) for c in rows[-n:]) / n
        press = 0.5 * max(0, min(1, 0.5 + push * d)) + 0.2 * (body * d > 0.6 * size) + 0.3 * max(0, min(1, ratio - 0.5))

        marks = []
        marks.append((35 <= r <= 75 if d > 0 else 25 <= r <= 65) if kind != "Reversal" else (r < 40 if d > 0 else r > 60))
        marks.append((price <= low_band + 0.5 * a if d > 0 else price >= high_band - 0.5 * a) if kind == "Reversal"
                     else (price - (low_band + high_band) / 2) * d > 0)
        if forex:
            macd = ema(close[-200:], 12) - ema(close[-200:], 26)
            series = [ema(close[i - 100:i], 12) - ema(close[i - 100:i], 26) for i in range(len(close) - 8, len(close) + 1)
                      if i >= 100] or [macd]
            marks.append((series[-1] - ema(series, 9)) * d > 0)
        else:
            k, smooth = stochastic(rows)
            marks.append((k - smooth) * d > 0 and (k < 80 if d > 0 else k > 20))
        ind = sum(map(bool, marks)) / len(marks)

        w = WEIGHTS[market]
        clip = lambda x: max(0, min(1, x))
        score = w["trend"] * clip(t) + w["level"] * clip(lv) + w["pattern"] * clip(pat) + w["pressure"] * clip(press) + w["indicator"] * ind
        score += 4 * (kind in FOCUS.get(pair, ())) + 4 * bias * d - session_penalty(pair, now or last["time"])
        strength = int(round(scaled(max(0, score), market)))
        if strength < MIN_STRENGTH:
            why_not = "No Medium or Super setup"
            continue
        why = [kind + " setup"] + names[:3] + reasons
        if htf and htf[0] == d:
            why.append("Higher timeframe agrees")
        why.append(f"RSI {r:.0f}")
        why.append(("Volume" if real else "Activity (estimate)") + f" x{ratio:.1f}")
        if not best or strength > best["strength"]:
            best = {"side": side, "d": d, "price": price, "atr": a, "strength": strength, "kind": kind, "why": why}
    return (best, "Setup found") if best else (None, why_not)


def stop_and_target(rows, setup, pair):
    """Forex stop beyond the recent swing, target always 3R. Returns (stop, target) or None."""
    d, price, a = setup["d"], setup["price"], setup["atr"]
    swing = min(c["low"] for c in rows[-10:]) if d > 0 else max(c["high"] for c in rows[-10:])
    risk = max((price - swing) * d + 0.3 * a, 1.5 * a, 4 * SPREAD.get(pair, 0.00012))
    if risk > max(7 * a, 6 * SPREAD.get(pair, 0.00012)):
        return None
    return round(price - d * risk, 5), round(price + d * 3 * risk, 5)


def facts(rows):
    """Short numbers for the AI analysts."""
    close = [c["close"] for c in rows]
    low, mid, high = bollinger(close)
    return {"ema9": round(ema(close[-80:], 9), 5), "ema21": round(ema(close[-150:], 21), 5),
            "ema50": round(ema(close[-250:], 50), 5), "rsi14": round(rsi(close)), "adx": round(adx(rows)),
            "atr": round(atr(rows), 5), "bollinger": [round(low, 5), round(high, 5)],
            "support": min(c["low"] for c in rows[-50:]), "resistance": max(c["high"] for c in rows[-50:])}


def context(frames):
    """Indicators of the higher timeframes, by name, for the AI analysts."""
    return {name: facts(rows) for name, rows in frames if len(rows) >= 22}


def manage(sig, rows, group, now):
    """Adds advice to a running trade. Entry and original stop are never changed."""
    d = 1 if sig["side"] == "BUY" else -1
    price, moves = rows[-1]["close"], sig.setdefault("moves", [])
    if trend(rows[-120:]) == -d and trend(group(rows, 5)) == -d and not any(m.get("exit") for m in moves):
        moves.append({"time": now, "exit": True, "text": f"Momentum turned at {price}: consider closing now"})


def regime(c, higher):
    """c: closed M1 candles. higher: (M5, M15). Names the market state."""
    if len(c) < 60 or len(higher) < 2 or min(map(len, higher)) < 22:
        return "Waiting"
    if adx(c) < 22:
        return "Sideways"
    close = [x["close"] for x in c]
    fast, slow = ema(close[-150:], 21), ema(close[-250:], 50)
    for d, name in ((1, "Uptrend"), (-1, "Downtrend")):
        if (fast - slow) * d > 0 and (close[-1] - slow) * d > 0 and all(trend(h[-120:]) == d for h in higher):
            return name
    return "Conflict"


def analyse(rows, pair, market, higher=(), history=None, bias=0, now=None):
    """Binary M1: levels and patterns use closed candles; the forming candle only confirms or cancels."""
    if market != "binary":
        return analyse_forex(rows, pair, market, higher, history, bias, now)
    if len(rows) < 130:
        return None, "Waiting for more candles"
    c, live = rows[-600:-1], rows[-1]
    state = regime(c, higher)
    if state in ("Waiting", "Conflict"):
        return None, "Regime conflict: M1, M5 and M15 do not agree" if state == "Conflict" else "Waiting for M5/M15"
    a, last, price = atr(c), c[-1], live["close"]
    if a <= 0:
        return None, "Market is not moving"
    if any(x["high"] - x["low"] > 3 * a for x in (last, live)):
        return None, "Spike over 3 ATR, blocked"
    close = [x["close"] for x in c]
    e21, e50, e200 = ema(close[-150:], 21), ema(close[-250:], 50), ema(close, 200)
    span = c[-120:]
    swings = levels(span, 1) + levels(span, -1)
    day = _previous_day(history) if history else None
    walls = swings + rounds(price, pair) + list(day or ())
    found, r, (k, ks) = patterns(c), rsi(close, 7), stochastic(c)
    low_band, _, high_band = bollinger(close)
    top, bottom = max(x["high"] for x in c[-31:-1]), min(x["low"] for x in c[-31:-1])
    why_not = f"{state}: no setup"
    for d, side in ((1, "UP"), (-1, "DOWN")):
        if (state == "Uptrend" and d < 0) or (state == "Downtrend" and d > 0):
            continue
        if (live["close"] - live["open"]) * d <= 0:
            continue
        near, far = ("low", "high") if d > 0 else ("high", "low")
        tip = last[near]
        size = (last["high"] - last["low"]) or 1e-12
        wick = (min(last["open"], last["close"]) - last["low"]) if d > 0 else (last["high"] - max(last["open"], last["close"]))
        against = (last["high"] - max(last["open"], last["close"])) if d > 0 else (min(last["open"], last["close"]) - last["low"])
        pat = max([p[2] for p in found if p[1] == d] or [0])
        # fair value gap, or order block (last opposite candle before a strong push)
        zone_hit = False
        for i in range(len(c) - 25, len(c) - 2):
            before, push, after = c[i - 1], c[i], c[i + 1]
            gap = (after[near] - before[far]) * d
            if gap > 0.2 * a and (tip - after[near]) * d <= 0 and (tip - before[far]) * d >= -0.3 * a:
                zone_hit = True
            if (push["close"] - push["open"]) * d > 1.2 * a and (before["close"] - before["open"]) * d < 0 \
                    and before["low"] - 0.1 * a <= tip <= before["high"] + 0.1 * a:
                zone_hit = True
        why = [state + " regime"]
        if state == "Sideways":
            if (price - (top if d > 0 else bottom)) * d > 0:
                why_not = "Sideways: breakout in progress"
                continue
            place = (price - bottom) / ((top - bottom) or 1e-12)
            if not (place <= 0.3 if d > 0 else place >= 0.7):
                why_not = "Sideways: middle of the range (no-man's land)"
                continue
            edge = bottom if d > 0 else top
            if abs(tip - edge) > 0.35 * a or (price - edge) * d <= 0 or not (pat >= 0.6 or wick >= 0.4 * size):
                why_not = "Sideways: no confirmed rejection at the range edge"
                continue
            if adx(higher[0]) >= 22 and trend(higher[0][-120:]) == -d:
                why_not = "Regime conflict: M5 trends the other way"
                continue
            kind, score = "Reversal", 52
        else:
            pulled = any(abs(x[near] - e) <= 0.3 * a for x in c[-4:] for e in (e21, e50)) or zone_hit
            broke = (last["close"] - (top if d > 0 else bottom)) * d > 0
            if not (pulled or broke) or (price - e21) * d <= 0:
                why_not = f"{state}: no pullback or breakout"
                continue
            if any(0 < (v - price) * d < 0.8 * a for v in walls):
                why_not = f"{state}: level or round number closer than 0.8 ATR ahead"
                continue
            if against >= 0.55 * size and size >= a:
                why_not = f"{state}: strong rejection against the trade"
                continue
            kind, score = ("Pullback", 55) if pulled else ("Breakout", 52)
        why.append(kind + " setup")
        for hit, points, text in (
                (any(abs(tip - v) <= 0.35 * a for v in swings), 10, "Support/resistance"),
                (zone_hit, 5, "FVG / order block"),
                (any(abs(tip - v) <= 0.3 * a for v in rounds(price, pair)), 4, "Round number"),
                (bool(day) and any(abs(tip - v) <= 0.4 * a for v in day), 6, "Previous day high/low"),
                (wick >= 0.35 * size, 5, "Rejection wick"),
                ((live["close"] - live["open"]) * d >= 0.3 * a, 5, "Live pressure"),
                ((r <= 35 if d > 0 else r >= 65) if state == "Sideways" else 25 < r < 75, 6, f"RSI7 {r:.0f}"),
                ((k - ks) * d > 0, 5, "Stochastic turning"),
                ((tip - (low_band if d > 0 else high_band)) * d <= 0.2 * a if state == "Sideways" else (price - e200) * d > 0, 4,
                 "Bollinger edge" if state == "Sideways" else "EMA200 side")):
            if hit:
                score += points
                why.append(text)
        score = min(95, round(score + 12 * pat))
        why += [p[0] for p in found if p[1] == d][:2]
        if score < MIN_STRENGTH:
            why_not = f"{state}: no Medium or Super setup"
            continue
        return {"side": side, "d": d, "price": price, "atr": a, "strength": score, "kind": kind, "why": why}, "Setup found"
    return None, why_not
