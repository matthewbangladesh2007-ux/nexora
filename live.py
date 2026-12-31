"""Free live candles from Deriv's public WebSocket (no key needed)."""
import json, threading, time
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

closed_pairs = set()  # pairs Deriv currently reports as closed


def stream(pairs, on_rows, on_state):
    """Runs forever on one socket. A refused or closed symbol is retried alone, so it never stalls the others."""
    names = {symbol(p): p for p in pairs}
    wait = 5
    while True:
        ws = None
        try:
            ws = websocket.create_connection(URL, timeout=10)
            seen, asked, refused, loaded = {}, {}, set(), set()
            opened = heard = time.time()
            for p in pairs:
                ws.send(request(p, "1min", 5000, subscribe=1))
                asked[p] = time.time()
                time.sleep(1)
            while True:
                now = time.time()
                for p in refused:
                    if now - asked[p] > 60:
                        asked[p] = now
                        ws.send(request(p, "1min", 5000, subscribe=1))
                streaming = [p for p in pairs if p not in refused]
                if streaming and now - heard > 60:
                    raise RuntimeError("stream went silent")
                if now - opened > 300 and any(now - seen.get(p, opened) > 180 for p in streaming):
                    raise RuntimeError("one symbol stopped updating, reconnecting")
                try:
                    d = json.loads(ws.recv())
                except websocket.WebSocketTimeoutException:
                    continue
                echo = d.get("echo_req", {})
                name = echo.get("ticks_history")
                if d.get("error"):
                    error = d["error"]
                    if name not in names:
                        on_state(error.get("message", "error"))
                        continue
                    p = names[name]
                    if not echo.get("subscribe"):
                        continue
                    refused.add(p)
                    if "closed" in (error.get("code", "") + error.get("message", "")).lower():
                        closed_pairs.add(p)
                        if p not in loaded:  # past candles, once
                            loaded.add(p)
                            ws.send(request(p, "1min", 5000))
                    else:
                        on_state(f"{p}: " + error.get("message", "error"))
                elif d.get("msg_type") in ("candles", "ohlc"):
                    if d["msg_type"] == "ohlc":
                        p, rows = names[d["ohlc"]["symbol"]], [candle(d["ohlc"], "open_time")]
                    else:
                        p, rows = names[name], [candle(c) for c in d["candles"]]
                    if d["msg_type"] == "ohlc" or echo.get("subscribe"):
                        refused.discard(p)
                        closed_pairs.discard(p)
                        seen[p] = heard = time.time()
                        wait = 5
                    on_rows(p, rows)
        except Exception as error:
            on_state(f"{type(error).__name__}: {error}"[:150])
            time.sleep(wait)
            wait = min(wait * 2, 120)  # back off while Deriv refuses
        finally:
            if ws:
                ws.close()
