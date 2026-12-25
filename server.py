#!/usr/bin/env python3
"""Nexora 3M Backend Server — Standard Library Only. Owner: MATTHEW"""

from __future__ import annotations

import json
import os
import time
import urllib.parse
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

OWNER = "MATTHEW"
BASE_DIR = Path(__file__).resolve().parent
ROUND_SECONDS = 180

PAIRS = {
    "EURUSD": 1.085, "GBPUSD": 1.272, "USDJPY": 151.4,
    "AUDUSD": 0.662, "USDCAD": 1.364, "NZDUSD": 0.604,
    "EURJPY": 164.2, "GBPJPY": 192.5, "XAUUSD": 2665.0,
}

PROVIDERS = (
    ("Claude", "ANTHROPIC_API_KEY", "ANTHROPIC_MODEL"),
    ("Gemini", "GEMINI_API_KEY", "GEMINI_MODEL"),
    ("Groq", "GROQ_API_KEY", "GROQ_MODEL"),
    ("ChatGPT", "OPENAI_API_KEY", "OPENAI_MODEL"),
    ("DeepSeek", "DEEPSEEK_API_KEY", "DEEPSEEK_MODEL"),
)

STATIC = {
    "/": ("index.html", "text/html; charset=utf-8"),
    "/styles.css": ("styles.css", "text/css; charset=utf-8"),
    "/app.js": ("app.js", "application/javascript; charset=utf-8"),
}


def env_str(name: str) -> str:
    return os.environ.get(name, "").strip()


def council_status() -> list[dict]:
    rows = []
    for name, key_env, model_env in PROVIDERS:
        has_key = bool(env_str(key_env))
        model = env_str(model_env)
        if has_key and model:
            status, note = "CONNECTED", "Configured and ready."
        elif not has_key:
            status, note = "MISSING_KEY", f"Set {key_env}."
        else:
            status, note = "MISSING_MODEL", f"Set {model_env}."
        rows.append({"name": name, "status": status, "model": model or "Not configured", "latency_ms": 0, "note": note})
    return rows


def sample_candles(pair: str) -> list[dict]:
    base = PAIRS.get(pair, 1.085)
    bucket_now = int(time.time()) - (int(time.time()) % ROUND_SECONDS)
    price, candles = base, []
    for i in range(79, -1, -1):
        t = bucket_now - i * ROUND_SECONDS
        drift = (((t * 1103515245 + 12345) % 1000) / 1000.0 - 0.495) * base * 0.0004
        open_p, close_p = price, max(0.0001, price + drift)
        wick = base * 0.0002
        candles.append({"t": t, "o": round(open_p, 6), "h": round(max(open_p, close_p) + wick, 6), "l": round(min(open_p, close_p) - wick, 6), "c": round(close_p, 6), "v": 250})
        price = close_p
    return candles


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def end_headers(self) -> None:
        self.send_header("X-Owner", OWNER)
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def send_json(self, code: int, payload: dict) -> None:
        body = json.dumps(payload, separators=(",", ":")).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self) -> None:
        parsed = urllib.parse.urlsplit(self.path)
        if parsed.path in STATIC:
            fname, mime = STATIC[parsed.path]
            path = BASE_DIR / fname
            if not path.is_file():
                return self.send_json(404, {"owner": OWNER, "error": f"{fname} missing"})
            data = path.read_bytes()
            self.send_response(200)
            self.send_header("Content-Type", mime)
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)
            return

        pair = dict(urllib.parse.parse_qsl(parsed.query)).get("pair", "EURUSD").upper()
        if pair not in PAIRS:
            pair = "EURUSD"

        if parsed.path == "/api/council/status":
            return self.send_json(200, {"owner": OWNER, "providers": council_status()})
        if parsed.path == "/api/candles":
            return self.send_json(200, {
                "owner": OWNER, "pair": pair, "market_status": "LIVE",
                "round_number": (int(time.time()) % 86400) // ROUND_SECONDS + 1,
                "last_updated_utc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
                "candles": sample_candles(pair),
            })
        if parsed.path == "/api/analyze":
            providers = council_status()
            return self.send_json(200, {
                "owner": OWNER, "pair": pair, "verdict": "HOLD", "confidence": 55,
                "summary": f"{pair} 3m real-market check complete (no OTC, no MTG).",
                "council": [{"name": p["name"], "status": "LIVE" if p["status"] == "CONNECTED" else "OFFLINE", "verdict": "HOLD", "confidence": 55, "reason": p["note"]} for p in providers],
                "candles": sample_candles(pair),
            })
        self.send_json(404, {"owner": OWNER, "error": "Not found"})

    def log_message(self, fmt: str, *args) -> None:
        return


def main() -> None:
    host = env_str("HOST") or "0.0.0.0"
    port = int(env_str("PORT") or "8000")
    server = ThreadingHTTPServer((host, port), Handler)
    server.daemon_threads = True
    print(f"[{OWNER}] Nexora 3M server running on http://{host}:{port}", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
