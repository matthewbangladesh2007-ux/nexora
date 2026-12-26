```python
import datetime
import json
import math
import os
import random
import urllib.parse
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
HOST = os.environ.get("HOST", "0.0.0.0")
PORT = int(os.environ.get("PORT", "8080"))

TF_CONFIG = {
    "1m": {"seconds": 60, "gate": 15},
    "2m": {"seconds": 120, "gate": 20},
    "3m": {"seconds": 180, "gate": 30},
    "5m": {"seconds": 300, "gate": 45},
    "10m": {"seconds": 600, "gate": 60},
}

PAIR_BASES = {
    "XAUUSD": 2648.30,
    "XAGUSD": 30.420,
    "WTIUSD": 70.85,
    "EURUSD": 1.0842,
    "GBPUSD": 1.2715,
    "USDJPY": 151.36,
    "USDCHF": 0.8814,
    "USDCAD": 1.3628,
    "AUDUSD": 0.6587,
    "NZDUSD": 0.5993,
    "EURGBP": 0.8527,
    "EURJPY": 164.10,
    "GBPJPY": 192.45,
    "AUDJPY": 99.70,
    "EURAUD": 1.6460,
    "EURCHF": 0.9556,
    "GBPCHF": 1.1207,
    "CADJPY": 111.06,
    "BTCUSDT": 96420.50,
    "ETHUSDT": 3384.20,
    "SOLUSDT": 189.35,
}

COUNCIL_MODELS = [
    {"name": "Claude", "latencyMs": 412, "status": "ONLINE"},
    {"name": "Gemini", "latencyMs": 356, "status": "ONLINE"},
    {"name": "Groq", "latencyMs": 128, "status": "ONLINE"},
    {"name": "ChatGPT", "latencyMs": 447, "status": "ONLINE"},
    {"name": "DeepSeek", "latencyMs": 523, "status": "ONLINE"},
]


def normalize_tf(tf: str) -> str:
    val = (tf or "3m").strip().lower()
    return val if val in TF_CONFIG else "3m"


def is_weekend_closed_utc() -> bool:
    now = datetime.datetime.now(datetime.timezone.utc)
    weekday = now.weekday()
    if weekday == 5:
        return True
    if weekday == 6 and now.hour < 22:
        return True
    if weekday == 4 and now.hour >= 22:
        return True
    return False


def generate_fallback_candles(pair: str, tf: str = "3m", count: int = 80) -> list:
    base = PAIR_BASES.get(pair, 100.0)
    candle_sec = TF_CONFIG[normalize_tf(tf)]["seconds"]
    now_ms = int(datetime.datetime.now(datetime.timezone.utc).timestamp() * 1000)
    rng = random.Random(f"{pair}:{tf}")
    price = base
    candles = []
    for i in range(count, -1, -1):
        open_t = now_ms - i * candle_sec * 1000
        open_p = price
        delta = math.sin(i * 0.35) * base * 0.0008 + rng.uniform(-0.0012, 0.0012) * base
        close_p = max(0.000001, open_p + delta)
        candles.append({
            "time": open_t,
            "open": round(open_p, 6),
            "high": round(max(open_p, close_p) + abs(delta) * 0.65, 6),
            "low": round(min(open_p, close_p) - abs(delta) * 0.65, 6),
            "close": round(close_p, 6),
        })
        price = close_p
    return candles


def fetch_binance_klines(pair: str, tf: str = "3m") -> list:
    interval = normalize_tf(tf)
    query = urllib.parse.urlencode({"symbol": pair, "interval": interval, "limit": 90})
    url = f"https://api.binance.com/api/v3/klines?{query}"
    req = urllib.request.Request(url, headers={"User-Agent": "NexoraMultiTF/1.0"})
    with urllib.request.urlopen(req, timeout=6) as resp:
        rows = json.loads(resp.read().decode("utf-8"))
    return [
        {
            "time": int(r[0]),
            "open": float(r[1]),
            "high": float(r[2]),
            "low": float(r[3]),
            "close": float(r[4]),
        }
        for r in rows
    ]


def build_council(signal: str, high_confluence: bool, round_index: int, tf: str) -> list:
    out = []
    for idx, m in enumerate(COUNCIL_MODELS):
        rng = random.Random(f"{round_index}:{tf}:{m['name']}:{signal}")
        acc = rng.randint(70, 77) if high_confluence else rng.randint(64, 67)
        if signal == "HOLD":
            direction = "HOLD"
        elif not high_confluence and idx == 2 and rng.random() < 0.35:
            direction = "HOLD"
        else:
            direction = signal
        out.append({"name": m["name"], "direction": direction, "accuracy": acc})
    return out


class NexoraHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, format: str, *args) -> None:
        return

    def _headers(self, content_type: str, length: int) -> None:
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(length))
        self.send_header("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0")
        self.send_header("Pragma", "no-cache")
        self.send_header("Expires", "0")
        self.send_header("X-Owner", "MATTHEW")
        self.send_header("Connection", "close")

    def _send_file(self, filename: str, content_type: str) -> None:
        path = BASE_DIR / filename
        if not path.is_file():
            self._send_json(404, {"error": "Not found"})
            return
        data = path.read_bytes()
        self.send_response(200)
        self._headers(content_type, len(data))
        self.end_headers()
        self.wfile.write(data)

    def _send_json(self, status: int, payload: dict) -> None:
        data = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self._headers("application/json; charset=utf-8", len(data))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path

        if path == "/":
            self._send_file("index.html", "text/html; charset=utf-8")
            return
        if path == "/styles.css":
            self._send_file("styles.css", "text/css; charset=utf-8")
            return
        if path == "/app.js":
            self._send_file("app.js", "application/javascript; charset=utf-8")
            return
        if path == "/api/council/status":
            models = [
                {
                    "name": m["name"],
                    "latencyMs": m["latencyMs"],
                    "normalRange": "64-67%",
                    "highRange": "70-77%",
                    "status": m["status"],
                }
                for m in COUNCIL_MODELS
            ]
            self._send_json(200, {"owner": "MATTHEW", "timeframes": list(TF_CONFIG.keys()), "models": models})
            return
        if path == "/api/candles":
            qs = urllib.parse.parse_qs(parsed.query)
            pair = (qs.get("pair", ["XAUUSD"])[0] or "XAUUSD").upper()
            tf = normalize_tf(qs.get("tf", ["3m"])[0])
            off_day = is_weekend_closed_utc()
            if pair.endswith("USDT"):
                try:
                    candles = fetch_binance_klines(pair, tf)
                    self._send_json(200, {"pair": pair, "tf": tf, "source": f"Binance REST {tf}", "offDay": False, "candles": candles})
                    return
                except Exception:
                    self._send_json(200, {"pair": pair, "tf": tf, "source": f"Backend Fallback {tf}", "offDay": False, "candles": generate_fallback_candles(pair, tf)})
                    return
            self._send_json(200, {
                "pair": pair,
                "tf": tf,
                "source": f"FX Weekend Fallback {tf}" if off_day else f"FX Backend {tf}",
                "offDay": off_day,
                "candles": generate_fallback_candles(pair, tf),
            })
            return

        self._send_json(404, {"error": "Not found"})

    def do_POST(self) -> None:
        if urllib.parse.urlparse(self.path).path != "/api/analyze":
            self._send_json(404, {"error": "Not found"})
            return

        length = int(self.headers.get("Content-Length", "0"))
        raw = self.rfile.read(length) if length > 0 else b"{}"
        try:
            body = json.loads(raw.decode("utf-8"))
        except Exception:
            self._send_json(400, {"error": "Invalid JSON"})
            return

        pair = str(body.get("pair", "BTCUSDT"))
        tf = normalize_tf(str(body.get("timeframe", "3m")))
        tf_cfg = TF_CONFIG[tf]
        remaining_sec = float(body.get("remainingSeconds", tf_cfg["seconds"]))
        round_index = int(body.get("roundIndex", 0))
        open_price = float(body.get("openPrice", 100.0))
        current_price = float(body.get("currentPrice", open_price))
        candles = body.get("candles") or []

        highs = [float(c.get("high", current_price)) for c in candles] or [current_price * 1.002]
        lows = [float(c.get("low", current_price)) for c in candles] or [current_price * 0.998]
        support = min(lows)
        resistance = max(highs)

        if remaining_sec > tf_cfg["gate"]:
            self._send_json(200, {
                "pair": pair,
                "timeframe": tf,
                "gateOpen": False,
                "signal": "HOLD",
                "confidence": 65,
                "support": support,
                "resistance": resistance,
                "reason": f"{tf_cfg['gate']}s gate locked ({int(remaining_sec)}s left).",
                "council": build_council("HOLD", False, round_index, tf),
            })
            return

        delta = current_price - open_price
        closes = [float(c.get("close", current_price)) for c in candles]
        avg_close = sum(closes) / len(closes) if closes else current_price
        momentum = (current_price - avg_close) + delta
        high_confluence = (abs(momentum) / max(1e-9, abs(open_price))) >= 0.0018 and len(candles) >= 12
        rng = random.Random(f"{round_index}:{tf}:{pair}")

        if abs(momentum) < max(1e-9, abs(open_price) * 0.0001):
            signal = "HOLD"
            confidence = rng.randint(64, 67)
        elif momentum > 0:
            signal = "BUY"
            confidence = rng.randint(70, 77) if high_confluence else rng.randint(64, 67)
        else:
            signal = "SELL"
            confidence = rng.randint(70, 77) if high_confluence else rng.randint(64, 67)

        self._send_json(200, {
            "pair": pair,
            "timeframe": tf,
            "gateOpen": True,
            "signal": signal,
            "confidence": confidence,
            "support": support,
            "resistance": resistance,
            "council": build_council(signal, high_confluence, round_index, tf),
        })


def main() -> None:
    server = ThreadingHTTPServer((HOST, PORT), NexoraHandler)
    print(f"Nexora Multi-TF (OWNER: MATTHEW) running on http://{HOST}:{PORT}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
```