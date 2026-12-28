"""Real AI voting. Keys come only from environment variables."""
import json, os, re, time, urllib.request, urllib.error
from concurrent.futures import ThreadPoolExecutor

def env(*names):
    low = {k.upper(): v.strip() for k, v in os.environ.items()}
    return next((low[n] for n in names if low.get(n)), "")

CF = env("CLOUDFLARE_ACCOUNT_ID", "CF_ACCOUNT_ID")
BASES = {
    "gemini": "https://generativelanguage.googleapis.com/v1beta/openai",
    "groq": "https://api.groq.com/openai/v1",
    "openrouter": "https://openrouter.ai/api/v1",
    "nvidia": "https://integrate.api.nvidia.com/v1",
    "cloudflare": f"https://api.cloudflare.com/client/v4/accounts/{CF}/ai/v1",
    "cohere": "https://api.cohere.ai/compatibility/v1",
    "deepseek": "https://api.deepseek.com",
    "mistral": "https://api.mistral.ai/v1",
    "anthropic": "https://api.anthropic.com/v1",
}
PREFIX = (("sk-ant-", "anthropic"), ("sk-or-", "openrouter"), ("gsk_", "groq"), ("nvapi-", "nvidia"), ("AIza", "gemini"), ("AQ.", "gemini"))
NAMED = (("OPENROUTER|OPEN_ROUTER", "openrouter"), ("GROQ", "groq"), ("NVIDIA|(^|_)NIM(_|$)", "nvidia"),
         ("CLOUDFLARE|(^|_)CF(_|$)", "cloudflare"), ("COHERE|COMMAND|^CO_API", "cohere"),
         ("GEMINI|GOOGLE|GEMMA", "gemini"), ("DEEPSEEK", "deepseek"), ("MISTRAL", "mistral"), ("ANTHROPIC|CLAUDE", "anthropic"))

def find_keys():
    """Any sensible variable name works: GEMINI_API_KEY, GEMINI_KEY_2, GOOGLE_KEY, GLM_API_KEY ...
    A known key prefix decides the provider first, otherwise the variable name does."""
    found = {p: [] for p in BASES}
    for name, value in sorted(os.environ.items()):
        name, value = name.upper(), value.strip().strip("\"'")
        if not value or name.startswith("MODEL_") or name.endswith("ACCOUNT_ID") or not re.search("KEY|TOKEN|API", name):
            continue
        provider = next((p for start, p in PREFIX if value.startswith(start)), None) \
            or next((p for pattern, p in NAMED if re.search(pattern, name)), None)
        if provider and (provider != "cloudflare" or CF) and value not in found[provider]:
            found[provider].append(value)
    return found

# Power level chosen on /dashboard: how many more AIs must vote one way than the other.
# 1 PRO, 2 ULTRA, 3 MAX, 4 ELITE
SETTINGS = os.path.join(os.path.dirname(os.path.abspath(__file__)), "settings.json")
need = {"forex": 1, "binary": 1}
last = {"forex": None, "binary": None}  # newest real vote count, shown on /dashboard

def set_need(values, store=True):
    for market in need:
        if market in values:
            need[market] = min(4, max(1, int(values[market])))
    if store:
        with open(SETTINGS, "w") as f:
            json.dump(need, f)

try:
    with open(SETTINGS) as f:
        set_need(json.load(f), False)
except (OSError, ValueError, TypeError):
    pass

def count(votes):
    up = sum(v["vote"] in ("UP", "BUY") for v in votes)
    down = sum(v["vote"] in ("DOWN", "SELL") for v in votes)
    return up, down, len(votes) - up - down

def winner(votes, market):
    """"UP" or "DOWN" when that side leads by at least the chosen number, else None. HOLD / WAIT is not counted."""
    up, down, _ = count(votes)
    return None if abs(up - down) < need[market] else "UP" if up > down else "DOWN"

def tally(market, pair, votes):
    up, down, hold = count(votes)
    last[market] = {"pair": pair, "up": up, "down": down, "hold": hold, "time": int(time.time()), "team": votes}

