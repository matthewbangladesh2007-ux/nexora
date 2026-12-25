NEXORA

Run locally
  1. Open a terminal in the folder that holds server.py.
  2. Copy .env.example to .env and add your keys.
  3. python server.py   (or python3 server.py)
  4. Open http://127.0.0.1:8000

Deploy on Render
  1. Push these files to a Git repository. Never commit .env or nexora.db.
  2. New > Web Service, pick the repository, runtime Python 3.
  3. Root Directory: blank if the files are at the repo root (else: nexora).
  4. Build Command: pip install -r requirements.txt
  5. Start Command: python server.py
  6. Environment: add your API keys and HOST=0.0.0.0. Do not set PORT.
  Free instances sleep when idle, which stops auto-scanning, and lose the
  SQLite log on restart or redeploy. To keep the log, use a paid instance with
  a persistent disk mounted at /var/data and set DB_PATH=/var/data/nexora.db.

How a scan works
  Fetches 8 pairs, applies the guards, picks the strongest ATR-adjusted
  10-minute move, then asks the council about that one pair.
  Expiry: recent/baseline ATR ratio >=1.5: 2m, >=1.15: 5m, >=0.85: 10m, else 20m.
  CALL or PUT needs 3+ valid votes and a strict majority of them.

API
  GET  /api/status
  POST /api/auto-scan   body: {}
  POST /api/outcome     body: {"id": 1, "outcome": "WIN"}   (WIN, LOSS, SKIP)
  POSTs need Content-Type: application/json.

Models
  Defaults: gemini-flash-latest, gpt-4o-mini, claude-haiku-4-5,
  deepseek-v4-flash, openai/gpt-oss-120b. Override with the *_MODEL variables.
  An older .env still overrides these defaults, so update it.

Database
  A damaged database is renamed with a .corrupt-<time> suffix and recreated.
  An unusable DB_PATH falls back to the system temp folder (see the logs).

Limits
  Each scan uses about 8 Twelve Data credits. Check your plan's per-minute and
  daily limits and raise AUTO_SCAN_INTERVAL_SEC to fit.
  Each scan with a clear pair makes up to 5 paid AI calls.
  There is no login. Anyone with your Render URL can view the log, mark
  outcomes and trigger scans that spend your API credits. Keep the URL private.

Risk
  Signals are untested predictions, not financial advice. Short-expiry trading
  can lose your whole stake. Paper-trade and review results first.
