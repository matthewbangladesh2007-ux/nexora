"""Finds setups from closed candles only and manages open trades. No AI needed."""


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


def levels(candles, d):
    """Swing highs (d=1) or swing lows (d=-1)."""
    key, pick = ("high", max) if d > 0 else ("low", min)
    return [candles[i][key] for i in range(3, len(candles) - 3)
            if candles[i][key] == pick(c[key] for c in candles[i - 3:i + 4])]


def find(rows, group):
    """rows: closed M1 candles. Returns (setup or None, reason)."""
    if len(rows) < 400:
        return None, "Waiting for more candles"
    price, a = rows[-1]["close"], atr(rows)
    if a <= 0:
        return None, "Market is not moving"
    m5, m15 = group(rows, 5)[:-1], group(rows, 15)[:-1]
    d = trend(m5)
    if not d or trend(m15) == -d:
        return None, "M5 and M15 trends disagree"
    close = [c["close"] for c in rows[-120:]]
    last, before = rows[-1], rows[-21:-1]
    body = (last["close"] - last["open"]) * d
    edge = max(c["high"] for c in before) if d > 0 else min(c["low"] for c in before)
    breakout = (price - edge) * d > 0 and body > 0.5 * (last["high"] - last["low"])
    path = sum(abs(y - x) for x, y in zip(close[-30:], close[-29:]))
    if not breakout and (not path or abs(close[-1] - close[-30]) / path < 0.15):
        return None, "Choppy market, price keeps going up and down"
    slow = ema(close, 21)
    touched = any(((c["low"] if d > 0 else c["high"]) - slow) * d <= 0.3 * a for c in rows[-6:])
    pullback = touched and body > 0 and (price - ema(close, 9)) * d > 0
    if not (breakout or pullback):
        return None, "Trend is clear, waiting for a pullback or breakout"
    if (price - slow) * d > 3 * a:
        return None, "Price already moved too far, not chasing"
    moves = [y - x for x, y in zip(close[-15:], close[-14:])]
    rsi = 100 * sum(m for m in moves if m > 0) / (sum(abs(m) for m in moves) or 1)
    if (rsi > 80 and d > 0) or (rsi < 20 and d < 0):
        return None, "Overbought or oversold"
    swing = min(c["low"] for c in rows[-10:]) if d > 0 else max(c["high"] for c in rows[-10:])
    risk = max((price - swing) * d + 0.3 * a, 1.5 * a)
    if risk > 7 * a:
        return None, "Safe stop would be too far"
    ahead = [v for v in levels(m5[-150:], d) + levels(m15[-100:], d) if (v - price) * d > 0.5 * a]
    hour = max(c["high"] for c in rows[-60:]) - min(c["low"] for c in rows[-60:])
    reward = (min(ahead, key=lambda v: abs(v - price)) - price) * d - 0.2 * a if ahead else max(hour, risk)
    reward = min(reward, 15 * a)  # keep the target reachable
    if reward < risk or reward < 2.5 * a:
        return None, "Support or resistance is too close for a worthwhile target"
    return {"side": "BUY" if d > 0 else "SELL", "d": d, "price": price, "atr": a,
            "sl": round(price - d * risk, 5), "tp": round(price + d * reward, 5),
            "kind": "Breakout" if breakout else "Pullback"}, "Setup found"


def manage(sig, rows, group, now):
    """Adds advice to a running trade. Entry and original stop are never changed."""
    d = 1 if sig["side"] == "BUY" else -1
    price, a, risk = rows[-1]["close"], atr(rows), abs(sig["entry"] - sig["sl"])
    tp, moves = sig["tp"][0], sig.setdefault("moves", [])
    one, five = trend(rows[-120:]), trend(group(rows, 5))
    gain = (price - sig["entry"]) * d
    if gain > 0.7 * (tp - sig["entry"]) * d and one == d and five == d and sum("tp" in m for m in moves) < 2:
        target = round(tp + d * 3 * a, 5)
        stop = round(sig["entry"] + d * max(0.1 * risk, gain - 2 * a), 5)
        if (price - stop) * d > 0:
            moves.append({"time": now, "tp": target, "stop": stop, "text": f"Momentum strong: target moved to {target}, stop to {stop}"})
            sig["tp"] = sig["lv"] = [target]
    elif one == -d and five == -d and not any(m.get("exit") for m in moves):
        moves.append({"time": now, "exit": True, "text": f"Momentum turned at {price}: consider closing now"})
