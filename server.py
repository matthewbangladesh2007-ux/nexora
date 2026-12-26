#!/usr/bin/env python3
"""Nexora 3M backend. Owner: MATTHEW. Python 3.9+, standard library only."""
import json
import os
import random
import re
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parent
STATIC = {
    "/": ("index.html", "text/html"),
    "/index.html": ("index.html", "text/html"),
    "/styles.css": ("styles.css", "text/css"),
    "/app.js": ("app.js", "text/javascript"),
}
CCY = set("USD EUR GBP JPY AUD CAD NZD CHF SEK NOK SGD HKD CNH INR BDT ZAR MXN TRY PLN XAU XAG".split())
# name: (key variable, default model, endpoint)
AI = {
    "Claude": ("ANTHROPIC_API_KEY", "claude-haiku-5-5", "https://api.anthropic.com/v1/messages"),
    "Gemini": ("GEMINI_API_KEY", "gemini-2.5-flash", "https://generativelanguage.googleapis.com/v1beta/models/{}:generateContent"),
    "Groq": ("GROQ_API_KEY", "llama-3.3-70b-versatile", "https://api.groq.com/openai/v1/chat/completions"),
    "ChatGPT": ("OPENAI_API_KEY", "gpt-5-mini", "https://api.openai.com/v1/chat/completions"),
    "DeepSeek": ("DEEPSEEK_API_KEY", "deepseek-chat", "https://api.deepseek.com/chat/completions"),
}
CACHE = {}


def cached(key, ttl, make):
    hit = CACHE.get(key)
    if hit and time.time() - hit[0] < ttl:
        return hit[1]
    value = make()
    if len(CACHE) > 500:
        CACHE.clear()
    CACHE[key] = (time.time(), value)
    return value


def fetch(url, body=None, headers=None, timeout=8):
    head = {"User-Agent": "Mozilla/5.0 Nexora3M", "Content-Type": "application/json"}
    head.update(headers or {})
    data = json.dumps(body).encode() if body else None
    with urlopen(Request(url, data=data, headers=head), timeout=timeout) as response:
        return json.load(response)


def is_forex(pair):
    return len(pair) == 6 and pair[:3] in CCY and pair[3:] in CCY


def forex_open():
    now = datetime.now(timezone.utc)
    # US daylight time: second Sunday of March to first Sunday of November
    march = datetime(now.year, 3, 8, 7, tzinfo=timezone.utc)
    march += timedelta(days=(6 - march.weekday()) % 7)
    november = datetime(now.year, 11, 1, 6, tzinfo=timezone.utc)
    november += timedelta(days=(6 - november.weekday()) % 7)
    ny = now - timedelta(hours=4 if march <= now < november else 5)
    if (ny.month, ny.day) in ((12, 25), (1, 1)):
        return False
    day, hour = ny.weekday(), ny.hour
    return not (day == 5 or (day == 4 and hour >= 17) or (day == 6 and hour < 17))


