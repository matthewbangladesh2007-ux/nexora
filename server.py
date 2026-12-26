import datetime
import json
import os
import re
import sqlite3
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
HOST = os.environ.get("HOST", "0.0.0.0")
PORT = int(os.environ.get("PORT", "8080"))

# Load optional .env file
if (BASE_DIR / ".env").is_file():
    for _line in (BASE_DIR / ".env").read_text(encoding="utf-8-sig").splitlines():
        if "=" in _line and not _line.lstrip().startswith("#"):
            _k, _v = _line.split("=", 1)
            os.environ.setdefault(_k.strip(), _v.strip().strip("\"'"))

STATIC_FILES = {
    "/": ("index.html", "text/html; charset=utf-8"),
    "/styles.css": ("styles.css", "text/css; charset=utf-8"),
    "/app.js": ("app.js", "application/javascript; charset=utf-8"),
}

# Forex & Metals definitions (symbol -> Twelve Data symbol)
FOREX_SYMBOLS = {
    "EURUSD": "EUR/USD", "GBPUSD": "GBP/USD", "USDJPY": "USD/JPY",
    "USDCHF": "USD/CHF", "USDCAD": "USD/CAD", "AUDUSD": "AUD/USD",
    "NZDUSD": "NZD/USD", "EURGBP": "EUR/GBP", "EURJPY": "EUR/JPY",
    "GBPJPY": "GBP/JPY", "XAUUSD": "XAU/USD", "XAGUSD": "XAG/USD",
}

PIP_SIZES = {
    "USDJPY": 0.01, "EURJPY": 0.01, "GBPJPY": 0.01,
    "XAUUSD": 0.1, "XAGUSD": 0.01,
}

SPREADS_PIPS = {
    "EURUSD": 1.2, "GBPUSD": 1.5, "USDJPY": 1.3,
    "USDCHF": 1.5, "USDCAD": 1.6, "AUDUSD": 1.4,
    "NZDUSD": 1.6, "EURGBP": 1.5, "EURJPY": 1.8,
    "GBPJPY": 2.2, "XAUUSD": 2.5, "XAGUSD": 3.0,
}

# Twelve Data Free Plan Rate Limiting (8/min, 800/day)
TD_CACHE = {}
TD_LOCK = threading.Lock()
TD_MIN_CALLS = []
TD_DAY_CALLS = {"date": "", "count": 0}

# Storage: Turso HTTP API (optional) with local SQLite fallback
DB_PATH = BASE_DIR / "nexora_fx.db"
DB_LOCK = threading.Lock()


def init_db():
    with DB_LOCK:
        conn = sqlite3.connect(DB_PATH)
        conn.execute("""
            CREATE TABLE IF NOT EXISTS signals (
                id TEXT PRIMARY KEY,
                date_key TEXT,
                time_text TEXT,
                pair TEXT,
                tf TEXT,
                round_num INTEGER,
                direction TEXT,
                entry REAL,
                sl REAL,
                tp1 REAL,
                tp2 REAL,
                status TEXT,
                pips REAL,
                usd_pnl REAL,
                reason TEXT,
                created_at INTEGER
            )
        """)
        conn.commit()
        conn.close()


init_db()


def db_save_signal(sig):
    with DB_LOCK:
        conn = sqlite3.connect(DB_PATH)
        conn.execute("""
            INSERT OR REPLACE INTO signals
            (id, date_key, time_text, pair, tf, round_num, direction, entry, sl, tp1, tp2, status, pips, usd_pnl, reason, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """, (
            sig["id"], sig["date_key"], sig["time_text"], sig["pair"], sig["tf"],
            sig["round_num"], sig["direction"], sig["entry"], sig["sl"], sig["tp1"],
            sig["tp2"], sig["status"], sig["pips"], sig["usd_pnl"], sig["reason"], sig["created_at"]
        ))
        conn.commit()
        conn.close()


def db_get_signals(pair=None):
    with DB_LOCK:
        conn = sqlite3.connect(DB_PATH)
        conn.row_factory = sqlite3.Row
        if pair:
            rows = conn.execute("SELECT * FROM signals WHERE pair=? ORDER BY created_at DESC LIMIT 100", (pair,)).fetchall()
        else:
            rows = conn.execute("SELECT * FROM signals ORDER BY created_at DESC LIMIT 200").fetchall()
        conn.close()
        return [dict(r) for r in rows]


