import datetime
import json
import math
import os
import random
import re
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
CANDLE_SECONDS = 180

# .env file (optional): KEY=value per line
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


OTC_CACHE = {}


def otc_candles(pair):
    """Real 1-minute candles from your OTC provider. Never simulated."""
    url = os.environ.get("OTC_API_URL", "").strip() or "https://otcfeed.com/v1/candles?symbol={symbol}&tf=1m&limit=400"
    # Cache protects the daily request quota (OTCFeed free key: 50 a day)
    hit = OTC_CACHE.get(pair)
    if hit and time.time() - hit[0] < float(os.environ.get("OTC_CACHE_SECONDS") or 300):
        return hit[1], hit[2]
    symbol = pair[:-3] + os.environ.get("OTC_SYMBOL_SUFFIX", "_otc") if pair.endswith("OTC") else "fx." + pair
    # Private key: do not upload this file to a public place
    key = os.environ.get("OTC_API_KEY", "").strip() or "otcf_uikADvK7DAqmoD1FdDTWFLYGgzP1vrM93Q9y3tvE"
    url = url.replace("{symbol}", urllib.parse.quote(symbol)).replace("{key}", urllib.parse.quote(key))
    headers = {"User-Agent": "Nexora3M/2.0"}
    header = os.environ.get("OTC_KEY_HEADER", "Authorization").strip()
    if key and header:
        headers[header] = ("Bearer " if header == "Authorization" else "") + key
    try:
        with urllib.request.urlopen(urllib.request.Request(url, headers=headers), timeout=8) as r:
            data = json.loads(r.read())
        for name in ("data", "candles", "result"):
            if isinstance(data, dict) and name in data:
                data = data[name]
        if isinstance(data, dict):
            data = data["candles"]
        rows = []
        for c in data:
            if isinstance(c, list):
                t, o, h, l, cl = c[:5]
            else:
                t, o, h, l, cl = (next(c[k] for k in names if k in c) for names in
                                  (("time", "t", "timestamp"), ("open", "o"), ("high", "h"), ("low", "l"), ("close", "c")))
            t = float(t)
            rows.append({"time": int(t if t > 1e11 else t * 1000), "open": float(o), "high": float(h), "low": float(l), "close": float(cl)})
        rows.sort(key=lambda x: x["time"])
        error = ""
    except urllib.error.HTTPError as e:
        rows, error = [], f"OTC API error {e.code}"
    except Exception as e:
        rows, error = [], f"OTC API error: {type(e).__name__}"
    OTC_CACHE[pair] = (time.time(), rows, error)
    return rows, error


# (label, env-name prefix, default model)
AIS = [("Claude", "ANTHR", "claude-haiku-5-5"), ("Gemini", "GEMIN", "gemini-3.5-flash-lite"),
       ("Groq", "GROQ", "openai/gpt-oss-20b"), ("ChatGPT", "OPENA", "gpt-6-luna"),
       ("DeepSeek", "DEEPS", "deepseek-flash")]
LAST, CACHE, CALLS, LOCK = {}, {}, [], threading.Lock()


def api_key(prefix):
    return next((v.strip() for k, v in os.environ.items() if k.startswith(prefix) and "MODEL" not in k and v.strip()), "")


def post(url, headers, body):
    req = urllib.request.Request(url, json.dumps(body).encode(), {"Content-Type": "application/json", "User-Agent": "Nexora3M/2.0", **headers})
    with urllib.request.urlopen(req, timeout=9) as r:
        return json.loads(r.read())


def ask_model(name, key, model, prompt):
    msg = [{"role": "user", "content": prompt}]
    if name == "Claude":
        d = post("https://api.anthropic.com/v1/messages", {"x-api-key": key, "anthropic-version": "2023-06-01"},
                 {"model": model, "max_tokens": 1000, "messages": msg})
        return "".join(b.get("text", "") for b in d["content"])
    if name == "Gemini":
        d = post(f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent", {"x-goog-api-key": key},
                 {"contents": [{"parts": [{"text": prompt}]}]})
        return "".join(p.get("text", "") for p in d["candidates"][0]["content"]["parts"])
    url, extra = {
        "Groq": ("https://api.groq.com/openai/v1/chat/completions", {"reasoning_effort": "low"}),
        "ChatGPT": ("https://api.openai.com/v1/chat/completions", {"reasoning_effort": "none"}),
        "DeepSeek": ("https://api.deepseek.com/chat/completions", {"thinking": {"type": "disabled"}}),
    }[name]
    d = post(url, {"Authorization": f"Bearer {key}"}, {"model": model, "messages": msg, **extra})
    return d["choices"][0]["message"]["content"]


