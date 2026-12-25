#!/usr/bin/env python3
"""NEXORA: auto-scanning forex signal server with a five-AI council."""
import json, logging, os, random, re, sqlite3, tempfile, threading, time
import urllib.error, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor, wait
from contextlib import closing
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent


def load_env():
    path = ROOT / ".env"
    if path.exists():
        for line in path.read_text(encoding="utf-8-sig").splitlines():
            key, sep, value = line.strip().partition("=")
            if sep and not key.startswith("#"):
                os.environ.setdefault(key.strip(), value.strip().strip("\"'"))


load_env()


def env(name, default=""):
    return os.environ.get(name, "").strip() or default


def number(name, default):
    try:
        value = int(float(env(name, str(default))))
        if value > 0:
            return value
    except (ValueError, OverflowError):
        pass
    logging.warning("Invalid %s, using %s", name, default)
    return default


AI_TIMEOUT = number("AI_TIMEOUT", 30)
INTERVAL = max(15, number("AUTO_SCAN_INTERVAL_SEC", 60))
STALE_SEC = number("STALE_DATA_SEC", 180)
ALLOW_SIM = env("ALLOW_SIMULATED_SIGNALS", "false").lower() == "true"
DB_PATH = ROOT / env("DB_PATH", "nexora.db")
MIN_QUORUM = 3
PAIRS = ["EUR/USD", "GBP/USD", "USD/JPY", "AUD/USD", "USD/CHF", "USD/CAD", "NZD/USD", "EUR/JPY"]
PROVIDERS = {  # name: (key variable, model variable, default model)
    "Gemini": ("GEMINI_API_KEY", "GEMINI_MODEL", "gemini-flash-latest"),
    "ChatGPT": ("OPENAI_API_KEY", "OPENAI_MODEL", "gpt-4o-mini"),
    "Claude": ("ANTHROPIC_API_KEY", "ANTHROPIC_MODEL", "claude-haiku-4-5"),
    "DeepSeek": ("DEEPSEEK_API_KEY", "DEEPSEEK_MODEL", "deepseek-v4-flash"),
    "Groq": ("GROQ_API_KEY", "GROQ_MODEL", "openai/gpt-oss-120b"),
}
OPENAI_STYLE = {
    "ChatGPT": "https://api.openai.com/v1/chat/completions",
    "DeepSeek": "https://api.deepseek.com/chat/completions",
    "Groq": "https://api.groq.com/openai/v1/chat/completions",
}
scan_lock = threading.Lock()
last_scan = None


def http_json(url, body=None, headers=None, timeout=15):
    data = None if body is None else json.dumps(body).encode()
    head = {"Content-Type": "application/json", "User-Agent": "NEXORA/2.0", **(headers or {})}
    with urllib.request.urlopen(urllib.request.Request(url, data, head), timeout=timeout) as res:
        return json.load(res)


# ---------- market data ----------
def simulated(pair):
    price = 155.0 if pair.endswith("JPY") else 1.10
    now, candles = time.time(), []
    for i in range(60):
        close = price * (1 + random.gauss(0, 0.00012))
        wick = price * 0.00008
        candles.append({"t": now - (59 - i) * 60, "o": price, "c": close,
                        "h": max(price, close) + wick, "l": min(price, close) - wick})
        price = close
    return candles


def parse_candles(rows):
    candles = []
    for r in reversed(rows):
        when = datetime.strptime(r["datetime"], "%Y-%m-%d %H:%M:%S").replace(tzinfo=timezone.utc)
        candles.append({"t": when.timestamp(), "o": float(r["open"]), "h": float(r["high"]),
                        "l": float(r["low"]), "c": float(r["close"])})
    if len(candles) < 35:
        raise ValueError("not enough candles")
    return candles


