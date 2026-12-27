"""Nexora server: serves static files, Twelve Data live feed, 10 AI status checks, and /chat.
Configure in Render Environment Variables:
  TWELVEDATA_API_KEY (required for live market data)
  CREDITS_PER_MINUTE (optional, default 8 for free tier, 55+ for paid)
  AI Keys (optional): GEMINI_API_KEY, GROQ_API_KEY, OPENROUTER_API_KEY,
                      QWEN_API_KEY, CLOUDFLARE_API_TOKEN, MISTRAL_API_KEY,
                      NVIDIA_API_KEY, COHERE_API_KEY, GLM_API_KEY, GEMMA_API_KEY
"""
import collections
import json
import os
import threading
import time
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

ROOT = os.path.dirname(os.path.abspath(__file__))
API_KEY = os.getenv("TWELVEDATA_API_KEY", "").strip()
PER_MINUTE = int(os.getenv("CREDITS_PER_MINUTE", "8"))

PAIRS = "XAUUSD EURUSD GBPUSD USDJPY USDCHF AUDUSD USDCAD NZDUSD EURJPY GBPJPY EURGBP XAGUSD".split()

AI_SPECS = [
    ("Gemini", "Google AI Studio", ("GEMINI_API_KEY",)),
    ("GPT-OSS", "Groq (OpenAI open model)", ("GROQ_API_KEY",)),
    ("DeepSeek", "OpenRouter free model", ("OPENROUTER_API_KEY",)),
    ("Qwen", "Groq", ("QWEN_API_KEY", "GROQ_API_KEY")),
    ("Llama", "Cloudflare Workers AI", ("CLOUDFLARE_API_TOKEN",)),
    ("Mistral", "OpenRouter or NVIDIA NIM", ("MISTRAL_API_KEY", "OPENROUTER_API_KEY", "NVIDIA_API_KEY")),
    ("Nemotron", "NVIDIA NIM", ("NVIDIA_API_KEY",)),
    ("Command", "Cohere trial key", ("COHERE_API_KEY",)),
    ("GLM", "Cloudflare or OpenRouter", ("GLM_API_KEY", "OPENROUTER_API_KEY", "CLOUDFLARE_API_TOKEN")),
    ("Gemma", "Google AI Studio", ("GEMMA_API_KEY", "GEMINI_API_KEY")),
]

TF = {
    "M1": ("1min", 1, 1),
    "M2": ("1min", 1, 2),
    "M3": ("1min", 1, 3),
    "M5": ("5min", 5, 5),
    "M15": ("15min", 15, 15),
    "H1": ("1h", 60, 60),
    "H4": ("4h", 240, 240),
    "D1": ("1day", 1440, 1440),
}

lock = threading.Lock()
m1 = {p: {} for p in PAIRS}
signals = {p: {} for p in PAIRS}
higher = {}
calls = collections.deque()
feed_ok = False
last_data_time = 0


def env_key(*names):
    for n in names:
        v = os.getenv(n, "").strip()
        if v:
            return v
    return ""


def model_status():
    return [
        {"name": name, "via": via, "online": bool(env_key(*envs))}
        for name, via, envs in AI_SPECS
    ]


def is_forex_weekend():
    """Forex market is closed Friday 22:00 UTC to Sunday 21:00 UTC."""
    d = datetime.now(timezone.utc)
    w, h = d.weekday(), d.hour
    return w == 5 or (w == 6 and h < 21) or (w == 4 and h >= 22)


def fetch(pair, interval, size):
    while True:
        with lock:
            now = time.time()
            while calls and now - calls[0] > 60:
                calls.popleft()
            if len(calls) < PER_MINUTE:
                calls.append(now)
                break
        time.sleep(1)
    query = urllib.parse.urlencode({
        "symbol": pair[:3] + "/" + pair[3:],
        "interval": interval,
        "outputsize": size,
        "timezone": "UTC",
        "order": "ASC",
        "apikey": API_KEY,
    })
    with urllib.request.urlopen("https://api.twelvedata.com/time_series?" + query, timeout=20) as r:
        data = json.load(r)
    if data.get("status") != "ok":
        raise RuntimeError(data.get("message", "data provider error"))
    out = []
    for v in data["values"]:
        stamp = datetime.fromisoformat(v["datetime"]).replace(tzinfo=timezone.utc)
        out.append({"time": int(stamp.timestamp()), **{k: float(v[k]) for k in ("open", "high", "low", "close")}})
    return out


def outcome(sig, target, candles):
    buy = sig["side"] == "BUY"
    for c in candles:
        if c["time"] < sig["time"]:
            continue
        if (c["low"] <= sig["sl"]) if buy else (c["high"] >= sig["sl"]):
            return {"result": "SL", "exitTime": c["time"]}
        if (c["high"] >= target) if buy else (c["low"] <= target):
            return {"result": "TP1", "exitTime": c["time"]}
    return {"result": "Running"}


