#!/usr/bin/env python3
"""Nexora 3M backend (Python 3.9+, standard library only). Owner: MATTHEW."""
import json, math, os, re, time
from concurrent.futures import ThreadPoolExecutor
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parent
FILES = {"/": ("index.html", "text/html"), "/index.html": ("index.html", "text/html"),
         "/styles.css": ("styles.css", "text/css"), "/app.js": ("app.js", "application/javascript")}
FOREX = ("XAUUSD XAGUSD WTIUSD EURUSD GBPUSD USDJPY USDCHF AUDUSD USDCAD NZDUSD EURJPY "
         "GBPJPY EURGBP AUDJPY CADJPY EURAUD GBPAUD NZDJPY").split()
FUTURES = {"XAUUSD": "GC=F", "XAGUSD": "SI=F", "WTIUSD": "CL=F"}
CACHE = {}
# name: (key variable, model variable, default model, OpenAI-style URL)
AI = {
    "Claude": ("ANTHROPIC_API_KEY", "CLAUDE_MODEL", "claude-haiku-5-5", None),
    "Gemini": ("GEMINI_API_KEY", "GEMINI_MODEL", "gemini-flash-latest", None),
    "Groq": ("GROQ_API_KEY", "GROQ_MODEL", "openai/gpt-oss-20b", "https://api.groq.com/openai/v1/chat/completions"),
    "ChatGPT": ("OPENAI_API_KEY", "OPENAI_MODEL", "gpt-5-mini", "https://api.openai.com/v1/chat/completions"),
    "DeepSeek": ("DEEPSEEK_API_KEY", "DEEPSEEK_MODEL", "deepseek-v4-flash", "https://api.deepseek.com/chat/completions"),
}


def http_json(url, body=None, headers=None, timeout=15):
    head = {"User-Agent": "Mozilla/5.0", "Content-Type": "application/json", **(headers or {})}
    data = json.dumps(body).encode() if body else None
    with urlopen(Request(url, data=data, headers=head), timeout=timeout) as res:
        return json.load(res)


def candles(pair):
    hit = CACHE.get(pair)
    if hit and time.time() - hit[0] < 5:
        return hit[1]
    symbol = FUTURES.get(pair, pair + "=X")
    try:
        data = http_json(f"https://query1.finance.yahoo.com/v8/finance/chart/{symbol}?interval=1m&range=5d", timeout=8)
        result = data["chart"]["result"][0]
        quote = result["indicators"]["quote"][0]
        buckets = {}
        for i, t in enumerate(result["timestamp"]):
            o, h, l, c = (quote[k][i] for k in ("open", "high", "low", "close"))
            if None in (o, h, l, c):
                continue
            key = t - t % 180
            bar = buckets.setdefault(key, {"t": key, "o": o, "h": h, "l": l, "c": c})
            bar.update(h=max(bar["h"], h), l=min(bar["l"], l), c=c)
        out = {"source": "LIVE REST", "symbol": symbol, "candles": list(buckets.values())[-100:]}
        if not out["candles"]:
            raise ValueError("empty feed")
    except Exception:
        now = int(time.time()) // 180 * 180
        bars, price = [], 100.0
        for i in range(100):
            close = price + math.sin(i / 5) * 0.2
            bars.append({"t": now - (99 - i) * 180, "o": price, "h": max(price, close) + 0.1,
                         "l": min(price, close) - 0.1, "c": close})
            price = close
        out = {"source": "DEMO FALLBACK", "symbol": "synthetic", "candles": bars}
    CACHE[pair] = (time.time(), out)
    return out


def ema(values, n):
    value = values[0]
    for x in values[1:]:
        value += (x - value) * 2 / (n + 1)
    return value


def technical(bars):
    closed = bars[:-1]
    close = [b["c"] for b in closed]
    atr = sum(b["h"] - b["l"] for b in closed[-14:]) / 14 or 1e-12
    diff = [close[i] - close[i - 1] for i in range(len(close) - 14, len(close))]
    rsi = 100 * sum(d for d in diff if d > 0) / (sum(abs(d) for d in diff) or 1e-12)
    trend = (ema(close, 9) - ema(close, 21)) / atr
    momentum = (close[-1] - close[-4]) / atr
    score = max(-2, min(2, trend)) + max(-2, min(2, momentum)) * 0.6 + (rsi - 50) / 40
    verdict = "BUY" if score > 0.8 else "SELL" if score < -0.8 else "HOLD"
    stale = time.time() - bars[-1]["t"] > 600
    if stale:
        verdict = "HOLD"
    return {"verdict": verdict, "score": 0 if stale else round(abs(score), 3),
            "confidence": 50 if verdict == "HOLD" else min(85, round(50 + abs(score) * 10)),
            "support": min(b["l"] for b in closed[-30:]), "resistance": max(b["h"] for b in closed[-30:]),
            "summary": "Feed is stale, so no direction is given." if stale else
            f"EMA trend {'up' if trend > 0 else 'down'}, RSI {rsi:.0f}, 3-bar momentum {momentum:+.1f} ATR."}


