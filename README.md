# 3M Command Terminal
Owner / Developer: **MATTHEW**

View-only 3-minute analysis terminal for normal markets. No trade execution, no OTC markets, no projected candles, and not financial advice.

## Run locally
Python 3.9+ standard library only (no `pip install`, no build step). Keep all five files in one folder:
`index.html`, `styles.css`, `app.js`, `server.py`, `README.md`.

```bash
export TWELVEDATA_API_KEY=...
export ANTHROPIC_API_KEY=...
export ANTHROPIC_MODEL=...
python server.py
