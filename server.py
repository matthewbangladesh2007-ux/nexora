"""Nexora server: serves static files, Twelve Data live feed, 10 AI status checks, and unified /chat.
Configure in Render Environment Variables:
  TWELVEDATA_API_KEY (required for live market data)
  CREDITS_PER_MINUTE (optional, default 8 for free tier, 55+ for paid)
  AI Keys (optional): GEMINI_API_KEY, GROQ_API_KEY, OPENROUTER_API_KEY,
                      QWEN_API_KEY, CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID,
                      MISTRAL_API_KEY, NVIDIA_API_KEY, COHERE_API_KEY,
                      GLM_API_KEY, GEMMA_API_KEY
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


def market_context(pair, tf):
    market_open = not is_forex_weekend() and (last_data_time == 0 or time.time() - last_data_time <= 300)
    with lock:
        rows = [c for _, c in sorted(m1[pair].items())]
        sigs = [signals[pair][t] for t in sorted(signals[pair])][-3:]
    latest_close = rows[-1]["close"] if rows else None
    prev_close = rows[-20]["close"] if len(rows) >= 20 else (rows[0]["close"] if rows else None)
    recent_high = max((c["high"] for c in rows[-30:]), default=None)
    recent_low = min((c["low"] for c in rows[-30:]), default=None)
    sig_summary = [
        f"{s['side']} entry={s['entry']} sl={s['sl']} result={s.get('result', 'Running')}"
        for s in sigs
    ]
    return {
        "pair": pair,
        "timeframe": tf,
        "feed_connected": bool(API_KEY and feed_ok),
        "market_open": market_open,
        "last_candle_utc": datetime.fromtimestamp(last_data_time, tz=timezone.utc).isoformat() if last_data_time else None,
        "latest_close": latest_close,
        "ref_close_20m": prev_close,
        "recent_high_30m": recent_high,
        "recent_low_30m": recent_low,
        "recent_signals": sig_summary,
    }


def ask_gemini(key, model, system_prompt, user_prompt):
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={urllib.parse.quote(key)}"
    body = json.dumps({
        "system_instruction": {"parts": [{"text": system_prompt}]},
        "contents": [{"parts": [{"text": user_prompt}]}],
    }).encode()
    req = urllib.request.Request(url, data=body, headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=25) as r:
        data = json.load(r)
    return data["candidates"][0]["content"]["parts"][0]["text"].strip()


def ask_openai_compat(url, key, model, system_prompt, user_prompt, extra_headers=None):
    headers = {
        "Content-Type": "application/json",
        "Authorization": f"Bearer {key}",
    }
    if extra_headers:
        headers.update(extra_headers)
    body = json.dumps({
        "model": model,
        "messages": [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_prompt},
        ],
    }).encode()
    req = urllib.request.Request(url, data=body, headers=headers)
    with urllib.request.urlopen(req, timeout=25) as r:
        data = json.load(r)
    return data["choices"][0]["message"]["content"].strip()


def ask_cloudflare(token, account_id, model, system_prompt, user_prompt):
    if not account_id:
        raise RuntimeError("CLOUDFLARE_ACCOUNT_ID missing")
    url = f"https://api.cloudflare.com/client/v4/accounts/{urllib.parse.quote(account_id)}/ai/run/{model}"
    body = json.dumps({
        "messages": [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_prompt},
        ]
    }).encode()
    req = urllib.request.Request(url, data=body, headers={
        "Content-Type": "application/json",
        "Authorization": f"Bearer {token}",
    })
    with urllib.request.urlopen(req, timeout=25) as r:
        data = json.load(r)
    result = data.get("result", {})
    if isinstance(result, dict) and result.get("response"):
        return str(result["response"]).strip()
    raise RuntimeError("empty cloudflare response")


def ask_cohere(key, system_prompt, user_prompt):
    url = "https://api.cohere.com/v2/chat"
    body = json.dumps({
        "model": "command-r-plus-08-2024",
        "messages": [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_prompt},
        ],
    }).encode()
    req = urllib.request.Request(url, data=body, headers={
        "Content-Type": "application/json",
        "Authorization": f"Bearer {key}",
    })
    with urllib.request.urlopen(req, timeout=25) as r:
        data = json.load(r)
    parts = data.get("message", {}).get("content", [])
    texts = [p.get("text", "") for p in parts if isinstance(p, dict)]
    return "\n".join(t for t in texts if t).strip()


def call_provider_for_model(name, key, system_prompt, user_prompt):
    cf_acc = os.getenv("CLOUDFLARE_ACCOUNT_ID", "").strip()
    groq_key = os.getenv("GROQ_API_KEY", "").strip()
    or_key = os.getenv("OPENROUTER_API_KEY", "").strip()
    nv_key = os.getenv("NVIDIA_API_KEY", "").strip()
    cohere_key = os.getenv("COHERE_API_KEY", "").strip()

    if name == "Gemini":
        return ask_gemini(key, "gemini-2.0-flash", system_prompt, user_prompt)
    if name == "Gemma":
        if key.startswith("AIza"):
            return ask_gemini(key, "gemma-3-27b-it", system_prompt, user_prompt)
        return ask_openai_compat("https://openrouter.ai/api/v1/chat/completions", key, "google/gemma-3-27b-it:free", system_prompt, user_prompt)
    if name == "GPT-OSS":
        if groq_key:
            return ask_openai_compat("https://api.groq.com/openai/v1/chat/completions", groq_key, "openai/gpt-oss-120b", system_prompt, user_prompt)
        return ask_openai_compat("https://openrouter.ai/api/v1/chat/completions", key, "openrouter/free", system_prompt, user_prompt)
    if name == "Qwen":
        if groq_key:
            return ask_openai_compat("https://api.groq.com/openai/v1/chat/completions", groq_key, "qwen/qwen3-32b", system_prompt, user_prompt)
        return ask_openai_compat("https://openrouter.ai/api/v1/chat/completions", key, "qwen/qwen3-coder:free", system_prompt, user_prompt)
    if name == "DeepSeek":
        return ask_openai_compat("https://openrouter.ai/api/v1/chat/completions", key, "deepseek/deepseek-chat-v3-0324:free", system_prompt, user_prompt)
    if name == "Llama":
        if cf_acc and key == os.getenv("CLOUDFLARE_API_TOKEN", "").strip():
            return ask_cloudflare(key, cf_acc, "@cf/meta/llama-3.3-70b-instruct-fp8-fast", system_prompt, user_prompt)
        return ask_openai_compat("https://openrouter.ai/api/v1/chat/completions", key, "meta-llama/llama-3.3-70b-instruct:free", system_prompt, user_prompt)
    if name == "Mistral":
        if nv_key and key == nv_key:
            return ask_openai_compat("https://integrate.api.nvidia.com/v1/chat/completions", key, "mistralai/mistral-large-2-instruct", system_prompt, user_prompt)
        if or_key and key == or_key:
            return ask_openai_compat("https://openrouter.ai/api/v1/chat/completions", key, "mistralai/mistral-small-3.1-24b-instruct:free", system_prompt, user_prompt)
        return ask_openai_compat("https://api.mistral.ai/v1/chat/completions", key, "mistral-small-latest", system_prompt, user_prompt)
    if name == "Nemotron":
        if nv_key and key == nv_key:
            return ask_openai_compat("https://integrate.api.nvidia.com/v1/chat/completions", key, "nvidia/llama-3.1-nemotron-70b-instruct", system_prompt, user_prompt)
        return ask_openai_compat("https://openrouter.ai/api/v1/chat/completions", key, "nvidia/llama-3.1-nemotron-70b-instruct:free", system_prompt, user_prompt)
    if name == "Command":
        if cohere_key and key == cohere_key:
            return ask_cohere(key, system_prompt, user_prompt)
        return ask_openai_compat("https://openrouter.ai/api/v1/chat/completions", key, "openrouter/free", system_prompt, user_prompt)
    if name == "GLM":
        if cf_acc and key == os.getenv("CLOUDFLARE_API_TOKEN", "").strip():
            return ask_cloudflare(key, cf_acc, "@cf/zai-org/glm-4.7-flash", system_prompt, user_prompt)
        return ask_openai_compat("https://openrouter.ai/api/v1/chat/completions", key, "z-ai/glm-4.5-air:free", system_prompt, user_prompt)
    raise RuntimeError("unsupported model")


def combine_ai_reply(message, pair, tf, history):
    ctx = market_context(pair, tf)
    system_prompt = (
        "You are Nexora's unified trading and market advisor. "
        "Reply in the same language as the user's message (Bengali if Bengali, English if English). "
        "Never mention individual AI names, model lists, or 'according to AI X'. "
        "Speak as one calm, decisive, unified voice using the provided live market context. "
        "Include a brief risk reminder when giving trade scenarios."
    )
    hist_lines = []
    for item in (history or [])[-8:]:
        if isinstance(item, dict) and item.get("content"):
            role = "User" if item.get("role") == "user" else "Assistant"
            hist_lines.append(f"{role}: {str(item['content'])[:400]}")
    user_prompt = (
        f"Market context: {json.dumps(ctx, ensure_ascii=False)}\n"
        + ("Recent conversation:\n" + "\n".join(hist_lines) + "\n" if hist_lines else "")
        + f"User question: {message}"
    )

    opinions = []
    for name, _, envs in AI_SPECS:
        key = env_key(*envs)
        if not key:
            continue
        try:
            ans = call_provider_for_model(
                name,
                key,
                "Give a concise, practical trading/market opinion in the user's language without mentioning your model name.",
                user_prompt,
            )
            if ans:
                opinions.append(ans)
        except Exception:
            continue

    if not opinions:
        return "Connected AI keys did not respond right now. Please check API keys, account credits/quota, or try again."

    if len(opinions) == 1:
        return opinions[0]

    # Synthesize all connected AI opinions into a single unified response without naming any AI.
    synthesis_prompt = (
        "Combine these multiple analyst perspectives into ONE clear, seamless, unified answer "
        "in the user's language. Do NOT mention models, committees, voting, or individual sources. "
        "Keep the live market numbers accurate to this context:\n"
        f"{json.dumps(ctx, ensure_ascii=False)}\n\n"
        f"User question: {message}\n\n"
        "Perspectives to merge:\n" + "\n---\n".join(opinions[:6])
    )
    for name, _, envs in AI_SPECS:
        key = env_key(*envs)
        if not key:
            continue
        try:
            merged = call_provider_for_model(name, key, system_prompt, synthesis_prompt)
            if merged:
                return merged
        except Exception:
            continue

    return opinions[0]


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
            if not msg:
                return self.send(400, {"error": "empty message"})
            if not any(m["online"] for m in model_status()):
                return self.send(200, {"reply": "AI chat models are not connected on this server yet."})
            pair = str(data.get("pair", "EURUSD")).upper()
            if pair not in PAIRS:
                pair = "EURUSD"
            tf = str(data.get("tf", "M15")).upper()
            if tf not in TF:
                tf = "M15"
            history = data.get("history", [])
            return self.send(200, {
                "reply": combine_ai_reply(msg, pair, tf, history if isinstance(history, list) else [])
            })
        self.send(404, {"error": "not found"})


if __name__ == "__main__":
    if API_KEY:
        threading.Thread(target=refresh_forever, daemon=True).start()
    ThreadingHTTPServer(("0.0.0.0", int(os.getenv("PORT", "8000"))), Handler).serve_forever()