def fetch_market():
    raw, key = {}, env("TWELVE_DATA_API_KEY")
    if key:
        query = urllib.parse.urlencode({"symbol": ",".join(PAIRS), "interval": "1min",
                                        "outputsize": 60, "timezone": "UTC", "apikey": key})
        try:
            raw = http_json("https://api.twelvedata.com/time_series?" + query)
        except Exception as exc:
            logging.warning("Twelve Data unavailable: %s", type(exc).__name__)
    market = {}
    for pair in PAIRS:
        try:
            market[pair] = ("LIVE", parse_candles(raw[pair]["values"]))
        except (KeyError, TypeError, ValueError):
            market[pair] = ("SIMULATED", simulated(pair))
    return market


def analyse(pair, source, candles):
    tr = [max(c["h"] - c["l"], abs(c["h"] - p["c"]), abs(c["l"] - p["c"]))
          for p, c in zip(candles, candles[1:])]
    atr = sum(tr[-15:-1]) / 14  # excludes the candle being tested for a spike
    ratio = (sum(tr[-5:]) / 5) / ((sum(tr[-30:]) / 30) or 1e-12)
    horizon = 2 if ratio >= 1.5 else 5 if ratio >= 1.15 else 10 if ratio >= 0.85 else 20
    guard = None
    if time.time() - candles[-1]["t"] > STALE_SEC:
        guard = "Stale data (market may be closed)"
    elif atr <= 0:
        guard = "No price movement"
    elif max(tr[-2:]) > 2.5 * atr:
        guard = "Volatility spike above 2.5x ATR"
    elif source == "SIMULATED" and not ALLOW_SIM:
        guard = "Live data unavailable (simulated prices)"
    score = abs(candles[-1]["c"] - candles[-11]["c"]) / atr if atr > 0 else 0
    return {"pair": pair, "source": source, "candles": candles, "atr": atr,
            "horizon": horizon, "guard": guard, "score": score}


# ---------- AI council ----------
def ask(name, key, model, prompt):
    if name == "Gemini":
        url = ("https://generativelanguage.googleapis.com/v1beta/models/"
               + urllib.parse.quote(model) + ":generateContent")
        res = http_json(url, {"contents": [{"parts": [{"text": prompt}]}]},
                        {"x-goog-api-key": key}, AI_TIMEOUT)
        return "".join(p.get("text", "") for p in res["candidates"][0]["content"]["parts"]
                       if not p.get("thought"))
    messages = [{"role": "user", "content": prompt}]
    if name == "Claude":
        res = http_json("https://api.anthropic.com/v1/messages",
                        {"model": model, "max_tokens": 1000, "messages": messages},
                        {"x-api-key": key, "anthropic-version": "2023-06-01"}, AI_TIMEOUT)
        return "".join(b.get("text", "") for b in res["content"])
    res = http_json(OPENAI_STYLE[name], {"model": model, "messages": messages},
                    {"Authorization": "Bearer " + key}, AI_TIMEOUT)
    return res["choices"][0]["message"]["content"]


def vote(name, key, model, prompt):
    try:
        text = ask(name, key, model, prompt)
        data = json.loads(re.search(r"\{.*\}", text, re.S).group(0))
        direction = str(data["direction"]).upper().strip()
        if direction not in ("CALL", "PUT", "SKIP"):
            raise ValueError("bad direction")
        return {"ai": name, "status": "ok", "direction": direction,
                "reason": str(data.get("reason", ""))[:200]}
    except urllib.error.HTTPError as exc:
        error = f"HTTP {exc.code}"
    except Exception as exc:
        error = "Timeout" if "timed out" in str(exc).lower() else type(exc).__name__
    return {"ai": name, "status": "error", "reason": error}


def council(prompt):
    pool = ThreadPoolExecutor(max_workers=len(PROVIDERS))
    jobs, votes = {}, {}
    for name, (key_var, model_var, default) in PROVIDERS.items():
        key = env(key_var)
        if key:
            jobs[pool.submit(vote, name, key, env(model_var, default), prompt)] = name
        else:
            votes[name] = {"ai": name, "status": "unconfigured", "reason": "No API key"}
    done, late = wait(jobs, timeout=AI_TIMEOUT)
    for job in done:
        votes[jobs[job]] = job.result()
    for job in late:
        votes[jobs[job]] = {"ai": jobs[job], "status": "error", "reason": "Timeout"}
    pool.shutdown(wait=False, cancel_futures=True)
    return [votes[name] for name in PROVIDERS]


