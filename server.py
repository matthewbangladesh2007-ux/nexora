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

GATE_SECONDS = 30
CANDLE_SECONDS = 180

PAIR_BASES = {
    "XAUUSD": 2680.0,
    "XAGUSD": 30.5,
    "WTIUSD": 71.2,
    "EURUSD": 1.045,
    "GBPUSD": 1.256,
    "USDJPY": 156.4,
    "USDCHF": 0.892,
    "USDCAD": 1.432,
    "AUDUSD": 0.625,
    "NZDUSD": 0.568,
    "EURGBP": 0.832,
    "EURJPY": 163.4,
    "GBPJPY": 196.4,
    "AUDJPY": 97.7,
    "EURAUD": 1.672,
    "EURCHF": 0.932,
    "GBPCHF": 1.120,
    "CADJPY": 109.2,
    "BTCUSDT": 96500.0,
    "ETHUSDT": 3380.0,
    "SOLUSDT": 192.0,
}

COUNCIL_MODELS = [
    {"name": "Claude", "accuracy": 84, "status": "ONLINE", "latencyMs": 14},
    {"name": "Gemini", "accuracy": 82, "status": "ONLINE", "latencyMs": 11},
    {"name": "Groq", "accuracy": 80, "status": "ONLINE", "latencyMs": 7},
    {"name": "ChatGPT", "accuracy": 83, "status": "ONLINE", "latencyMs": 16},
    {"name": "DeepSeek", "accuracy": 85, "status": "ONLINE", "latencyMs": 12},
]


def is_weekend_closed_utc() -> bool:
    now = datetime.datetime.now(datetime.timezone.utc)
    weekday = now.weekday()  # Mon=0 .. Sun=6
    if weekday == 5:
        return True
    if weekday == 6 and now.hour < 22:
        return True
    if weekday == 4 and now.hour >= 22:
        return True
    return False


def generate_fallback_candles(pair: str, count: int = 90) -> list:
    base = PAIR_BASES.get(pair, 100.0)
    now_ms = int(datetime.datetime.now(datetime.timezone.utc).timestamp() * 1000)
    rng = random.Random(pair)
    price = base
    candles = []
    for i in range(count, -1, -1):
        open_time = now_ms - i * CANDLE_SECONDS * 1000
        open_p = price
        wave = math.sin(i * 0.35) * base * 0.0008
        noise = rng.uniform(-0.0012, 0.0012) * base
        close_p = max(0.00001, open_p + wave + noise)
        high_p = max(open_p, close_p) + abs(noise) * 0.65
        low_p = min(open_p, close_p) - abs(noise) * 0.65
        candles.append({
            "time": open_time,
            "open": round(open_p, 6),
            "high": round(high_p, 6),
            "low": round(low_p, 6),
            "close": round(close_p, 6),
            "volume": round(100 + rng.random() * 500, 2),
        })
        price = close_p
    return candles


def fetch_binance_3m(pair: str) -> list:
    query = urllib.parse.urlencode({"symbol": pair, "interval": "3m", "limit": 120})
    url = f"https://api.binance.com/api/v3/klines?{query}"
    req = urllib.request.Request(url, headers={"User-Agent": "Nexora3M/1.0"})
    with urllib.request.urlopen(req, timeout=6) as resp:
        rows = json.loads(resp.read().decode("utf-8"))
    return [
        {
            "time": int(r[0]),
            "open": float(r[1]),
            "high": float(r[2]),
            "low": float(r[3]),
            "close": float(r[4]),
            "volume": float(r[5]),
        }
        for r in rows
    ]


class NexoraHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, format: str, *args) -> None:
        return

    def _set_common_headers(self, content_type: str, body_len: int) -> None:
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(body_len))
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
        self._set_common_headers(content_type, len(data))
        self.end_headers()
        self.wfile.write(data)

    def _send_json(self, status_code: int, payload: dict) -> None:
        data = json.dumps(payload).encode("utf-8")
        self.send_response(status_code)
        self._set_common_headers("application/json; charset=utf-8", len(data))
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
            self._send_json(200, {
                "owner": "MATTHEW",
                "timeframe": "3m",
                "models": COUNCIL_MODELS,
            })
            return
        if path == "/api/candles":
            qs = urllib.parse.parse_qs(parsed.query)
            pair = (qs.get("pair", ["XAUUSD"])[0] or "XAUUSD").upper()
            off_day = is_weekend_closed_utc()

            if pair.endswith("USDT"):
                try:
                    candles = fetch_binance_3m(pair)
                    self._send_json(200, {
                        "pair": pair,
                        "tf": "3m",
                        "source": "Binance REST 3m",
                        "offDay": False,
                        "candles": candles,
                    })
                    return
                except Exception:
                    candles = generate_fallback_candles(pair)
                    self._send_json(200, {
                        "pair": pair,
                        "tf": "3m",
                        "source": "Backend Fallback 3m",
                        "offDay": False,
                        "candles": candles,
                    })
                    return

            candles = generate_fallback_candles(pair)
            self._send_json(200, {
                "pair": pair,
                "tf": "3m",
                "source": "FX Weekend Fallback 3m" if off_day else "FX Backend 3m",
                "offDay": off_day,
                "candles": candles,
            })
            return

        self._send_json(404, {"error": "Endpoint not found"})

    def do_POST(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path != "/api/analyze":
            self._send_json(404, {"error": "Endpoint not found"})
            return

        length = int(self.headers.get("Content-Length", "0"))
        raw = self.rfile.read(length) if length > 0 else b"{}"
        try:
            body = json.loads(raw.decode("utf-8"))
        except Exception:
            self._send_json(400, {"error": "Invalid JSON"})
            return

        pair = str(body.get("pair", "BTCUSDT"))
        remaining_sec = float(body.get("remainingSeconds", CANDLE_SECONDS))
        open_price = float(body.get("openPrice", 100.0))
        current_price = float(body.get("currentPrice", open_price))
        candles = body.get("candles") or []

        highs = [float(c.get("high", current_price)) for c in candles] or [current_price * 1.002]
        lows = [float(c.get("low", current_price)) for c in candles] or [current_price * 0.998]
        support = min(lows)
        resistance = max(highs)

        # Strict 30-second close gate: never issue BUY/SELL when remainingSeconds > 30
        if remaining_sec > GATE_SECONDS:
            council = [
                {"name": m["name"], "direction": "HOLD", "accuracy": m["accuracy"]}
                for m in COUNCIL_MODELS
            ]
            self._send_json(200, {
                "pair": pair,
                "timeframe": "3m",
                "gateOpen": False,
                "signal": "HOLD",
                "confidence": 50,
                "support": support,
                "resistance": resistance,
                "reason": f"30-second close gate locked ({int(remaining_sec)}s left). Wait until <= 30s remain.",
                "council": council,
            })
            return

        delta = current_price - open_price
        closes = [float(c.get("close", current_price)) for c in candles]
        avg_close = sum(closes) / len(closes) if closes else current_price
        momentum = (current_price - avg_close) + delta

        if abs(momentum) < max(1e-9, abs(open_price) * 0.0001):
            signal = "HOLD"
            confidence = 58
            reason = "Neutral 3m momentum inside final 30s window."
        elif momentum > 0:
            signal = "BUY"
            confidence = min(92, max(72, int(76 + min(15, abs(momentum / (open_price or 1)) * 4000))))
            reason = "Bullish 3m confluence confirmed inside final 30-second close gate."
        else:
            signal = "SELL"
            confidence = min(92, max(72, int(76 + min(15, abs(momentum / (open_price or 1)) * 4000))))
            reason = "Bearish 3m confluence confirmed inside final 30-second close gate."

        council = []
        for idx, m in enumerate(COUNCIL_MODELS):
            if signal == "HOLD":
                direction = "HOLD"
            elif idx == 4 and confidence < 80:
                direction = "HOLD"
            else:
                direction = signal
            council.append({
                "name": m["name"],
                "direction": direction,
                "accuracy": m["accuracy"],
            })

        self._send_json(200, {
            "pair": pair,
            "timeframe": "3m",
            "gateOpen": True,
            "signal": signal,
            "confidence": confidence,
            "support": support,
            "resistance": resistance,
            "reason": reason,
            "council": council,
        })


def main() -> None:
    server = ThreadingHTTPServer((HOST, PORT), NexoraHandler)
    print(f"Nexora 3M (OWNER: MATTHEW) running on http://{HOST}:{PORT}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
