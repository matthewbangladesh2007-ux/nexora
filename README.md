# Nexora version 38

Binary only, 2 minute candles. Only Super setups (75+) exist: they go to the AIs, everything weaker is dropped.
At least 3 AIs must agree and more agree than disagree. Alerts are inside the app only.
AI Zone shows the last 24 hours, live votes, and why any AI is not voting. Keys: see KEYS.md (5 per provider).

1. Upload all files to the root of your GitHub repo (the files inside the zip, not the zip).
2. Render start command: `python server.py`
3. Add keys under Render > Environment.

## How a signal is made
1. Code finds a setup (pullback, breakout or reversal) and gives it a strength; only 75+ is kept.
   Strength is a setup score, not a chance of winning.
2. Every online AI judges it. It is sent only when at least 3 AIs agree with the code AND more agree than disagree.
   Otherwise nothing is shown, notified or counted. AIs never change the direction.
   Each AI must answer UP or DOWN and is not told the code's direction.
3. Binary only: 6 pairs, 2 minute candles, shown about 7 seconds before the candle closes. 15 minute rest on a pair after two losses.

With fewer than 3 AIs answering, there are NO signals. A redeploy or restart on a free host can erase saved history.

## Login
Password-only login, asked again after 24 hours. Set `APP_PASSWORD` in Render → Environment to change the password.