def ask(name, prompt):
    key_var, model_var, default, url = AI[name]
    key, model = os.getenv(key_var), os.getenv(model_var, default)
    out = {"name": name, "model": model, "status": "NOT CONFIGURED", "latency": None,
           "note": f"Set {key_var} (optional {model_var}), then restart.", "vote": "—",
           "confidence": None, "reason": "No API key, so this module did not vote."}
    if not key:
        return out
    start = time.time()
    try:
        msg = [{"role": "user", "content": prompt}]
        if name == "Claude":
            r = http_json("https://api.anthropic.com/v1/messages", {"model": model, "max_tokens": 1000, "messages": msg},
                          {"x-api-key": key, "anthropic-version": "2023-06-01"})
            text = "".join(p.get("text", "") for p in r["content"])
        elif name == "Gemini":
            r = http_json(f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent",
                          {"contents": [{"parts": [{"text": prompt}]}]}, {"x-goog-api-key": key})
            text = r["candidates"][0]["content"]["parts"][0]["text"]
        else:
            text = http_json(url, {"model": model, "messages": msg},
                             {"Authorization": "Bearer " + key})["choices"][0]["message"]["content"]
        reply = json.loads(re.search(r"\{.*\}", text, re.S).group())
        vote = str(reply["vote"]).upper()
        if vote not in ("BUY", "SELL", "HOLD"):
            raise ValueError("bad vote")
        out.update(status="ONLINE", note="Connected.", vote=vote,
                   confidence=max(0, min(100, int(reply["confidence"]))), reason=str(reply["reason"])[:240])
    except Exception as err:
        out.update(status="ERROR", note=f"Request failed: {type(err).__name__} {getattr(err, 'code', '')}",
                   reason="Provider request failed, so no vote.")
    out["latency"] = round((time.time() - start) * 1000)
    return out


def council(prompt):
    with ThreadPoolExecutor(5) as pool:
        return list(pool.map(lambda n: ask(n, prompt), AI))


class Handler(BaseHTTPRequestHandler):
    def end_headers(self):
        self.send_header("X-Owner", "MATTHEW")
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def reply(self, data, code=200, kind="application/json"):
        body = data if isinstance(data, bytes) else json.dumps(data).encode()
        self.send_response(code)
        self.send_header("Content-Type", kind + "; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        url = urlparse(self.path)
        query = parse_qs(url.query)
        if url.path in FILES:
            name, kind = FILES[url.path]
            return self.reply((ROOT / name).read_bytes(), kind=kind)
        if url.path == "/api/candles":
            pair = query.get("pair", [""])[0].upper()
            if pair not in FOREX:
                return self.reply({"error": "Unknown pair"}, 400)
            return self.reply(candles(pair))
        if url.path == "/api/council/status":
            if "test" in query:
                return self.reply({"providers": council('Reply only with JSON {"vote":"HOLD","confidence":50,"reason":"test"}')})
            return self.reply({"providers": [
                {"name": n, "model": os.getenv(v[1], v[2]), "latency": None,
                 "status": "KEY SET" if os.getenv(v[0]) else "NOT CONFIGURED",
                 "note": "Run Test AI Connections." if os.getenv(v[0]) else f"Set {v[0]}, then restart."}
                for n, v in AI.items()]})
        self.reply({"error": "Not found"}, 404)

    def do_POST(self):
        if self.path != "/api/analyze":
            return self.reply({"error": "Not found"}, 404)
        try:
            size = int(self.headers.get("Content-Length", 0))
            if not 0 < size < 100000:
                raise ValueError("size")
            req = json.loads(self.rfile.read(size))
            pair = re.sub(r"[^A-Z0-9]", "", str(req["pair"]))[:12]
            bars = [{k: float(b[k]) for k in "tohlc"} for b in req["candles"][-100:]]
            if len(bars) < 30:
                raise ValueError("need 30 candles")
            result = technical(bars)
        except Exception:
            return self.reply({"error": "Not enough valid candle data"}, 400)
        result["engine"] = "Local technical engine"
        if req.get("council"):
            rows = [[round(b[k], 8) for k in "ohlc"] for b in bars[-31:-1]]
            votes = council(f"Judge the next 3-minute direction of {pair}. Closed OHLC candles, oldest first: {rows}. "
                            'Reply only with JSON {"vote":"BUY|SELL|HOLD","confidence":0-100,"reason":"one sentence"}')
            result["council"] = votes
            cast = [v for v in votes if v["status"] == "ONLINE"]
            if cast and result["score"]:
                names = [v["vote"] for v in cast]
                top = max(("BUY", "SELL", "HOLD"), key=names.count)
                if names.count(top) * 2 <= len(names):
                    top = "HOLD"
                agree = [v["confidence"] for v in cast if v["vote"] == top]
                result.update(verdict=top, engine=f"Majority of {len(cast)} AI vote(s)",
                              confidence=round(sum(agree) / len(agree)) if agree else 50)
        self.reply(result)


if __name__ == "__main__":
    port = int(os.getenv("PORT", "8000"))
    print(f"Nexora 3M by MATTHEW: http://127.0.0.1:{port}")
    ThreadingHTTPServer((os.getenv("HOST", "127.0.0.1"), port), Handler).serve_forever()
