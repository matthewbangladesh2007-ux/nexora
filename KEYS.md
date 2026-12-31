# API key-এর নাম (প্রতিটার ৫টা করে)

Render → আপনার service → Environment → Add Environment Variable। বাম ঘরে নাম, ডান ঘরে key।
যেটা নেই সেটা খালি রাখুন। আসল key কখনো ফাইলে বা GitHub-এ লিখবেন না।
একটায় সমস্যা হলে app নিজে পরেরটা ব্যবহার করে।
**একই account/project-এর key-গুলো সাধারণত একই লিমিট ভাগ করে।**

| AI | নাম |
|---|---|
| Gemini, Gemma | `GEMINI_API_KEY_1` `GEMINI_API_KEY_2` `GEMINI_API_KEY_3` `GEMINI_API_KEY_4` `GEMINI_API_KEY_5` |
| GPT-OSS, Qwen | `GROQ_API_KEY_1` `GROQ_API_KEY_2` `GROQ_API_KEY_3` `GROQ_API_KEY_4` `GROQ_API_KEY_5` |
| অনেক AI-এর backup (ফ্রি model) | `OPENROUTER_API_KEY_1` `OPENROUTER_API_KEY_2` `OPENROUTER_API_KEY_3` `OPENROUTER_API_KEY_4` `OPENROUTER_API_KEY_5` |
| অনেক AI-এর backup | `NVIDIA_API_KEY_1` `NVIDIA_API_KEY_2` `NVIDIA_API_KEY_3` `NVIDIA_API_KEY_4` `NVIDIA_API_KEY_5` |
| Command | `COHERE_API_KEY_1` `COHERE_API_KEY_2` `COHERE_API_KEY_3` `COHERE_API_KEY_4` `COHERE_API_KEY_5` |
| GLM | `CLOUDFLARE_API_TOKEN_1` `CLOUDFLARE_API_TOKEN_2` `CLOUDFLARE_API_TOKEN_3` `CLOUDFLARE_API_TOKEN_4` `CLOUDFLARE_API_TOKEN_5` |
| Mistral | `MISTRAL_API_KEY_1` `MISTRAL_API_KEY_2` `MISTRAL_API_KEY_3` `MISTRAL_API_KEY_4` `MISTRAL_API_KEY_5` |
| DeepSeek | `DEEPSEEK_API_KEY_1` `DEEPSEEK_API_KEY_2` `DEEPSEEK_API_KEY_3` `DEEPSEEK_API_KEY_4` `DEEPSEEK_API_KEY_5` |
| Claude | `ANTHROPIC_API_KEY_1` `ANTHROPIC_API_KEY_2` `ANTHROPIC_API_KEY_3` `ANTHROPIC_API_KEY_4` `ANTHROPIC_API_KEY_5` |

Cloudflare-এর জন্য `CLOUDFLARE_ACCOUNT_ID`-ও লাগবে (সব token ওই একই account-এর হতে হবে)।
বাজারের দামের backup: `TWELVEDATA_API_KEY`।