PROVIDERS = find_keys()  # provider: [keys]
# AI: (word in model id, providers in order of preference)
AIS = {"Gemini": ("gemini", "gemini openrouter"), "GPT-OSS": ("gpt-oss", "groq openrouter nvidia"),
       "DeepSeek": ("deepseek", "deepseek openrouter nvidia"), "Qwen": ("qwen", "groq openrouter nvidia"),
       "Claude": ("claude", "anthropic"), "Mistral": ("mistral", "mistral openrouter nvidia"),
       "Nemotron": ("nemotron", "nvidia openrouter"), "Command": ("command", "cohere"),
       "GLM": ("glm", "cloudflare openrouter nvidia"), "Gemma": ("gemma", "gemini openrouter nvidia")}
DEFAULT = {("anthropic", "Claude"): "claude-haiku-5-5",
           ("cloudflare", "GLM"): "@cf/zai-org/glm-4.7-flash", ("cohere", "Command"): "command-a-03-2025"}
state = {n: {"name": n, "online": False, "why": "No API key found", "use": None} for n in AIS}
listed = {}

def http(provider, key, path, body=None):
    req = urllib.request.Request(BASES[provider] + path, json.dumps(body).encode() if body else None,
        {"Authorization": "Bearer " + key, "Content-Type": "application/json", "User-Agent": "nexora/1.0"})
    with urllib.request.urlopen(req, timeout=25) as r:
        return json.load(r)

def models(name, provider, key):
    override = env("MODEL_" + name.upper().replace("-", "_"))
    if override:
        return [override]
    if (provider, name) in DEFAULT:
        return [DEFAULT[provider, name]]
    if (provider, key) not in listed:
        listed[provider, key] = [m["id"] for m in http(provider, key, "/models")["data"]]
    word = AIS[name][0]
    found = [m for m in listed[provider, key] if word in m.lower() and not re.search(
        "embed|guard|tts|image|vision|audio|whisper|rerank|safe|code|live|reward|parse", m.lower())]
    if provider == "openrouter":
        found = [m for m in found if m.endswith(":free")]
    return sorted(found, reverse=True)[:3]

heard = {}  # model -> what its latest request did

def ask(provider, model, key, text):
    try:
        out = _ask(provider, model, key, text)
    except Exception as e:
        code = getattr(e, "code", None)
        heard[model] = "Free limit reached" if code == 429 else f"Error {code}" if code else "No reply in time"
        raise
    heard[model] = "Answering" if out else "Empty reply"
    return out

def _ask(provider, model, key, text):
    d = http(provider, key, "/chat/completions", {"model": model, "max_tokens": 2000, "messages": [{"role": "user", "content": text}]})
    return d["choices"][0]["message"].get("content") or ""

def check(name):
    s, reasons, temporary = state[name], [], False
    for provider in AIS[name][1].split():
        for key in PROVIDERS[provider]:
            try:
                found = models(name, provider, key)
                why = "no matching model" if not found else ""
                for model in found:
                    try:
                        if ask(provider, model, key, "Reply with: OK").strip():
                            s.update(online=True, use=(provider, model, key), why=f"{provider}: {model}")
                            return
                        why = "empty reply"
                    except urllib.error.HTTPError as e:
                        why = f"HTTP {e.code}"
                        if e.code == 429:  # the key works, it is only rate limited
                            s.update(online=True, use=(provider, model, key), why=f"{provider}: busy, will retry")
                            return
                        temporary = temporary or e.code >= 500
                    except (TimeoutError, urllib.error.URLError):
                        why, temporary = "timeout", True
            except Exception as e:
                temporary = temporary or isinstance(e, (TimeoutError, urllib.error.URLError)) and getattr(e, "code", 500) in (429, 500, 502, 503, 504)
                why = f"{type(e).__name__} {getattr(e, 'code', '')}".strip()
            reasons.append(f"{provider}: {why}")
    if temporary and s["online"]:
        return  # keep the last good connection
    s.update(online=False, use=None, why="; ".join(reasons) or "No API key found")

def check_forever():
    full = 0
    while True:
        names = list(AIS)
        if time.time() - full >= int(env("AI_CHECK_SECONDS") or 3600):
            full = time.time()
            listed.clear()
        else:
            names = [n for n in AIS if not state[n]["online"]]  # retry only the offline ones
        with ThreadPoolExecutor(5) as pool:
            list(pool.map(check, names))
        time.sleep(300)

def status():
    return [{**{k: s[k] for k in ("name", "online", "why")}, "last": heard.get(s["use"][1], "") if s["use"] else ""} for s in state.values()]