def demo(pair):
    base = {"EURUSD": 1.1, "GBPUSD": 1.3, "USDJPY": 150, "XAUUSD": 2500, "BTCUSDT": 80000, "ETHUSDT": 3000}
    price = base.get(pair, 150 if pair.endswith("JPY") else 1.0)
    end = int(time.time() // 180)
    rng = random.Random(f"{pair}{end // 480}")
    out = []
    for slot in range(end - 99, end + 1):
        opened = price
        price *= 1 + rng.gauss(0, 0.0004)
        high = max(opened, price) * (1 + rng.random() * 0.0002)
        low = min(opened, price) * (1 - rng.random() * 0.0002)
        out.append({"t": slot * 180000, "o": opened, "h": high, "l": low, "c": price})
    return out


def yahoo(pair):
    # Gold uses COMEX futures, which trade slightly away from spot XAUUSD
    ticker = {"XAUUSD": "GC=F", "XAGUSD": "SI=F"}.get(pair, pair + "=X")
    url = f"https://query1.finance.yahoo.com/v8/finance/chart/{ticker}?interval=1m&range=5d"
    result = fetch(url)["chart"]["result"][0]
    quote = result["indicators"]["quote"][0]
    buckets = {}
    for t, o, h, l, c in zip(result["timestamp"], quote["open"], quote["high"], quote["low"], quote["close"]):
        if None in (o, h, l, c):
            continue
        slot = t // 180 * 180000
        if slot not in buckets:
            buckets[slot] = {"t": slot, "o": o, "h": h, "l": l, "c": c}
        else:
            bar = buckets[slot]
            bar.update(h=max(bar["h"], h), l=min(bar["l"], l), c=c)
    return list(buckets.values())[-100:]


def candles(pair):
    def load():
        try:
            if is_forex(pair):
                source = "Yahoo Finance" + (" (futures proxy)" if pair.startswith("XA") else "")
                rows = yahoo(pair)
            else:
                source = "Binance"
                url = f"https://api.binance.com/api/v3/klines?symbol={pair}&interval=3m&limit=100"
                rows = [{"t": k[0], "o": float(k[1]), "h": float(k[2]), "l": float(k[3]), "c": float(k[4])} for k in fetch(url)]
            if rows:
                return {"source": source, "candles": rows}
        except Exception as error:
            print("Feed error", pair, type(error).__name__)
        return {"source": "DEMO data (live feed unreachable or unknown symbol)", "candles": demo(pair)}
    return cached("c" + pair, 8, load)


def ask(name, prompt):
    variable, model, url = AI[name]
    key = os.getenv(variable)
    model = os.getenv(name.upper() + "_MODEL", model)
    if name == "Claude":
        body = {"model": model, "max_tokens": 1000, "messages": [{"role": "user", "content": prompt}]}
        reply = fetch(url, body, {"x-api-key": key, "anthropic-version": "2023-06-01"}, 25)
        return "".join(part.get("text", "") for part in reply["content"])
    if name == "Gemini":
        body = {"contents": [{"parts": [{"text": prompt}]}]}
        reply = fetch(url.format(model), body, {"x-goog-api-key": key}, 25)
        return "".join(part.get("text", "") for part in reply["candidates"][0]["content"]["parts"])
    body = {"model": model, "messages": [{"role": "user", "content": prompt}]}
    reply = fetch(url, body, {"Authorization": "Bearer " + key}, 25)
    return reply["choices"][0]["message"]["content"]


def vote(name, prompt):
    card = {"name": name, "verdict": None, "confidence": 0, "status": "NOT CONFIGURED", "note": "Set " + AI[name][0]}
    if not os.getenv(AI[name][0]):
        return card
    try:
        text = ask(name, prompt)
        data = json.loads(re.search(r"\{.*\}", text, re.S).group())
        verdict = str(data["verdict"]).upper()
        if verdict not in ("BUY", "SELL", "HOLD"):
            raise ValueError("bad verdict")
        confidence = max(0, min(100, int(data["confidence"])))
        card.update(verdict=verdict, confidence=confidence, status="OK", note=str(data.get("reason", ""))[:160])
    except Exception as error:
        card.update(status="ERROR", note=f"Request failed ({type(error).__name__})")
    return card


def ema(values, size):
    result = values[0]
    for value in values[1:]:
        result += (value - result) * 2 / (size + 1)
    return result


def analyze(pair):
    feed = candles(pair)
    now = time.time() * 1000
    rows = [k for k in feed["candles"] if k["t"] + 180000 <= now]
    blocked = None
    if is_forex(pair) and not forex_open():
        blocked = "The forex market is closed."
    elif feed["source"].startswith("DEMO"):
        blocked = "Live data is unavailable, so demo candles are not analyzed."
    elif len(rows) < 30 or now - rows[-1]["t"] > 900000:
        blocked = "Recent candles are missing or too old."
    if blocked:
        idle = [{"name": n, "verdict": None, "status": "SKIPPED", "note": "No live setup to review"} for n in AI]
        return {"verdict": "HOLD", "confidence": 0, "summary": blocked, "support": None, "resistance": None, "council": idle}
    closes = [k["c"] for k in rows]
    changes = [b - a for a, b in zip(closes[-15:], closes[-14:])]
    gain = sum(c for c in changes if c > 0)
    loss = -sum(c for c in changes if c < 0)
    rsi = 100 * gain / (gain + loss) if gain + loss else 50
    fast, slow = ema(closes, 9), ema(closes, 21)
    support = min(k["l"] for k in rows[-30:])
    resistance = max(k["h"] for k in rows[-30:])
    score = (1 if fast > slow else -1) + (1 if closes[-1] > closes[-4] else -1) + (1 if 50 < rsi < 70 else -1 if 30 < rsi < 50 else 0)
    base = "BUY" if score >= 2 else "SELL" if score <= -2 else "HOLD"
    base_confidence = 50 + abs(score) * 8 if base != "HOLD" else 50
    prompt = (
        f"Analyze {pair} on 3-minute candles for the next candle. EMA9={fast:.6f}, EMA21={slow:.6f}, "
        f"RSI14={rsi:.1f}, support={support}, resistance={resistance}, last closes={closes[-20:]}. "
        'Reply with JSON only: {"verdict":"BUY|SELL|HOLD","confidence":0-100,"reason":"one short sentence"}'
    )
    with ThreadPoolExecutor(max_workers=5) as pool:
        council = list(pool.map(lambda n: vote(n, prompt), AI))
    votes = [(base, base_confidence)] + [(c["verdict"], c["confidence"]) for c in council if c["verdict"]]
    verdict, confidence = "HOLD", 50
    for side in ("BUY", "SELL", "HOLD"):
        backing = [c for v, c in votes if v == side]
        if len(backing) * 2 > len(votes):
            verdict, confidence = side, round(sum(backing) / len(votes))
    answered = len(votes) - 1
    summary = (
        f"Indicators read {base}: EMA9 is {'above' if fast > slow else 'below'} EMA21 and RSI is {rsi:.0f}. "
        f"{answered} of 5 AI models answered."
    )
    return {"verdict": verdict, "confidence": confidence, "summary": summary, "support": support, "resistance": resistance, "council": council}


def status(test):
    def check(name):
        variable, model, _ = AI[name]
        item = {"name": name, "model": os.getenv(name.upper() + "_MODEL", model), "latency": None,
                "status": "NOT CONFIGURED", "note": f"Set {variable} and restart the server."}
        if os.getenv(variable):
            item.update(status="KEY SET", note="Use Test AI Connections to verify.")
            if test:
                start = time.time()
                try:
                    ask(name, "Reply with OK.")
                    item.update(status="CONNECTED", note="Live request succeeded.")
                except Exception as error:
                    code = getattr(error, "code", type(error).__name__)
                    item.update(status="ERROR", note=f"Failed ({code}). Check key, model and quota.")
                item["latency"] = round((time.time() - start) * 1000)
        return item

    with ThreadPoolExecutor(max_workers=5) as pool:
        return {"providers": list(pool.map(check, AI))}


class Handler(BaseHTTPRequestHandler):
    def end_headers(self):
        self.send_header("X-Owner", "MATTHEW")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def reply(self, code, body, kind="application/json"):
        data = body if isinstance(body, bytes) else json.dumps(body).encode()
        self.send_response(code)
        self.send_header("Content-Type", kind + "; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        url = urlparse(self.path)
        query = parse_qs(url.query)
        try:
            if url.path in STATIC:
                name, kind = STATIC[url.path]
                self.reply(200, (ROOT / name).read_bytes(), kind)
            elif url.path in ("/api/candles", "/api/analyze"):
                pair = query.get("pair", [""])[0].upper()
                if not re.fullmatch(r"[A-Z0-9]{5,15}", pair) or query.get("tf", ["3m"])[0] != "3m":
                    self.reply(400, {"error": "Invalid pair or timeframe"})
                elif url.path == "/api/candles":
                    self.reply(200, dict(candles(pair), open=not is_forex(pair) or forex_open()))
                else:
                    key = f"a{pair}{int(time.time() // 180)}"
                    self.reply(200, cached(key, 60, lambda: analyze(pair)))
            elif url.path == "/api/council/status":
                test = query.get("test") == ["1"]
                self.reply(200, cached(f"s{test}", 30 if test else 0, lambda: status(test)))
            else:
                self.reply(404, {"error": "Not found"})
        except Exception as error:
            print("Server error", type(error).__name__, error)
            self.reply(500, {"error": "Server error"})


if __name__ == "__main__":
    port = int(os.getenv("PORT", "8000"))
    print(f"Nexora 3M running on http://localhost:{port}")
    ThreadingHTTPServer(("0.0.0.0", port), Handler).serve_forever()
