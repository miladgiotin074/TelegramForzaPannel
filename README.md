# Forza Telegram Panel

پنل سروری کامل برای مدیریت تعداد زیاد سشن تلگرام، جمع‌آوری کاربر از گروه‌ها، و ادد به گروه مقصد.

- **Telegram engine:** [teleproto](https://docs.teleproto.dev/)
- **Egress:** تمام اتصال‌های MTProto از طریق `socks-bridge` → **Cloudflare Worker** (WS→TCP)
- **Stack:** Next.js + Fastify + Prisma/Postgres + Redis/BullMQ + Docker Compose

## نصب یک‌خطی روی سرور (Ubuntu)

اسکریپت `install-server.sh` خودش Docker، پیش‌نیازها، `.env`، بیلد، اجرای دائمی و systemd را راه می‌اندازد:

```bash
# کلون و نصب خودکار (ریپو خصوصی است؛ روی سرور SSH/HTTPS با دسترسی لازم بزن)
git clone https://github.com/miladgiotin074/TelegramForzaPannel.git
cd TelegramForzaPannel
sudo bash install-server.sh

# اگر کد از قبل روی سرور است:
sudo REPO_URL=https://github.com/miladgiotin074/TelegramForzaPannel.git bash install-server.sh
```

بعد از نصب، پنل روی پورت `3000` و API روی `4000` در دسترس است و با ری‌استارت سرور دوباره بالا می‌آید.

## معماری

```text
Browser → Web(:3000) → API(:4000) → Redis queues
                                   ↘ Session Worker (teleproto)
                                        ↓ SOCKS5
                                   socks-bridge(:1080)
                                        ↓ WSS /apiws?dst=DC_IP
                                   Cloudflare Worker
                                        ↓ TCP :443
                                   Telegram DC
```

## پیش‌نیاز

1. Node.js 20+
2. Docker + Docker Compose
3. اکانت Cloudflare برای دیپلوی Worker
4. `api_id` / `api_hash` از [my.telegram.org](https://my.telegram.org)

## ۱) دیپلوی Cloudflare Worker

```bash
cd workers/cf-tg-tunnel
npm install
npx wrangler login
npx wrangler deploy
```

hostname خروجی را بردار (مثل `forza-tg-tunnel.<account>.workers.dev`) و در `.env` بگذار:

```env
CF_WORKER_HOSTS=forza-tg-tunnel.youraccount.workers.dev
```

اختیاری: در Cloudflare برای Worker یک secret به نام `REQUIRE_TOKEN` بگذار و همان را در `CF_WORKER_TOKEN` ست کن.

## ۲) کانفیگ سرور

```bash
cp .env.example .env
# مقادیر JWT_SECRET، SESSION_ENCRYPTION_KEY، TG_API_ID، TG_API_HASH، CF_WORKER_HOSTS را پر کن
```

`SESSION_ENCRYPTION_KEY` باید دقیقاً ۶۴ کاراکتر hex باشد (۳۲ بایت).

## ۳) اجرا با Docker

```bash
docker compose up -d --build
```

سرویس‌ها:

| سرویس | پورت | نقش |
|------|------|-----|
| web | 3000 | پنل |
| api | 4000 | REST API |
| socks-bridge | 1080 | پروکسی محلی به CF Worker |
| session-worker | - | اجرای scrape/invite |
| postgres | 5432 | دیتابیس |
| redis | 6379 | صف |

ورود پیش‌فرض:

- Email: `admin@forza.local`
- Password: `ChangeMe123!`

(از `.env` قابل تغییر است)

## ۴) اجرای لوکال (بدون Docker برای اپ‌ها)

```bash
docker compose up -d postgres redis
npm install
cp .env.example .env
npm run build -w @forza/shared
npm run db:generate -w @forza/api
npm run db:push -w @forza/api
npm run db:seed -w @forza/api

# ترمینال‌های جدا:
npm run dev:bridge
npm run dev:api
npm run dev:worker
npm run dev:web
```

## جریان کار پنل

1. **CF Workers** → افزودن hostname و تست `/health`
2. **Sessions** → ایمپورت `StringSession` (تکی/گروهی) و Health
3. **جمع‌آوری** → انتخاب گروه سورس و سشن → ذخیره در Targets
4. **ادد به گروه** → انتخاب تارگت‌ها/تگ + سشن‌ها + delay/cap → ساخت کمپین
5. **جاب‌ها** → مانیتور پیشرفت، pause/resume/cancel
6. **محاسبه‌گر ظرفیت** → ETA و تعداد سشن لازم قبل از اجرا

## محاسبات ظرفیت

```text
theoreticalPerDay = min(
  sessions * dailyCap,
  sessions * floor(hoursPerDay * 3600000 / delayMs)
)
expectedSuccessPerDay = theoreticalPerDay * successRate
actionsPerHour = sessions * floor(3600000 / delayMs)
```

در UI دعوت و صفحه Planner این اعداد به‌صورت زنده نشان داده می‌شوند.

## امنیت

- `session string` با AES-256-GCM رمز می‌شود
- socks-bridge فقط مقصدهای DC تلگرام را قبول می‌کند
- CF Worker فقط IPهای allow-list تلگرام را تونل می‌کند
- JWT برای تمام APIهای پنل

## نکات مهم تلگرام

- Privacy بسیاری از کاربران اجازه ادد نمی‌دهد → وضعیت `privacy`
- `FLOOD_WAIT` روی سشن اعمال و جاب auto-pause می‌شود اگر نسبت flood بالا برود
- teleproto داخل Cloudflare Worker اجرا نمی‌شود؛ Worker فقط تونل شبکه است

## ساختار ریپو

```text
apps/web              پنل Next.js
apps/api              Fastify + Prisma
apps/session-worker   teleproto workers
apps/socks-bridge     SOCKS5 → CF Worker
workers/cf-tg-tunnel  سورس Cloudflare Worker
packages/shared       schema/calc/constants
```