def vote(pair, side, entry, sl, bars):
    """bars: {timeframe: recent closes}"""
    text = (f"You are reviewing a {side} setup on {pair}. Entry {entry}, stop {sl}, target 3R. Recent closes, oldest first: "
            f"{json.dumps(bars)}. Judge trend, momentum and levels strictly. Reply only with JSON: "
            '{"vote":"BUY" or "SELL" or "WAIT","conf":0-100}')
    def one(s):
        try:
            found = json.loads(re.findall(r"\{[^{}]*\}", ask(*s["use"], text))[-1])
            if found["vote"] in ("BUY", "SELL", "WAIT"):
                return {"name": s["name"], "vote": found["vote"], "conf": int(found.get("conf", 0))}
        except Exception as e:
            print("vote error", s["name"], type(e).__name__, flush=True)
    with ThreadPoolExecutor(10) as pool:
        return [v for v in pool.map(one, [s for s in state.values() if s["online"]]) if v]

RULES = ("Rules: follow the higher timeframe trend unless a reversal is clearly confirmed; do not buy into resistance or sell into support; "
         "do not chase a finished move; if the evidence is mixed, do not pick a side. Name the indicator or price level behind your decision. ")

def indicators(c):
    """EMA, RSI, MACD, ATR, support and resistance from the candles given."""
    close = [k["close"] for k in c]
    def ema(n):
        e = close[0]
        for y in close:
            e += (y - e) * 2 / (n + 1)
        return e
    moves = [b - a for a, b in zip(close, close[1:])][-14:]
    total = sum(map(abs, moves))
    return {"ema20": round(ema(20), 5), "ema50": round(ema(50), 5), "rsi14": round(100 * sum(m for m in moves if m > 0) / total) if total else 50,
            "macd": round(ema(12) - ema(26), 5), "atr14": round(sum(k["high"] - k["low"] for k in c[-14:]) / len(c[-14:]), 5),
            "support": min(k["low"] for k in c[-50:]), "resistance": max(k["high"] for k in c[-50:])}

def read_json(raw):
    """The last JSON object holding a vote. Skips thinking text and code fences."""
    raw = re.sub(r"<think>.*?</think>", "", raw, flags=re.S)
    found, decoder = None, json.JSONDecoder()
    for m in re.finditer(r"\{", raw):
        try:
            item = decoder.raw_decode(raw, m.start())[0]
            if "vote" in item:
                found = item
        except ValueError:
            pass
    if not found:
        raise ValueError("no vote in reply")
    found["vote"] = str(found["vote"]).strip().upper()
    return found

ROLES = ("Trend and market structure", "Support and resistance", "Liquidity and smart money",
         "Candlestick and momentum", "Risk and trade management")

def review(pair, s, bars):
    text = (f"A rule scanner found a short term {s['side']} {s['kind']} setup on {pair}: entry {s['price']}, stop {s['sl']}, target {s['tp']}. "
            f"Market data, candles oldest first: {json.dumps(bars, separators=(',', ':'))}. Look for a clear reason this trade is likely to fail. "
            "Vote WAIT only if it clearly sells into support, buys into resistance or chases a finished move. "
            "This is a short scalp: vote the setup side if it is reasonable, the opposite side only if price is clearly more likely to go that way, WAIT if neither is clear. For a Reversal setup the older trend is expected to be opposite; judge whether the turn is real. "
            'Reply only JSON: {"vote":"BUY|SELL|WAIT","conf":0-100,"reasons":["short English reason"]}')
    def one(job):
        role, st = job
        try:
            f = read_json(ask(*st["use"], f"You are the {role} analyst. " + text))
            if f["vote"] in ("BUY", "SELL", "WAIT"):
                return {"name": st["name"], "role": role, "vote": f["vote"], "conf": max(0, min(100, int(f.get("conf") or 0))),
                        "reasons": [str(r)[:140] for r in (f.get("reasons") or [])][:4]}
        except Exception as e:
            print("review error", st["name"], type(e).__name__, getattr(e, "code", ""), flush=True)
    with ThreadPoolExecutor(10) as pool:
        return [v for v in pool.map(one, zip(ROLES * 3, [x for x in state.values() if x["online"]][:10])) if v]

