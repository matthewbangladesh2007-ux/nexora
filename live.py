"""Free live candles from Deriv's public WebSocket (no key needed)."""
import json, time
import websocket  # websocket-client

URL = "wss://api.derivws.com/trading/v1/options/ws/public"
SECONDS = {"1min": 60, "5min": 300, "15min": 900, "1h": 3600, "4h": 14400, "1day": 86400}

def symbol(pair):
    return ("cry" if pair == "BTCUSD" else "frx") + pair

def request(pair, interval, size, **more):
    return json.dumps({"ticks_history": symbol(pair), "style": "candles", "granularity": SECONDS[interval],
                       "count": size, "end": "latest", "adjust_start_time": 1, **more})

def candle(c, key="epoch"):
    return {"time": int(c[key]), **{k: float(c[k]) for k in ("open", "high", "low", "close")}}

def history(pair, interval, size):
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
    """Runs forever, reconnecting after any failure."""
    names = {symbol(p): p for p in pairs}
    while True:
        try:
            ws = websocket.create_connection(URL, timeout=60)
            for p in pairs:
                ws.send(request(p, "1min", 5000, subscribe=1))
            while True:
                d = json.loads(ws.recv())
                if d.get("error"):
                    on_state(d["error"].get("message", "error"))
                elif d.get("msg_type") == "candles":
                    on_rows(names[d["echo_req"]["ticks_history"]], [candle(c) for c in d["candles"]])
                elif d.get("msg_type") == "ohlc":
                    on_rows(names[d["ohlc"]["symbol"]], [candle(d["ohlc"], "open_time")])
        except Exception as error:
            on_state(f"{type(error).__name__}: {error}"[:150])
            time.sleep(5)
