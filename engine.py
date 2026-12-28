"""Finds setups from closed candles only and manages open trades. No AI needed."""


def ema(values, n):
    e = values[0]
    for v in values:
        e += (v - e) * 2 / (n + 1)
    return e


# timeframe minutes: (fast EMA, slow EMA, pullback EMA, RSI period, RSI limit, Bollinger period, deviation)
# Short candles react faster; long candles use slower, steadier values. Starting values, not backtested.
PROFILES = {1: (9, 21, 21, 7, 80, 20, 2.0), 2: (9, 21, 21, 9, 78, 20, 2.0), 3: (9, 21, 21, 9, 76, 20, 2.0),
            5: (9, 21, 21, 14, 72, 20, 2.0), 10: (9, 26, 21, 14, 70, 20, 2.0), 15: (12, 26, 21, 14, 70, 20, 2.0),
            30: (20, 50, 20, 14, 70, 20, 2.0), 60: (20, 50, 20, 14, 70, 20, 2.0)}


def exhausted(close, d, p):
    """True when RSI AND Bollinger both say the move in direction d is already stretched."""
    _, _, _, period, limit, bb, dev = p
    moves = [y - x for x, y in zip(close[-period - 1:], close[-period:])]
    rsi = 100 * sum(m for m in moves if m > 0) / (sum(map(abs, moves)) or 1)
    last = close[-bb:]
    mean = sum(last) / len(last)
    width = dev * (sum((y - mean) ** 2 for y in last) / len(last)) ** 0.5
    return (rsi > limit if d > 0 else rsi < 100 - limit) and (close[-1] - mean) * d > width


def trend(candles, fast_n=9, slow_n=21):
    close = [c["close"] for c in candles]
    fast, slow = ema(close, fast_n), ema(close, slow_n)
    return 1 if fast > slow else -1 if fast < slow else 0


def atr(rows):
    return sum(c["high"] - c["low"] for c in rows[-14:]) / 14


def levels(candles, d):
    """Swing highs (d=1) or swing lows (d=-1)."""
    key, pick = ("high", max) if d > 0 else ("low", min)
    return [candles[i][key] for i in range(3, len(candles) - 3)
            if candles[i][key] == pick(c[key] for c in candles[i - 3:i + 4])]


GRID = {"XAUUSD": 5, "BTCUSD": 500, "USDJPY": 0.5}  # round numbers, others every 0.005


def rounds(price, pair):
    step = GRID.get(pair, 0.005)
    base = int(price / step)
    return [round((base + i) * step, 5) for i in range(-3, 5)]