def update_signals(pair):
    now = time.time()
    closed = [c for t, c in sorted(m1[pair].items()) if t + 60 <= now]
    if not closed:
        return
    store = signals[pair]
    last = max(store, default=0)
    fast = slow = closed[0]["close"]
    up = None
    for i, c in enumerate(closed):
        price = c["close"]
        fast += (price - fast) * 0.2
        slow += (price - slow) * 0.08
        state = fast > slow
        when = c["time"] + 60
        if i >= 100 and up is not None and state != up and when - last > 75 * 60:
            d, risk, last = (1 if state else -1), price * 0.0008, when
            store[when] = {
                "time": when,
                "side": "BUY" if state else "SELL",
                "entry": price,
                "sl": price - d * risk,
                "alt": {},
            }
        up = state
    for when, sig in list(store.items()):
        if when < now - 48 * 3600:
            del store[when]
            continue
        d = 1 if sig["side"] == "BUY" else -1
        for rr in ("1.5", "2", "3"):
            if sig["alt"].get(rr, {}).get("result") in ("SL", "TP1"):
                continue
            target = sig["entry"] + d * abs(sig["entry"] - sig["sl"]) * float(rr)
            sig["alt"][rr] = {"tp": [target], "lv": [target], **outcome(sig, target, closed)}
        sig.update(sig["alt"]["3"])


def refresh_forever():
    global feed_ok, last_data_time
    while True:
        started, worked = time.time(), False
        for pair in PAIRS:
            try:
                rows = fetch(pair, "1min", 30 if len(m1[pair]) > 1000 else 500)
                with lock:
                    m1[pair].update({c["time"]: c for c in rows})
                    for old in sorted(m1[pair])[:-5000]:
                        del m1[pair][old]
                    update_signals(pair)
                    if rows:
                        last_data_time = max(last_data_time, rows[-1]["time"])
                worked = feed_ok = True
            except Exception as error:
                print("data error", pair, str(error).replace(API_KEY, "***"), flush=True)
        feed_ok = worked
        time.sleep(max(1, 60 - (time.time() - started)))


def group(rows, minutes):
    out = []
    for c in rows:
        start = c["time"] - c["time"] % (minutes * 60)
        if out and out[-1]["time"] == start:
            b = out[-1]
            b["high"], b["low"], b["close"] = max(b["high"], c["high"]), min(b["low"], c["low"]), c["close"]
        else:
            out.append({**c, "time": start})
    return out


def live_tail(rows, recent, minutes):
    if not rows:
        return rows
    span, base = minutes * 60, rows[-1]["time"]
    out = rows[:-1] + [dict(rows[-1])]
    for c in recent:
        if c["time"] < base:
            continue
        start = base + (c["time"] - base) // span * span
        bar = out[-1]
        if bar["time"] == start:
            bar["high"], bar["low"], bar["close"] = max(bar["high"], c["high"]), min(bar["low"], c["low"]), c["close"]
        else:
            out.append({**c, "time": start})
    return out


def quotes():
    out = {}
    with lock:
        for pair in PAIRS:
            times = sorted(m1[pair])
            if not times:
                continue
            day = next(t for t in times if t >= times[-1] - 86400)
            out[pair] = {
                "time": times[-1],
                "day": m1[pair][day]["close"],
                "closes": [m1[pair][t]["close"] for t in times[-60:]],
            }
    return out


def candles_for(pair, tf):
    interval, source, target = TF[tf]
    with lock:
        rows = [c for _, c in sorted(m1[pair].items())]
    if source == 1:
        if not rows:
            raise RuntimeError("no data yet")
        return group(rows, target)[-1500:]
    cached = higher.get((pair, interval))
    if not cached or time.time() - cached[0] > min(source * 60, 900):
        cached = higher[(pair, interval)] = (time.time(), fetch(pair, interval, 500))
    return live_tail(cached[1], rows, target)


def ask_gemini(key, prompt):
    url = f"https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key={urllib.parse.quote(key)}"
    body = json.dumps({"contents": [{"parts": [{"text": prompt}]}]}).encode()
    req = urllib.request.Request(url, data=body, headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=20) as r:
        data = json.load(r)
    return data["candidates"][0]["content"]["parts"][0]["text"]


def ask_openai_compat(url, key, model, prompt):
    body = json.dumps({"model": model, "messages": [{"role": "user", "content": prompt}]}).encode()
    req = urllib.request.Request(url, data=body, headers={"Content-Type": "application/json", "Authorization": f"Bearer {key}"})
    with urllib.request.urlopen(req, timeout=20) as r:
        data = json.load(r)
    return data["choices"][0]["message"]["content"]


