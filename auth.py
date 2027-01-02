"""Password-only login. A login lasts 24 hours, then the password is asked again."""
import hashlib, hmac, os, re, time, urllib.parse

ROOT = os.path.dirname(os.path.abspath(__file__))
PASSWORD = os.getenv("APP_PASSWORD") or "matthew2007"
KEY = hashlib.sha256(("nexora:" + PASSWORD).encode()).digest()
DAY = 86400
fails = {}  # visitor -> times of wrong passwords


def sign(until):
    return hmac.new(KEY, until.encode(), hashlib.sha256).hexdigest()


def allowed(headers):
    found = re.search(r"(?:^|; )nx=(\d+)\.([0-9a-f]{64})", headers.get("Cookie") or "")
    return bool(found) and int(found[1]) > time.time() and hmac.compare_digest(found[2], sign(found[1]))


def login(handler):
    who = (handler.headers.get("X-Forwarded-For") or handler.client_address[0]).split(",")[-1].strip()
    recent = [t for t in fails.get(who, []) if time.time() - t < 900]
    if len(recent) >= 5:
        return handler.send(429, {"error": "Too many tries. Wait 15 minutes."})
    try:
        size = max(0, min(int(handler.headers.get("Content-Length") or 0), 500))
    except ValueError:
        size = 0
    given = urllib.parse.parse_qs(handler.rfile.read(size).decode("utf-8", "ignore")).get("p", [""])[0]
    if not hmac.compare_digest(given.encode(), PASSWORD.encode()):
        fails[who] = recent + [time.time()]
        return handler.send(403, {"error": "Wrong password"})
    until = str(int(time.time()) + DAY)
    secure = "; Secure" if handler.headers.get("X-Forwarded-Proto") == "https" else ""
    cookie = f"nx={until}.{sign(until)}; Max-Age={DAY}; Path=/; HttpOnly; SameSite=Lax{secure}"
    handler.send(200, {"ok": True}, headers=(("Set-Cookie", cookie),))


def page():
    with open(os.path.join(ROOT, "index.html"), encoding="utf-8") as f:
        logo = re.search(r'<div id="splash"><img src="([^"]+)"', f.read())[1]
    with open(os.path.join(ROOT, "login.html"), encoding="utf-8") as f:
        return f.read().replace("LOGO", logo)
