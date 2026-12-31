"""Google sign-in, allowed users (Firestore) and the admin actions."""
import base64, hashlib, hmac, json, os, re, threading, time, urllib.parse

ADMIN = os.getenv("ADMIN_EMAIL", "").strip().lower()
CLIENT = os.getenv("GOOGLE_CLIENT_ID", "").strip()
SECRET = os.getenv("SESSION_SECRET", "").strip().encode() or os.urandom(32)
TELEGRAM = "https://t.me/nexoraforbinary"
REFERRAL = os.getenv("REFERRAL_LINK", "").strip()
users, seen, lock = {}, {}, threading.Lock()  # email -> expiry time
_db = None


def db():
    global _db
    if not _db:
        from google.oauth2 import service_account
        from google.auth.transport.requests import AuthorizedSession
        info = json.loads(os.environ["FIREBASE_SERVICE_ACCOUNT"])
        cred = service_account.Credentials.from_service_account_info(info, scopes=["https://www.googleapis.com/auth/datastore"])
        _db = AuthorizedSession(cred), f"https://firestore.googleapis.com/v1/projects/{info['project_id']}/databases/(default)/documents/users"
    return _db


def load():
    session, url = db()
    found, page = {}, ""
    while True:
        r = session.get(url, params={"pageSize": 300, "pageToken": page}, timeout=20)
        r.raise_for_status()
        data = r.json()
        for d in data.get("documents", []):
            found[d["name"].rsplit("/", 1)[1]] = int(d["fields"]["until"]["integerValue"])
        page = data.get("nextPageToken", "")
        if not page:
            break
    with lock:
        users.clear()
        users.update(found)


def keep_loaded():
    while True:
        try:
            load()
            time.sleep(600)
        except Exception as error:
            print("user list not loaded", type(error).__name__, flush=True)
            time.sleep(30)


def change(email, action):
    """add / extend: 30 more days. delete: access ends at once. Saved before it counts."""
    email = str(email).strip().lower()
    if not re.fullmatch(r"[a-z0-9._+-]+@[a-z0-9.-]+\.[a-z]{2,}", email):
        raise ValueError("Wrong email address")
    session, url = db()
    url += "/" + urllib.parse.quote(email, safe="@")
    if action == "delete":
        session.delete(url, timeout=20).raise_for_status()
        with lock:
            users.pop(email, None)
    elif action in ("add", "extend"):
        until = int(max(time.time(), users.get(email, 0)) + 30 * 86400)
        session.patch(url, json={"fields": {"until": {"integerValue": str(until)}}}, timeout=20).raise_for_status()
        with lock:
            users[email] = until
    else:
        raise ValueError("Unknown action")


def allowed(email):
    return bool(email) and (email == ADMIN or users.get(email, 0) > time.time())


def sign(email):
    body = base64.urlsafe_b64encode(f"{email}|{int(time.time()) + 30 * 86400}".encode()).decode()
    return body + "." + hmac.new(SECRET, body.encode(), hashlib.sha256).hexdigest()


def who(cookie_header):
    """The signed-in email if it still has access, else ''. Checked on every request."""
    found = re.search(r"(?:^|;\s*)nx=([\w=-]+)\.([0-9a-f]{64})", cookie_header or "")
    if not found or not hmac.compare_digest(hmac.new(SECRET, found[1].encode(), hashlib.sha256).hexdigest(), found[2]):
        return ""
    email, until = base64.urlsafe_b64decode(found[1]).decode().split("|")
    if int(until) < time.time() or not allowed(email):
        return ""
    seen[email] = time.time()
    return email


def google_email(credential):
    from google.oauth2 import id_token
    from google.auth.transport.requests import Request
    info = id_token.verify_oauth2_token(credential, Request(), CLIENT)
    if not info.get("email_verified"):
        raise ValueError("Email not verified")
    return info["email"].lower()


def overview():
    now = time.time()
    with lock:
        rows = [{"email": e, "until": u, "online": now - seen.get(e, 0) < 60} for e, u in sorted(users.items(), key=lambda x: x[1])]
    return {"now": now, "users": rows}
