# সেটআপ (আগে ১-৩, তারপর ফাইল আপলোড)

## ১. ডেটাবেস
1. console.firebase.google.com → Add project।
2. Build → Firestore Database → Create database → **Production mode**।
3. ⚙ Project settings → Service accounts → Generate new private key। একটি JSON ফাইল নামবে।

## ২. Google লগইন
1. console.cloud.google.com → উপরে একই প্রজেক্ট বাছুন।
2. Google Auth Platform → Branding পূরণ করুন, Audience: External, তারপর Publish app।
3. Clients → Create client → Web application।
4. Authorized JavaScript origins: আপনার লিংক, যেমন `https://nexora.onrender.com` (শেষে / নয়)।
5. Client ID কপি করুন।

## ৩. Render → আপনার service → Environment → Add Environment Variable
| নাম | মান |
|---|---|
| ADMIN_EMAIL | আপনার Gmail |
| GOOGLE_CLIENT_ID | ধাপ ২-এর Client ID |
| FIREBASE_SERVICE_ACCOUNT | JSON ফাইল খুলে পুরো লেখা পেস্ট |
| SESSION_SECRET | ৪০+ অক্ষরের এলোমেলো লেখা |
| REFERRAL_LINK | আপনার অ্যাকাউন্ট খোলার লিংক |
| GEMINI_API_KEY_1 … _5 | ৫টি আলাদা ঘরে ৫টি key |

Save করুন। key বা JSON কখনো GitHub-এ দেবেন না।

## ৪. GitHub আপলোড
জিপ খুলুন → repo → Add file → Upload files → **সব ফাইল একবারে** দিন → Commit। আলাদা আলাদা দিতে হলে এই ক্রম:
1. requirements.txt, render.yaml
2. auth.py, login.html, admin.html
3. store.py, ai.py, engine.py, live.py, room.py, council.py, binary.py
4. index.html, styles.css, binary.js, app.js, room.html, dashboard.html
5. README.md, KEYS.md, TUTORIAL.md, .gitignore, logos/readme.txt
6. **সবশেষে server.py**

## ৫. পরীক্ষা
লিংক Chrome-এ খুলুন → আপনার Gmail → ⋮ → Admin panel → কারো Gmail লিখে Submit।