def is_weekend_closed():
    d = datetime.datetime.now(datetime.timezone.utc)
    day, hour = d.weekday(), d.hour
    # Friday >= 22:00 UTC, Saturday all day, Sunday < 22:00 UTC
    return day == 5 or (day == 6 and hour < 22) or (day == 4 and hour >= 22)


def dhaka_now():
    return datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=6)))


def fetch_twelve_data(pair, interval="15min"):
    td_key = os.environ.get("TWELVE_DATA_API_KEY", "").strip()
    if not td_key:
        return [], "NO TWELVE_DATA_API_KEY", 0
    if pair not in FOREX_SYMBOLS:
        return [], "UNSUPPORTED PAIR", 0

    cache_key = (pair, interval)
    now = time.time()
    cache_ttl = 60 if interval in ("1min", "2min", "3min", "5min") else 120

    with TD_LOCK:
        hit = TD_CACHE.get(cache_key)
        if hit and now - hit[0] < cache_ttl:
            return hit[1], hit[2], int(now - hit[0])

        today = dhaka_now().strftime("%Y-%m-%d")
        if TD_DAY_CALLS["date"] != today:
            TD_DAY_CALLS["date"] = today
            TD_DAY_CALLS["count"] = 0

        TD_MIN_CALLS[:] = [t for t in TD_MIN_CALLS if now - t < 60]
        if len(TD_MIN_CALLS) >= 8 or TD_DAY_CALLS["count"] >= 790:
            if hit:
                return hit[1], "RATE LIMIT (CACHED)", int(now - hit[0])
            return [], "RATE LIMIT REACHED", 0

        TD_MIN_CALLS.append(now)
        TD_DAY_CALLS["count"] += 1

    sym = urllib.parse.quote(FOREX_SYMBOLS[pair])
    url = f"https://api.twelvedata.com/time_series?symbol={sym}&interval={interval}&outputsize=100&apikey={td_key}"
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "NexoraFX/1.0"})
        with urllib.request.urlopen(req, timeout=10) as r:
            data = json.loads(r.read())
        if data.get("status") == "error" or "values" not in data:
            return [], data.get("message", "NO LIVE DATA"), 0
        rows = []
        for v in reversed(data["values"]):
            rows.append({
                "time": v["datetime"],
                "open": float(v["open"]),
                "high": float(v["high"]),
                "low": float(v["low"]),
                "close": float(v["close"]),
            })
        with TD_LOCK:
            TD_CACHE[cache_key] = (now, rows, "")
        return rows, "", 0
    except Exception as e:
        return [], f"FEED ERROR: {type(e).__name__}", 0


def calc_ema(values, period):
    if len(values) < period:
        return values[-1] if values else 0.0
    k = 2.0 / (period + 1)
    ema = sum(values[:period]) / period
    for v in values[period:]:
        ema = (v - ema) * k + ema
    return ema


def calc_rsi(values, period=14):
    if len(values) < period + 1:
        return 50.0
    gains, losses = 0.0, 0.0
    for i in range(-period, 0):
        diff = values[i] - values[i - 1]
        if diff > 0:
            gains += diff
        else:
            losses -= diff
    if losses == 0:
        return 100.0
    rs = (gains / period) / (losses / period)
    return 100.0 - (100.0 / (1.0 + rs))


def calc_atr(candles, period=14):
    if len(candles) < period + 1:
        return 0.001
    trs = []
    for i in range(-period, 0):
        c, p = candles[i], candles[i - 1]
        trs.append(max(c["high"] - c["low"], abs(c["high"] - p["close"]), abs(c["low"] - p["close"])))
    return sum(trs) / len(trs)


def pip_value_usd_001(pair, price):
    # Approximate USD value per pip for 0.01 lot (1,000 units)
    if pair == "XAUUSD":
        return 0.10
    if pair.endswith("JPY"):
        return round((0.01 / price) * 1000, 3) if price > 0 else 0.07
    return 0.10