def consensus(votes):
    valid = [v["direction"] for v in votes if v["status"] == "ok"]
    if len(valid) < MIN_QUORUM:
        return "SKIP", len(valid), None, f"Quorum not met: {len(valid)}/5 valid votes"
    for side in ("CALL", "PUT", "SKIP"):
        count = valid.count(side)
        if count * 2 > len(valid):
            return side, len(valid), f"{count}/{len(valid)}", f"Council majority: {side}"
    return "SKIP", len(valid), None, "No majority"


# ---------- storage ----------
def db(sql, args=()):
    with closing(sqlite3.connect(DB_PATH, timeout=10)) as conn:
        conn.row_factory = sqlite3.Row
        with conn:
            cur = conn.execute(sql, args)
            rows = [dict(r) for r in cur.fetchall()]
        return rows, cur.lastrowid, cur.rowcount


def prepare_db():
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    if db("PRAGMA quick_check")[0][0]["quick_check"] != "ok":
        raise sqlite3.DatabaseError("database disk image is malformed")
    db("""CREATE TABLE IF NOT EXISTS signals(
        id INTEGER PRIMARY KEY, ts TEXT, pair TEXT, direction TEXT, horizon_min INTEGER,
        price REAL, atr REAL, source TEXT, valid_votes INTEGER, consensus TEXT,
        reason TEXT, votes TEXT, outcome TEXT, outcome_ts TEXT)""")
    db("SELECT id,ts,pair,direction,horizon_min,price,atr,source,valid_votes,consensus,"
       "reason,votes,outcome,outcome_ts FROM signals LIMIT 0")


def init_db():
    """Backs up a damaged database; uses the temp folder if the path is unusable."""
    global DB_PATH
    for path in (DB_PATH, Path(tempfile.gettempdir()) / "nexora.db"):
        DB_PATH = path
        try:
            try:
                prepare_db()
            except sqlite3.Error as exc:
                damaged = ("not a database", "malformed", "no such column")
                if not any(text in str(exc) for text in damaged):
                    raise
                suffix = f".corrupt-{int(time.time())}"
                for extra in ("", "-journal", "-wal", "-shm"):
                    old = Path(str(path) + extra)
                    if old.exists():
                        old.replace(Path(str(old) + suffix))
                logging.warning("Damaged database backed up with suffix %s", suffix)
                prepare_db()
            logging.info("Database: %s", path)
            return
        except (sqlite3.Error, OSError) as exc:
            logging.warning("Cannot use database %s: %s", path, exc)
    raise SystemExit("No writable database location")


def now_iso():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


# ---------- scanning ----------
def scan():
    """Returns None when another scan is already running."""
    global last_scan
    if not scan_lock.acquire(blocking=False):
        return None
    try:
        results = [analyse(p, s, c) for p, (s, c) in fetch_market().items()]
        clear = [r for r in results if not r["guard"]]
        best = max(clear or results, key=lambda r: (r["source"] == "LIVE", r["score"]))
        votes, valid, agreed = [], 0, None
        direction, reason = "SKIP", best["guard"]
        if clear:
            closes = [round(c["c"], 5) for c in best["candles"][-30:]]
            prompt = (
                f"Forex pair {best['pair']}, 1-minute closes, oldest first: {closes}. "
                f"ATR(14)={best['atr']:.6f}. Data: {best['source']}. Predict the direction over the "
                f"next {best['horizon']} minutes. SKIP if there is no clear edge. Reply only with JSON: "
                '{"direction":"CALL|PUT|SKIP","reason":"under 20 words"}')
            votes = council(prompt)
            direction, valid, agreed, reason = consensus(votes)
        row = {"ts": now_iso(), "pair": best["pair"], "direction": direction,
               "horizon_min": best["horizon"], "price": round(best["candles"][-1]["c"], 5),
               "atr": best["atr"], "source": best["source"], "valid_votes": valid,
               "consensus": agreed, "reason": reason, "votes": json.dumps(votes)}
        _, row_id, _ = db(f"INSERT INTO signals({','.join(row)}) VALUES({','.join('?' * len(row))})",
                          tuple(row.values()))
        last_scan = {**row, "id": row_id, "votes": votes,
                     "guards": {r["pair"]: r["guard"] for r in results if r["guard"]}}
        return last_scan
    finally:
        scan_lock.release()


