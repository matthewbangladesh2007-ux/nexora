# API key-এর নাম

Render → আপনার service → Environment → Add Environment Variable। বাম ঘরে নাম, ডান ঘরে key। Save করলে আবার deploy হবে।
যেটা নেই সেটা খালি রাখুন। আসল key কখনো ফাইলে বা GitHub-এ লিখবেন না।
একই account-এর দুটো key সাধারণত একই লিমিট ভাগ করে।

| নাম | কোন AI |
|---|---|
| `GEMINI_API_KEY` | Gemini, Gemma |
| `GEMINI_API_KEY_2` | Gemini, Gemma (বাড়তি) |
| `GROQ_API_KEY` | GPT-OSS, Qwen |
| `GROQ_API_KEY_2` | GPT-OSS, Qwen (বাড়তি) |
| `OPENROUTER_API_KEY` | Gemini, GPT-OSS, DeepSeek, Qwen, Mistral, Nemotron, GLM, Gemma (ফ্রি model থাকলে) |
| `OPENROUTER_API_KEY_2` | উপরেরগুলো (বাড়তি) |
| `NVIDIA_API_KEY` | GPT-OSS, DeepSeek, Qwen, Mistral, Nemotron, GLM, Gemma |
| `NVIDIA_API_KEY_2` | উপরেরগুলো (বাড়তি) |
| `COHERE_API_KEY` | Command |
| `COHERE_API_KEY_2` | Command (বাড়তি) |
| `CLOUDFLARE_API_TOKEN` | GLM |
| `CLOUDFLARE_ACCOUNT_ID` | Cloudflare token-এর সাথে লাগবেই |
| `MISTRAL_API_KEY` | Mistral |
| `DEEPSEEK_API_KEY` | DeepSeek |
| `ANTHROPIC_API_KEY` | Claude |
| `TWELVEDATA_API_KEY` | বাজারের দাম (backup), AI নয় |