def analyze_setup(pair, tf, candles):
    if len(candles) < 52:
        return None
    closed = candles[:-1]  # Closed candles only; never repaint
    closes = [c["close"] for c in closed]
    ema20 = calc_ema(closes, 20)
    ema50 = calc_ema(closes, 50)
    rsi = calc_rsi(closes, 14)
    atr = calc_atr(closed, 14)
    last = closed[-1]
    pip = PIP_SIZES.get(pair, 0.0001)

    direction = None
    reason = ""
    if ema20 > ema50 and last["close"] > ema20 and 50 < rsi < 70:
        direction = "BUY"
        reason = f"EMA20 > EMA50 uptrend, RSI {rsi:.1f}"
    elif ema20 < ema50 and last["close"] < ema20 and 30 < rsi < 50:
        direction = "SELL"
        reason = f"EMA20 < EMA50 downtrend, RSI {rsi:.1f}"

    if not direction:
        return None

    entry = last["close"]
    sl_dist = max(atr * 1.5, pip * 8)
    if direction == "BUY":
        sl = entry - sl_dist
        tp1 = entry + sl_dist
        tp2 = entry + sl_dist * 2
    else:
        sl = entry + sl_dist
        tp1 = entry - sl_dist
        tp2 = entry - sl_dist * 2

    digits = 2 if pair in ("XAUUSD", "USDJPY", "EURJPY", "GBPJPY") else 5
    now_dt = dhaka_now()
    round_num = int(now_dt.timestamp() // 900) % 1000
    sig_id = f"{pair}_{tf}_{last['time']}"

    return {
        "id": sig_id,
        "date_key": now_dt.strftime("%Y-%m-%d"),
        "time_text": now_dt.strftime("%I:%M %p"),
        "pair": pair,
        "tf": tf,
        "round_num": round_num,
        "direction": direction,
        "entry": round(entry, digits),
        "sl": round(sl, digits),
        "tp1": round(tp1, digits),
        "tp2": round(tp2, digits),
        "status": "RUNNING",
        "pips": 0.0,
        "usd_pnl": 0.0,
        "reason": reason,
        "created_at": int(time.time()),
    }


# 10 AI Models configuration
AIS = [
    ("Claude", "ANTHR", "claude-3-5-haiku-latest"),
    ("Gemini", "GEMIN", "gemini-2.0-flash"),
    ("ChatGPT", "OPENA", "gpt-4o-mini"),
    ("DeepSeek", "DEEPS", "deepseek-chat"),
    ("Grok", "XAI", "grok-2-latest"),
    ("Groq", "GROQ", "llama-3.1-8b-instant"),
    ("OpenRouter", "OPENROUTER", "meta-llama/llama-3.1-8b-instruct:free"),
    ("Cohere", "COHERE", "command-r"),
    ("SambaNova", "SAMBANOVA", "Meta-Llama-3.1-8B-Instruct"),
    ("NVIDIA", "NVIDIA", "meta/llama-3.1-8b-instruct"),
]


def api_key(prefix):
    return next((v.strip() for k, v in os.environ.items() if k.startswith(prefix) and "MODEL" not in k and v.strip()), "")


class NexoraFXHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, format, *args):
        return

    def _send(self, status, content_type, data):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("Connection", "close")
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(data)

    def _send_json(self, status, payload):
        self._send(status, "application/json; charset=utf-8", json.dumps(payload).encode("utf-8"))

    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path in STATIC_FILES:
            fname, ctype = STATIC_FILES[parsed.path]
            p = BASE_DIR / fname
            if p.is_file():
                self._send(200, ctype, p.read_bytes())
                return

        if parsed.path == "/api/market":
            qs = urllib.parse.parse_qs(parsed.query)
            pair = qs.get("pair", ["EURUSD"])[0].upper()
            tf = qs.get("tf", ["15min"])[0]
            rows, err, age = fetch_twelve_data(pair, tf)
            setup = analyze_setup(pair, tf, rows) if rows and not err else None
            if setup:
                db_save_signal(setup)
            history = db_get_signals(pair)
            current_price = rows[-1]["close"] if rows else None
            self._send_json(200, {
                "pair": pair,
                "tf": tf,
                "weekend_closed": is_weekend_closed(),
                "error": err,
                "data_age_sec": age,
                "current_price": current_price,
                "pip_size": PIP_SIZES.get(pair, 0.0001),
                "pip_val_001": pip_value_usd_001(pair, current_price or 1.0),
                "spread_pips": SPREADS_PIPS.get(pair, 1.5),
                "candles": rows[-60:],
                "active_signal": setup,
                "history": history,
            })
            return

        if parsed.path == "/api/council/status":
            models = [{"name": n, "status": "KEY FOUND" if api_key(p) else "NO KEY"} for n, p, _ in AIS]
            self._send_json(200, {"models": models})
            return

        self._send_json(404, {"error": "Not found"})

    do_HEAD = do_GET


def main():
    server = ThreadingHTTPServer((HOST, PORT), NexoraFXHandler)
    print(f"Nexora FX running on http://{HOST}:{PORT}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()