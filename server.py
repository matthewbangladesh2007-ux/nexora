import datetime
import json
import math
import os
import random
import urllib.parse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
HOST = os.environ.get("HOST", "0.0.0.0")
PORT = int(os.environ.get("PORT", "8080"))
CANDLE_SECONDS = 180

STATIC_FILES = {
    "/": ("index.html", "text/html; charset=utf-8"),
    "/styles.css": ("styles.css", "text/css; charset=utf-8"),
    "/app.js": ("app.js", "application/javascript; charset=utf-8"),
}

# Display-only base prices for the simulated (non-crypto) charts
PAIR_BASES = {
    "XAUUSD": 2648.30, "XAGUSD": 30.420, "WTIUSD": 70.85, "EURUSD": 1.0842,
    "GBPUSD": 1.2715, "USDJPY": 151.36, "USDCHF": 0.8814, "USDCAD": 1.3628,
    "AUDUSD": 0.6587, "NZDUSD": 0.5993, "EURGBP": 0.8527, "EURJPY": 164.10,
    "GBPJPY": 192.45, "AUDJPY": 99.70, "EURAUD": 1.6460, "EURCHF": 0.9556,
    "GBPCHF": 1.1207, "CADJPY": 111.06,
}


def generate_simulated_candles(pair: str, count: int = 80) -> list:
    base = PAIR_BASES.get(pair, 100.0)
    now_ms = int(datetime.datetime.now(datetime.timezone.utc).timestamp() * 1000)
    rng = random.Random(pair)
    price = base
    candles = []
    for i in range(count, -1, -1):
        delta = math.sin(i * 0.35) * base * 0.0008 + rng.uniform(-0.0012, 0.0012) * base
        close = max(0.000001, price + delta)
        candles.append({
            "time": now_ms - i * CANDLE_SECONDS * 1000,
            "open": round(price, 6),
            "high": round(max(price, close) + abs(delta) * 0.65, 6),
            "low": round(min(price, close) - abs(delta) * 0.65, 6),
            "close": round(close, 6),
        })
        price = close
    return candles


class NexoraHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, format: str, *args) -> None:
        return

    def _send(self, status: int, content_type: str, data: bytes) -> None:
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0")
        self.send_header("X-Owner", "MATTHEW")
        self.send_header("Connection", "close")
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(data)

    def _send_json(self, status: int, payload: dict) -> None:
        self._send(status, "application/json; charset=utf-8", json.dumps(payload).encode("utf-8"))

    def do_GET(self) -> None:
        parsed = urllib.parse.urlparse(self.path)

        if parsed.path in STATIC_FILES:
            filename, content_type = STATIC_FILES[parsed.path]
            path = BASE_DIR / filename
            if path.is_file():
                self._send(200, content_type, path.read_bytes())
                return

        if parsed.path == "/api/candles":
            qs = urllib.parse.parse_qs(parsed.query)
            pair = qs.get("pair", ["XAUUSD"])[0].upper()
            self._send_json(200, {"pair": pair, "source": "Simulated", "candles": generate_simulated_candles(pair)})
            return

        self._send_json(404, {"error": "Not found"})

    do_HEAD = do_GET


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
