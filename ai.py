"""Real AI voting. Keys come only from environment variables."""
import json, os, re, time, urllib.request, urllib.error
from concurrent.futures import ThreadPoolExecutor, wait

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

last = {"forex": None, "binary": None}  # newest real vote count

def count(votes):
    up = sum(v["vote"] in ("UP", "BUY") for v in votes)
    down = sum(v["vote"] in ("DOWN", "SELL") for v in votes)
    return up, down, len(votes) - up - down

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
    with urllib.request.urlopen(req, timeout=45) as r:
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
        for key in PROVIDERS[provider][:1]:  # one key only, no switching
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

RULES = ("Rules: follow the higher timeframe trend unless a reversal is clearly confirmed; do not buy into resistance or sell into support; "
         "do not chase a finished move; if the evidence is mixed, do not pick a side. Name the indicator or price level behind your decision. ")

def indicators(c, p=None):
    """EMA, RSI, MACD, ATR, support and resistance from the candles given."""
    close = [k["close"] for k in c]
    def ema(n):
        e = close[0]
        for y in close:
            e += (y - e) * 2 / (n + 1)
        return e
    fast, slow, _, period, _, bb, dev = p or (20, 50, 20, 14, 70, 20, 2)
    moves = [b - a for a, b in zip(close, close[1:])][-period:]
    last = close[-bb:]
    mean = sum(last) / len(last)
    width = dev * (sum((y - mean) ** 2 for y in last) / len(last)) ** 0.5
    total = sum(map(abs, moves))
    return {f"ema{fast}": round(ema(fast), 5), f"ema{slow}": round(ema(slow), 5), "bollinger": [round(mean - width, 5), round(mean + width, 5)], f"rsi{period}": round(100 * sum(m for m in moves if m > 0) / total) if total else 50,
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

pool = ThreadPoolExecutor(200)
MIN_YES = 3  # never fewer supporting AIs than this

def confidence(value):
    try:
        number = float(str(value).strip().rstrip("%"))
        return max(0, min(100, int(number * 100 if 0 < number < 1 else number)))
    except (ValueError, OverflowError):
        return 0

def poll(text, seconds):
    """Every online AI at once, one round. Late or broken answers are not counted."""
    begin = time.time()
    def one(st):
        f = read_json(ask(*st["use"], text))
        return {"name": st["name"], "vote": f["vote"], "conf": confidence(f.get("conf")),
                "reasons": [str(f.get("reason", ""))[:140]], "secs": round(time.time() - begin, 1)}
    online = [s for s in list(state.values()) if s["online"]]
    jobs = [pool.submit(one, s) for s in online]
    done, _ = wait(jobs, timeout=max(0, seconds))
    return [j.result() for j in done if not j.exception() and j.result()["vote"] in ("UP", "DOWN", "BUY", "SELL", "WAIT", "HOLD", "SKIP")], len(online)

_tested = [0, None]

def selftest():
    """One real question to every connected AI, with the real keys. At most once a minute."""
    if _tested[1] and time.time() - _tested[0] < 60:
        return _tested[1]
    votes, connected = poll('Test only. Reply only JSON: {"vote":"WAIT","conf":50,"reason":"test"}', 30)
    answered = {v["name"] for v in votes}
    _tested[:] = time.time(), {
        "result": "OK: signals are possible" if len(answered) >= MIN_YES and len(answered) * 2 > connected
                  else "NOT OK: too few AIs answered, so no signal can appear now",
        "connected": connected, "answered": len(answered),
        "needed_to_agree": max(MIN_YES, connected // 2 + 1),
        "ai": [{"name": s["name"], "status": "answered" if s["name"] in answered else
                "connected, no usable reply" if s["online"] else "not connected", "detail": s["why"]} for s in state.values()]}
    return _tested[1]

def agrees(votes, side, connected):
    """At least MIN_YES AIs AND more than half of all connected AIs must back the code.
    No reply, WAIT, HOLD, SKIP or the opposite side all count as not backing it."""
    yes = sum(v["vote"] == side for v in votes)
    return yes >= MIN_YES and yes * 2 > connected