def auto_loop():
    while True:
        started = time.time()
        try:
            scan()
        except Exception:
            logging.exception("Scan failed")
        time.sleep(max(1, INTERVAL - (time.time() - started)))


def status():
    history, _, _ = db("SELECT id,ts,pair,direction,horizon_min,price,source,consensus,reason,outcome "
                       "FROM signals ORDER BY id DESC LIMIT 20")
    stats, _, _ = db("SELECT outcome, COUNT(*) n FROM signals WHERE outcome IS NOT NULL GROUP BY outcome")
    return {"providers": [{"name": n, "configured": bool(env(k)), "model": env(m, d)}
                          for n, (k, m, d) in PROVIDERS.items()],
            "min_quorum": MIN_QUORUM, "interval_sec": INTERVAL, "scanning": scan_lock.locked(),
            "data_key": bool(env("TWELVE_DATA_API_KEY")), "last": last_scan,
            "history": history, "stats": {s["outcome"]: s["n"] for s in stats}}


# ---------- HTTP ----------
class Handler(BaseHTTPRequestHandler):
    timeout = 30

    def send(self, code, body, ctype="application/json"):
        data = body if isinstance(body, bytes) else json.dumps(body).encode()
        try:
            self.send_response(code)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(data)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            if self.command != "HEAD":
                self.wfile.write(data)
        except ConnectionError:
            pass  # the client went away

    def send_error(self, code, message=None, explain=None):
        self.send(code, {"error": message or "Request failed"})

    def do_GET(self):
        path = self.path.split("?", 1)[0]
        try:
            if path in ("/", "/index.html"):
                self.send(200, (ROOT / "index.html").read_bytes(), "text/html; charset=utf-8")
            elif path == "/api/status":
                self.send(200, status())
            else:
                self.send(404, {"error": "Not found"})
        except Exception:
            logging.exception("Request failed")
            self.send(500, {"error": "Server error"})

    do_HEAD = do_GET

    def do_POST(self):
        # Requiring JSON blocks cross-site form submissions.
        if not self.headers.get("Content-Type", "").startswith("application/json"):
            return self.send(415, {"error": "Content-Type must be application/json"})
        try:
            size = int(self.headers.get("Content-Length", 0))
            if not 0 <= size <= 4096:
                return self.send(413, {"error": "Body too large"})
            body = json.loads(self.rfile.read(size) or b"{}")
            if self.path == "/api/auto-scan":
                result = scan()
                return self.send(200, result) if result else self.send(409, {"error": "Scan already running"})
            if self.path == "/api/outcome":
                outcome = str(body.get("outcome", "")).upper()
                if outcome not in ("WIN", "LOSS", "SKIP") or not isinstance(body.get("id"), int):
                    return self.send(400, {"error": "Need integer id and outcome WIN, LOSS or SKIP"})
                _, _, count = db("UPDATE signals SET outcome=?, outcome_ts=? WHERE id=?",
                                 (outcome, now_iso(), body["id"]))
                return self.send(200, {"updated": count}) if count else self.send(404, {"error": "Signal not found"})
            self.send(404, {"error": "Not found"})
        except (ValueError, AttributeError):
            self.send(400, {"error": "Invalid request"})
        except Exception:
            logging.exception("Request failed")
            self.send(500, {"error": "Server error"})

    def log_message(self, *args):
        pass


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    init_db()
    threading.Thread(target=auto_loop, daemon=True).start()
    address = (env("HOST", "0.0.0.0"), number("PORT", 8000))
    logging.info("NEXORA on http://%s:%s", *address)
    ThreadingHTTPServer(address, Handler).serve_forever()
