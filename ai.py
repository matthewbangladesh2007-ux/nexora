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
}
PREFIX = (("sk-or-", "openrouter"), ("gsk_", "groq"), ("nvapi-", "nvidia"), ("AIza", "gemini"), ("AQ.", "gemini"))
NAMED = (("OPENROUTER|OPEN_ROUTER", "openrouter"), ("GROQ", "groq"), ("NVIDIA|(^|_)NIM(_|$)", "nvidia"),
         ("CLOUDFLARE|(^|_)CF(_|$)", "cloudflare"), ("COHERE|COMMAND|^CO_API", "cohere"),
         ("GEMINI|GOOGLE|GEMMA", "gemini"), ("DEEPSEEK", "deepseek"), ("MISTRAL", "mistral"))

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

PROVIDERS = find_keys()  # provider: [keys]
# AI: (word in model id, providers in order of preference)
AIS = {"Gemini": ("gemini", "gemini openrouter"), "GPT-OSS": ("gpt-oss", "groq openrouter nvidia"),
       "DeepSeek": ("deepseek", "deepseek openrouter nvidia"), "Qwen": ("qwen", "groq openrouter nvidia"),
       "Llama": ("llama", "cloudflare groq nvidia openrouter"), "Mistral": ("mistral", "mistral openrouter nvidia"),
       "Nemotron": ("nemotron", "nvidia openrouter"), "Command": ("command", "cohere"),
       "GLM": ("glm", "cloudflare openrouter nvidia"), "Gemma": ("gemma", "gemini openrouter nvidia")}
DEFAULT = {("cloudflare", "Llama"): "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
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

def ask(provider, model, key, text):
    d = http(provider, key, "/chat/completions", {"model": model, "max_tokens": 2000, "messages": [{"role": "user", "content": text}]})
    return d["choices"][0]["message"].get("content") or ""

def check(name):
    s, reasons = state[name], []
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
            except Exception as e:
                why = f"{type(e).__name__} {getattr(e, 'code', '')}".strip()
            reasons.append(f"{provider}: {why}")
    s.update(online=False, use=None, why="; ".join(reasons) or "No API key found")

def check_forever():
    while True:
        listed.clear()
        with ThreadPoolExecutor(5) as pool:
            list(pool.map(check, AIS))
        print("AI:", {n: s["why"] for n, s in state.items()}, flush=True)
        time.sleep(int(env("AI_CHECK_SECONDS") or 3600))

def status():
    return [{k: s[k] for k in ("name", "online", "why")} for s in state.values()]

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

def analyze(pair, price, bars):
    """Each online AI studies the candles itself. bars: {timeframe: [[high, low, close]]}"""
    text = (f"Analyse {pair}, price {price}, for a 1-minute entry. Market study with indicators, today, week and month (candles oldest first): {json.dumps(bars)}. "
            "Check higher timeframe trend, structure, support and resistance, session, momentum and candle patterns. Enter only at a good location such as a pullback or confirmed breakout, never after a stretched move. Trade only a clear setup, otherwise WAIT. sl: beyond real structure. tp: a little BEFORE the next support/resistance "
            "or round level so price can reach it. Reward must be at least 1.5 x risk. Reply only JSON: "
            '{"vote":"BUY|SELL|WAIT","conf":0-100,"sl":number,"tp":number,"reasons":["short English reason","..."]}')
    def one(s):
        try:
            raw = ask(*s["use"], text)
            f = json.loads(raw[raw.index("{"):raw.rindex("}") + 1])
            if f["vote"] not in ("BUY", "SELL", "WAIT"):
                return None
            return {"name": s["name"], "vote": f["vote"], "conf": max(0, min(100, int(f.get("conf") or 0))),
                    "sl": float(f.get("sl") or 0), "tp": float(f.get("tp") or 0),
                    "reasons": [str(r)[:140] for r in (f.get("reasons") or [])][:4]}
        except Exception as e:
            print("analysis error", s["name"], type(e).__name__, flush=True)
    with ThreadPoolExecutor(10) as pool:
        return [v for v in pool.map(one, [s for s in state.values() if s["online"]]) if v]
