# Nexora v35

Signal filter: `MIN_STRENGTH` (default 52; set 50 for the old frequency, 55 for stricter).

Check `/status`: `feed` and `pairs` (price health), each AI's `state` (ready, limited, auth, credit, slow, no_key, offline), and `scan` / `binary` (why no signal).
Optional: `AI_TIMEOUT_<PROVIDER>` (seconds), `TWELVE_DAILY_LIMIT` (default 750).
Saved history lives on the server disk; Render free erases it on redeploy or restart.

1. Upload all files to the root of your GitHub repo (the files inside the zip, not the zip).
2. Render start command: `python server.py`
3. Add keys under Render > Environment.

## Key names
| AI | Name to use | Also accepted |
|---|---|---|
| Claude | ANTHROPIC_API_KEY | CLAUDE_API_KEY |
| Gemini, Gemma | GEMINI_API_KEY | GOOGLE_API_KEY, GEMMA_API_KEY |
| GPT-OSS, Qwen | GROQ_API_KEY | GROQ_KEY |
| DeepSeek | DEEPSEEK_API_KEY | OpenRouter or NVIDIA key |
| Mistral | MISTRAL_API_KEY | OpenRouter or NVIDIA key |
| Nemotron | NVIDIA_API_KEY | NIM_API_KEY, OpenRouter key |
| Command | COHERE_API_KEY | CO_API_KEY, COMMAND_API_KEY |
| GLM | OPENROUTER_API_KEY | NVIDIA key, or Cloudflare |
| Cloudflare (GLM) | CLOUDFLARE_API_TOKEN + CLOUDFLARE_ACCOUNT_ID | CF_API_TOKEN, CF_ACCOUNT_ID |
| Market data backup | TWELVEDATA_API_KEY | any name containing TWELVE |

A second key for one provider can use any similar name, for example GEMINI_API_KEY_2. It is tried if the first fails.
Keys starting with sk-or-, gsk_, nvapi-, AIza or AQ. are recognised from the value, whatever provider the name says.

Why an AI gives no vote: see "AI status" at the bottom of the Home page, or open /status.
This is version 27: the version number is shown above "Why no signal".
Choose a model yourself: MODEL_GEMINI, MODEL_GPT_OSS and so on.
Live prices: forex and gold from Deriv, Bitcoin from Binance. Free Render sleeps: ping /health every 10 minutes.

## How a signal is made
1. Code finds a setup (pullback, breakout or reversal) and gives it a strength: Normal 50-63, Medium 64-74, Super 75+.
   Strength is a setup score, not a chance of winning.
2. Every online AI judges it. It is sent only when at least 3 AIs agree with the code AND more agree than disagree.
   Otherwise nothing is shown, notified or counted. AIs never change the direction.
   Each AI must answer UP or DOWN and is not told the code's direction. Forex results include a typical spread.
3. Forex: M1, M2, M3, M5 on all 8 pairs, one running trade per pair. 15 minute rest after two losses.
4. Binary: 6 pairs. Shown with about 8s left (M1), 12s (M2, M3), 17s (M5 and longer); the app refreshes every 2 seconds.

Every AI is asked often (several times a minute), so free API limits can run out. With fewer than 3 AIs answering, there are NO signals.

## Forex target
Green zone: 1:3 target. Red zone: stop. Touching 1:1 before the stop counts as Profit (+1R); tracking continues to 1:3.
The zones stay on the chart only while a trade is running. Open a finished trade from History to see them again.
Saved results live in signals.json and binary.json; a redeploy or restart on a free host can erase them.
