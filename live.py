"""Free live candles from Deriv's public WebSocket (no key needed)."""
import json, threading, time
import websocket  # websocket-client

URL = "wss://api.derivws.com/trading/v1/options/ws/public"
SECONDS = {"1min": 60, "5min": 300, "15min": 900, "30min": 1800, "1h": 3600, "4h": 14400, "1day": 86400}

def symbol(pair):
    return ("cry" if pair == "BTCUSD" else "frx") + pair

def request(pair, interval, size, **more):
    return json.dumps({"ticks_history": symbol(pair), "style": "candles", "granularity": SECONDS[interval],
                       "count": size, "end": "latest", "adjust_start_time": 1, **more})

def candle(c, key="epoch"):
    return {"time": int(c[key]), **{k: float(c[k]) for k in ("open", "high", "low", "close")}}

_gate, _cache, _last = threading.Lock(), {}, [0.0]

def history(pair, interval, size):
    """One request at a time, spaced out, cached, with a retry after 429."""
    key = (pair, interval, size)
    keep = 5 if interval == "1min" else min(SECONDS[interval] // 2, 600)
    with _gate:
        if key in _cache and time.time() - _cache[key][0] < keep:
            return _cache[key][1]
        for attempt in range(3):
            time.sleep(max(0, _last[0] + 1.5 - time.time()))
            try:
                rows = _history(pair, interval, size)
                _cache[key] = (time.time(), rows)
                return rows
            except Exception as error:
                if "429" not in str(error) or attempt == 2:
                    raise
                time.sleep(3 * (attempt + 1))
            finally:
                _last[0] = time.time()

def _history(pair, interval, size):
    ws = websocket.create_connection(URL, timeout=20)
    try:
        ws.send(request(pair, interval, size))
        data = json.loads(ws.recv())
    finally:
        ws.close()
    if data.get("error") or not data.get("candles"):
        raise RuntimeError("Deriv: " + data.get("error", {}).get("message", "no candles"))
    return [candle(c) for c in data["candles"]]

def stream(pairs, on_rows, on_state):
    """Runs forever, reconnecting after any failure. A closed market refuses a live
    subscription, so its past candles are asked for without one."""
    names = {symbol(p): p for p in pairs}
    wait = 5
    while True:
        try:
            ws = websocket.create_connection(URL, timeout=30)
            for p in pairs:
                ws.send(request(p, "1min", 5000, subscribe=1))
                time.sleep(1)
            closed, started = set(), time.time()
            while not (closed and time.time() - started > 60):  # retry closed markets every minute
                try:
                    d = json.loads(ws.recv())
                except websocket.WebSocketTimeoutException:
                    if closed:
                        break
                    raise
                echo = d.get("echo_req", {})
                if d.get("error"):
                    code = d["error"].get("code", "") + " " + d["error"].get("message", "")
                    name = echo.get("ticks_history")
                    if "closed" in code.lower() and echo.get("subscribe") and name in names:
                        closed.add(name)
                        ws.send(request(names[name], "1min", 5000))
                    else:
                        on_state(d["error"].get("message", "error"))
                elif d.get("msg_type") == "candles":
                    wait = 5
                    on_rows(names[echo["ticks_history"]], [candle(c) for c in d["candles"]])
                elif d.get("msg_type") == "ohlc":
                    on_rows(names[d["ohlc"]["symbol"]], [candle(d["ohlc"], "open_time")])
            ws.close()
        except Exception as error:
            on_state(f"{type(error).__name__}: {error}"[:150])
            time.sleep(wait)
            wait = min(wait * 2, 120)  # back off while Deriv refuses