def combine_ai_reply(message, pair, tf):
    prompt = f"Trading analysis only. Pair: {pair}, TF: {tf}. Question: {message}"
    replies = []
    for name, _, envs in AI_SPECS:
        key = env_key(*envs)
        if not key:
            continue
        try:
            if name in ("Gemini", "Gemma") and key.startswith("AIza"):
                txt = ask_gemini(key, prompt)
            elif name in ("GPT-OSS", "Qwen") and os.getenv("GROQ_API_KEY"):
                txt = ask_openai_compat(
                    "https://api.groq.com/openai/v1/chat/completions",
                    os.getenv("GROQ_API_KEY").strip(),
                    "llama-3.3-70b-versatile",
                    prompt,
                )
            elif os.getenv("OPENROUTER_API_KEY"):
                txt = ask_openai_compat(
                    "https://openrouter.ai/api/v1/chat/completions",
                    os.getenv("OPENROUTER_API_KEY").strip(),
                    "openrouter/free",
                    prompt,
                )
            elif os.getenv("NVIDIA_API_KEY"):
                txt = ask_openai_compat(
                    "https://integrate.api.nvidia.com/v1/chat/completions",
                    os.getenv("NVIDIA_API_KEY").strip(),
                    "nvidia/llama-3.1-nemotron-70b-instruct",
                    prompt,
                )
            else:
                continue
            replies.append(f"[{name}] {txt.strip()}")
        except Exception:
            continue
    if not replies:
        return "Connected AI keys did not respond. Check API keys and quota."
    return "\n\n".join(replies[:3])


FILES = {
    "/": ("index.html", "text/html"),
    "/index.html": ("index.html", "text/html"),
    "/styles.css": ("styles.css", "text/css"),
    "/app.js": ("app.js", "application/javascript"),
}


class Handler(BaseHTTPRequestHandler):
    def send(self, code, body, kind="application/json", headers=()):
        if not isinstance(body, (bytes, str)):
            body = json.dumps(body)
        if isinstance(body, str):
            body = body.encode()
        self.send_response(code)
        for name, value in (
            ("Content-Type", kind + "; charset=utf-8"),
            ("Content-Length", str(len(body))),
            ("Cache-Control", "no-store"),
            ("X-Content-Type-Options", "nosniff"),
            ("X-Frame-Options", "DENY"),
            *headers,
        ):
            self.send_header(name, value)
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def do_HEAD(self):
        self.do_GET()

    def do_GET(self):
        url = urllib.parse.urlparse(self.path)
        path, query = url.path, urllib.parse.parse_qs(url.query)
        if path == "/health":
            return self.send(200, {"ok": True})
        if path in FILES:
            name, kind = FILES[path]
            with open(os.path.join(ROOT, name), "rb") as f:
                return self.send(200, f.read(), kind)
        if path == "/status":
            models = model_status()
            market_open = not is_forex_weekend() and (last_data_time == 0 or time.time() - last_data_time <= 300)
            return self.send(200, {
                "connected": bool(API_KEY and feed_ok),
                "marketOpen": market_open,
                "lastCandleTime": last_data_time,
                "models": models,
            })
        if path in ("/quotes", "/signals", "/candles") and not API_KEY:
            return self.send(503, {"error": "TWELVEDATA_API_KEY is not configured"})
        if path == "/quotes":
            return self.send(200, quotes())
        if path == "/signals":
            with lock:
                body = json.dumps({p: [signals[p][t] for t in sorted(signals[p])] for p in PAIRS})
            return self.send(200, body)
        if path == "/candles":
            pair, tf = query.get("pair", [""])[0], query.get("tf", ["M1"])[0]
            if pair not in PAIRS or tf not in TF:
                return self.send(400, {"error": "unknown pair or timeframe"})
            try:
                return self.send(200, candles_for(pair, tf))
            except Exception:
                return self.send(503, {"error": "data not available yet"})
        self.send(404, {"error": "not found"})

    def do_POST(self):
        try:
            length = int(self.headers.get("Content-Length", 0))
            if not 0 < length <= 20000 or "application/json" not in self.headers.get("Content-Type", ""):
                raise ValueError
            data = json.loads(self.rfile.read(length))
        except Exception:
            return self.send(400, {"error": "bad request"})
        if self.path == "/chat":
            msg = str(data.get("message", "")).strip()
            if not any(m["online"] for m in model_status()):
                return self.send(200, {"reply": "AI chat models are not connected on this server yet."})
            return self.send(200, {
                "reply": combine_ai_reply(msg, str(data.get("pair", "EURUSD")), str(data.get("tf", "M15")))
            })
        self.send(404, {"error": "not found"})


if __name__ == "__main__":
    if API_KEY:
        threading.Thread(target=refresh_forever, daemon=True).start()
    ThreadingHTTPServer(("0.0.0.0", int(os.getenv("PORT", "8000"))), Handler).serve_forever()