def find(rows, group, pair=""):
    """rows: closed M1 candles. Returns (setup or None, reason)."""
    if len(rows) < 400:
        return None, "Waiting for more candles"
    price, a = rows[-1]["close"], atr(rows)
    if a <= 0:
        return None, "Market is not moving"
    m5, m15 = group(rows, 5)[:-1], group(rows, 15)[:-1]
    d, tip_rev = 0, None
    for side in (1, -1):  # 1: buy at a bottom, -1: sell at a top
        key, pick = ("low", min) if side > 0 else ("high", max)
        end = pick(c[key] for c in rows[-120:])
        three = [c["high" if side > 0 else "low"] for c in rows[-4:-1]]
        line = max(three) if side > 0 else min(three)
        if (pick(c[key] for c in rows[-10:]) == end and (price - line) * side > 0
                and (price - rows[-1]["open"]) * side > 0
                and (price - ema([c["close"] for c in rows[-60:]], 9)) * side > 0
                and (price - end) * side <= 5 * a):
            d, tip_rev = side, end
    d = d or trend(m5)
    if tip_rev is None and (not d or trend(m15) == -d):
        return None, "M5 and M15 trends disagree"
    if tip_rev is not None and trend(m15) == -d and trend(group(rows, 60)) == -d:
        return None, "Strong higher timeframe trend against this reversal"
    close = [c["close"] for c in rows[-120:]]
    last, before = rows[-1], rows[-21:-1]
    body = (last["close"] - last["open"]) * d
    path = sum(abs(y - x) for x, y in zip(close[-30:], close[-29:]))
    if tip_rev is None and (not path or abs(close[-1] - close[-30]) / path < 0.07):
        return None, "Choppy market, price keeps going up and down"
    slow = ema(close, 21)
    touched = any(((c["low"] if d > 0 else c["high"]) - slow) * d <= 0.3 * a for c in rows[-6:])
    pullback = touched and body > 0 and (price - ema(close, 9)) * d > 0
    # rejection: a long wick or an engulfing candle at a swing level or round number
    prev, low, high = rows[-2], last["low"], last["high"]
    wick = (min(last["open"], price) - low) if d > 0 else (high - max(last["open"], price))
    engulf = body > 0 and (prev["close"] - prev["open"]) * d < 0 and (price - prev["open"]) * d > 0
    tip = low if d > 0 else high
    key = levels(m5[-150:], -d) + levels(m15[-100:], -d) + rounds(price, pair)
    rejection = body > 0 and (engulf or wick > 0.5 * (high - low)) and any(abs(tip - v) <= 0.5 * a for v in key)
    # liquidity sweep: the wick takes the recent extreme, the candle closes back inside
    older = min(c["low"] for c in before) if d > 0 else max(c["high"] for c in before)
    sweep = (older - tip) * d > 0 and (price - older) * d > 0
    low60, high60 = min(c["low"] for c in rows[-60:]), max(c["high"] for c in rows[-60:])
    place = (price - low60) / ((high60 - low60) or 1)
    if tip_rev is None and not pullback and ((place < 0.5 and d < 0) or (place > 0.5 and d > 0)):
        return None, "Holding: too close to the recent bottom to sell" if d < 0 else "Holding: too close to the recent top to buy"
    if body <= 0:
        return None, "Holding: price has not turned yet"
    recent = rows[-4:-1]
    edge = max(c["high"] for c in recent) if d > 0 else min(c["low"] for c in recent)
    momentum = trend(m5) == d and trend(m15) == d and body > 0.55 * (high - low) and body > 0.6 * a and (price - edge) * d > 0
    if tip_rev is None and not (pullback or rejection or sweep or momentum):
        return None, "Trend is clear, waiting for an entry pattern"
    if tip_rev is None and (price - slow) * d > 3 * a:
        return None, "Price already moved too far, not chasing"
    moves = [y - x for x, y in zip(close[-15:], close[-14:])]
    rsi = 100 * sum(m for m in moves if m > 0) / (sum(abs(m) for m in moves) or 1)
    if tip_rev is None and ((rsi > 80 and d > 0) or (rsi < 20 and d < 0)):
        return None, "Overbought or oversold"
    swing = min(c["low"] for c in rows[-10:]) if d > 0 else max(c["high"] for c in rows[-10:])
    swing = swing if tip_rev is None else tip_rev
    risk = max((price - swing) * d + 0.3 * a, 1.5 * a)
    if risk > 7 * a:
        return None, "Safe stop would be too far"
    # keep the stop just beyond a round number that sits right next to it
    for v in rounds(price, pair):
        stop = price - d * risk
        if 0 <= (stop - v) * d <= 0.3 * a:
            risk = (price - v) * d + 0.2 * a
    ahead = [v for v in levels(m15[-100:], d) if (v - price) * d > 0]
    edge60 = high60 if d > 0 else low60  # a fresh top or bottom is also a level
    if (edge60 - price) * d > 0:
        ahead.append(edge60)
    hour = max(c["high"] for c in rows[-60:]) - min(c["low"] for c in rows[-60:])
    reward = (min(ahead, key=lambda v: abs(v - price)) - price) * d - 0.2 * a if ahead else max(hour, risk)
    reward = min(reward, 1.5 * risk)  # the next level decides, at most 1.5R
    if reward < risk or reward < 1.4 * a:
        return None, "Support or resistance is too close for a worthwhile target"
    return ({"side": "BUY" if d > 0 else "SELL", "d": d, "price": price, "atr": a,
            "sl": round(price - d * risk, 5), "tp": round(price + d * reward, 5),
            "kind": "Reversal" if tip_rev is not None else "Liquidity sweep" if sweep else "Rejection" if rejection else "Pullback" if pullback else "Momentum"}
            | {"why": ["Turn confirmed at a 2 hour extreme" if tip_rev is not None else "M5 trend agrees, M15 not against", f"RSI {rsi:.0f}",
                       "MACD agrees" if (ema(close, 12) - ema(close, 26)) * d > 0 else "MACD not yet turned",
                       "Stop beyond recent swing", "Target before the next level or round number"]}), "Setup found"


def manage(sig, rows, group, now):
    """Adds advice to a running trade. Entry and original stop are never changed."""
    d = 1 if sig["side"] == "BUY" else -1
    price, a, risk = rows[-1]["close"], atr(rows), abs(sig["entry"] - sig["sl"])
    tp, moves = sig["tp"][0], sig.setdefault("moves", [])
    one, five = trend(rows[-120:]), trend(group(rows, 5))
    gain = (price - sig["entry"]) * d
    if one == -d and five == -d and not any(m.get("exit") for m in moves):
        moves.append({"time": now, "exit": True, "text": f"Momentum turned at {price}: consider closing now"})


def close_previous(rows, price, now):
    """A new signal on a pair ends the one before it. rows: {time: signal}."""
    for s in rows.values():
        if s["result"] == "Running":  # 1:1 not reached: a loss if behind, otherwise only "Closed", never a profit
            gain = (price - s["entry"]) * (1 if s["side"] == "BUY" else -1)
            s.update(result="SL" if gain < 0 else "Closed", exitTime=int(now), closedAt=price, replaced=True)
        elif s.get("chase"):
            s.update(chase=False, replaced=True)