def run_one(ai, prompt):
    name, prefix, default = ai
    out = {"name": name, "direction": "OFF", "accuracy": "--", "latencyMs": 0, "status": "NO KEY"}
    key = api_key(prefix)
    if key:
        start = time.time()
        try:
            model = os.environ.get(name.upper() + "_MODEL", default)
            try:
                text = ask_model(name, key, model, prompt)
            except urllib.error.HTTPError as e:
                if e.code not in (500, 502, 503, 529):
                    raise
                time.sleep(1)
                text = ask_model(name, key, model, prompt)
            data = json.loads(re.search(r"\{.*?\}", text, re.S).group(0))
            direction = str(data["signal"]).upper()
            if direction not in ("BUY", "SELL", "HOLD"):
                raise ValueError("bad signal")
            out.update(reason=str(data.get("reason", ""))[:160], direction=direction, accuracy=max(0, min(100, int(data["confidence"]))), status="ONLINE")
        except urllib.error.HTTPError as e:
            try:
                detail = str(json.loads(e.read())["error"]["message"])[:120]
            except Exception:
                detail = ""
            out.update(direction="ERR", status=f"ERROR {e.code} {detail}".strip())
        except Exception as e:
            out.update(direction="ERR", status=f"ERROR {type(e).__name__}")
        out["latencyMs"] = int((time.time() - start) * 1000)
    LAST[name] = out
    return out


def council(pair, tf, candles, scan=False):
    cache_key = (pair, tf, candles[-1]["time"], scan)
    with LOCK:
        if cache_key in CACHE:
            return CACHE[cache_key]
        now = time.time()
        CALLS[:] = [t for t in CALLS if now - t < 3600]
        if len(CALLS) >= 120:
            return {"signal": "HOLD", "confidence": 0, "council": [], "reason": "HOURLY AI LIMIT REACHED"}
        CALLS.append(now)
        rows = [[c["open"], c["high"], c["low"], c["close"]] for c in candles[-30:]]
        prompt = (f"{pair}, {tf}-minute candles as [open,high,low,close], oldest first, last one still forming: {rows}. "
                  "Judge the direction of the NEXT candle. Use HOLD if unclear. Reply with JSON only: "
                  '{"signal":"BUY|SELL|HOLD","confidence":0-100,"reason":"max 15 words"}')
        with ThreadPoolExecutor(5) as pool:
            models = list(pool.map(lambda ai: run_one(ai, prompt), AIS))
            for m in models:
                m["first"] = m["direction"]
            votes = [m for m in models if m["status"] == "ONLINE"]
            if len(votes) >= 2:
                talk = " | ".join(f"{m['name']}: {m['direction']} {m['accuracy']}% ({m.get('reason', '')})" for m in votes)
                again = (f"{prompt}\nOther analysts answered independently: {talk}\n"
                         "Weigh their arguments, then give your own final answer in the same JSON. Change only if persuaded.")

                def second(pair_):
                    ai, old = pair_
                    if old["status"] != "ONLINE":
                        return old
                    new = run_one(ai, again)
                    if new["status"] != "ONLINE":
                        LAST[old["name"]] = old
                        return old
                    new["first"] = old["first"]
                    return new

                models = list(pool.map(second, zip(AIS, models)))
        signal, confidence = "HOLD", 0
        for side in ("BUY", "SELL"):
            agree = [m["accuracy"] for m in models if m["direction"] == side]
            if len(agree) >= 3:
                signal, confidence = side, round(sum(agree) / len(agree))
        result = {"signal": signal, "confidence": confidence, "council": models}
        if signal == "HOLD":
            result["reason"] = "NO 3-OF-5 AI AGREEMENT"
        if any(m["status"] == "ONLINE" for m in models):
            CACHE[cache_key] = result
        return result


TESTED = [0.0]


def test_all():
    with LOCK:
        if time.time() - TESTED[0] < 60:
            return
        TESTED[0] = time.time()
        with ThreadPoolExecutor(5) as pool:
            list(pool.map(lambda ai: run_one(ai, 'Connection test. Reply with JSON only: {"signal":"HOLD","confidence":0}'), AIS))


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

        if parsed.path == "/api/council/status":
            if "test=1" in parsed.query:
                test_all()
            models = [LAST.get(n) or {"name": n, "latencyMs": 0, "status": "KEY FOUND" if api_key(p) else "NO KEY"} for n, p, _ in AIS]
            self._send_json(200, {"models": models})
            return

        if parsed.path == "/api/candles":
            qs = urllib.parse.parse_qs(parsed.query)
            pair = qs.get("pair", ["XAUUSD"])[0].upper()
            if qs.get("cat", [""])[0] in ("OTC", "FOREX"):
                rows, error = otc_candles(pair) if re.fullmatch(r"[A-Z]{6}(OTC)?", pair) else ([], "Bad pair")
                self._send_json(200, {"pair": pair, "source": "OTC API", "candles": rows, "error": error})
                return
            self._send_json(200, {"pair": pair, "source": "Simulated", "candles": generate_simulated_candles(pair)})
            return

        self._send_json(404, {"error": "Not found"})

    do_HEAD = do_GET

    def do_POST(self) -> None:
        try:
            if self.path != "/api/analyze":
                raise ValueError
            length = int(self.headers.get("Content-Length", "0"))
            if not 0 < length < 50000:
                raise ValueError
            body = json.loads(self.rfile.read(length))
            pair, tf = str(body["pair"]), int(body["tf"])
            if not re.fullmatch(r"[A-Z]{5,12}", pair) or tf not in (1, 2, 3, 5, 10):
                raise ValueError
            candles = [{k: float(c[k]) for k in ("time", "open", "high", "low", "close")} for c in body["candles"][-30:]]
            self._send_json(200, council(pair, tf, candles, bool(body.get("scan"))))
        except (ValueError, KeyError, IndexError, TypeError):
            self._send_json(400, {"error": "Bad request"})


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
