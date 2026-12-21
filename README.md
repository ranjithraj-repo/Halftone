# Halftoned.in — Architecture, Branches & Database Guide

Node.js (`>=22`, ESM) + Express 5 storefront, Storefront Editor, Order Management System (OMS), and CRM for **Halftoned.in** (Umamaheswari Prints, Chennai).

---

## 0. Simple Guide — How Code and Data Move (read this first)

There are **3 places** the website runs. Each one keeps **its own data** (products, prices, blogs, banners).

| Place | Address | Its data | Can I edit products here? |
| :--- | :--- | :--- | :--- |
| **My computer (Local)** | `http://localhost:3000` | Saved only on my computer (`.local-data/` folder) | Yes, but **only for testing**. It never leaves my computer. |
| **Staging** | `https://staging.halftoned.in` | Staging's own data. **This is the real "master copy" of products & prices.** | **Yes. Make all real edits here.** |
| **Live** | `https://halftoned.in` | Copied from Staging when I publish. Orders & customers are stored here. | **No.** The Live Editor is locked. |

### The two rules
1. **Code** travels: My computer → Staging → Live.
2. **Data** travels only: Staging → Live. Data on my computer **never** goes anywhere.

### Example: price of "Product A"
| What I do | Computer | Staging | Live |
| :--- | :--- | :--- | :--- |
| Set price to 500 on my computer | 500 | (unchanged) | (unchanged) |
| Push code from VS Code to Staging | 500 | (unchanged) | (unchanged) |
| Set price to 600 in the Staging Editor | 500 | **600** | (unchanged) |
| Merge `stag` → `master` on GitHub | 500 | 600 | **600** |
| Change Staging to 700, merge again | 500 | 700 | **700** |
| Push more code from my computer | 500 | 700 *(stays)* | 700 *(stays)* |

### My everyday steps
- **Changing code (VS Code):**
  1. In the Source Control panel, click **Pull** first (`git pull origin stag`). This brings down the price/blog changes saved from Staging.
  2. Commit my code, then click **Push** (`git push origin stag`). Staging updates its code; its data stays as it was.
- **Changing products, prices or blogs:** open the Staging Editor, edit, then click **Publish**. Staging saves the change *and* records it on GitHub (`stag` branch) automatically.
- **Publishing to Live:** on GitHub, open a **Pull Request from `stag` into `master`**, check it, click **Merge**. Live updates by itself in a few minutes.

### If something looks wrong
- **VS Code says "Commit blocked! Staged files include catalog/upload data":** I accidentally changed data files on my computer. Don't force it. Ask for help, or undo those file changes.
- **I edited Staging but nothing new appears on GitHub `stag`:** the `GITHUB_TOKEN` on the Staging app in Hostinger is missing or expired. Make a new one and paste it there.
- **Live didn't change after merging:** wait a few minutes for Hostinger to deploy, then refresh.

### Settings that make this work (Hostinger → Node.js app → Environment variables)
| App | Must have | Must NOT have |
| :--- | :--- | :--- |
| Staging | `SITE_ROLE=staging`, `GITHUB_TOKEN`, `GITHUB_REPO=ranjithraj-repo/Halftone`, `GITHUB_BRANCH=stag`, `ADMIN_PASSWORD` | The Live database (`u799023156_halftoned`) |
| Live | `SITE_ROLE=live`, Live database settings (`DB_*` or `DATABASE_URL`), `ADMIN_PASSWORD` | `GITHUB_TOKEN` |
| My computer | Nothing special. It is detected as "local" automatically. | — |

> **Checked on 2026-12-21:** A price edited in the Staging Editor (Weekly Desk Calendar → ₹98) was auto-saved to `stag`, merged to `master` (PR #11), and showed ₹98 on both Staging and Live. My computer kept its own separate test value.

---

## 1. Environments & Git Branch Map (`stag`, `master`, `main`)

```mermaid
flowchart LR
  Local["Local Dev (d:/Halftone) - .local-data/ (gitignored)"]
  StagBranch["Git branch: stag (code + Git-tracked data/store-data.json)"]
  MasterBranch["Git branch: master (production)"]
  StagingSite["Staging: staging.halftoned.in (Single Source of Truth for Data)"]
  LiveSite["Live: halftoned.in (MySQL orders/CRM + Git catalog sync)"]

  Local -- "feature code only (git push origin stag)" --> StagBranch
  StagingSite -- "Editor Publish -> GitHub API commit" --> StagBranch
  StagBranch -- "auto-deploy" --> StagingSite
  StagBranch -- "GitHub PR merge (stag to master)" --> MasterBranch
  MasterBranch -- "auto-deploy -> syncs data/store-data.json" --> LiveSite
```

| Branch / Env | Purpose | Current State / Hostinger Mapping | Storage Used |
| :--- | :--- | :--- | :--- |
| **Local (`d:\Halftone`)** | Local code, UI & sandbox testing (`npm run dev` / `npm start`) | `http://localhost:3000` (`SITE_ROLE=local` automatic) | **`.local-data/`** *(gitignored — test products like "Notebook" stay local only)* |
| **`stag`** (`origin/stag`) | Staging / **single source of truth for live catalog & blog data** | Deploys to `https://staging.halftoned.in` (`SITE_ROLE=staging`, `GITHUB_TOKEN` set) | Git-tracked `data/store-data.json` + `data/uploads/` (Editor auto-commits changes directly to `stag`) |
| **`master`** (`origin/master`) | Production branch (default `HEAD` on GitHub) | Deploys to `https://halftoned.in` (`SITE_ROLE=live`, read-only catalog) | Hostinger MySQL `u799023156_halftoned`: **catalog/blogs sync from `master`'s `data/store-data.json` on deploy**, while orders, CRM & staging stay preserved in MySQL |
| **`main`** (`origin/main`) | Legacy leftover branch (from PR #2) | Do **not** use for new work; keep workflow on `stag` -> `master` | — |

---

## 2. Which Environment Has the Live Database & Does Updating Local/Staging Affect Live?

### Where the Live Database Lives
The live database is Hostinger MySQL **`u799023156_halftoned`** (`127.0.0.1:3306` from inside Hostinger apps).  
When DB env vars (`DATABASE_URL` or `DB_HOST` + `DB_USER` + `DB_NAME`) are set, [services/db.js](services/db.js) stores all runtime data in three InnoDB tables:

| MySQL Table | Contents | Local JSON/File Fallback (when DB env vars are missing) |
| :--- | :--- | :--- |
| `ht_kv` (`k = 'store_data'`) | Storefront catalog, prices, variants, banners, settings, coupons, policies | `data/store-data.json` |
| `ht_kv` (`k = 'crm_data'`) | CRM customer records & newsletter campaign logs | `data/crm.json` *(gitignored)* |
| `ht_kv` (`k = 'oms_staging'`) | Pressroom staging batches | `data/oms-staging.json` *(gitignored)* |
| `ht_orders` | All customer & manual OMS orders | `data/orders/*.json` *(gitignored)* |
| `ht_uploads` | Product/editor uploaded images served via `/uploads/:filename` | `data/uploads/*` |

> **Important:** If MySQL env vars are removed or missing in Hostinger **Environment variables**, the app does **not** connect to `u799023156_halftoned`—it automatically falls back to the static `data/store-data.json` bundled in the Git build and disables Admin/Editor (`ADMIN_PASSWORD` missing).

### Impact Matrix — "If I Change Something Here, Does Live Change?"

| What You Update | Where You Update It | Reflects on Staging / Live? |
| :--- | :--- | :--- |
| **Catalog / Blogs / Banners** in Local Editor (`localhost:3000`) | Saved inside **`.local-data/`** *(gitignored)* | **No** — stays strictly local; `git push origin stag` never pushes local data |
| **Code** (`server.js`, `views/`, `public/`) | Local `d:\Halftone` -> pushed to `stag` | Updates `staging.halftoned.in` **without overwriting `data/store-data.json`** |
| **Catalog / Blogs / Banners** in Staging Editor (`staging.halftoned.in`) | Committed automatically to Git branch `stag` (`data/store-data.json` + `data/uploads/`) when `GITHUB_TOKEN` is set | Updates `staging.halftoned.in` immediately; **does not touch live until `stag` is merged into `master`** |
| **GitHub PR Merge (`stag` -> `master`)** | GitHub -> Hostinger auto-deploys `halftoned.in` | **Yes** — with `SITE_ROLE=live`, `halftoned.in` syncs `ht_kv.store_data` & new `data/uploads/*` from `master`'s `data/store-data.json` while keeping Orders & CRM untouched in MySQL |
| **Live Editor** (`halftoned.in/h-...`) | Blocked (`403`, read-only UI banner) when `SITE_ROLE=live` | Ensures Staging -> Git -> Live remains the single source of truth |
| **Orders / Customers** via checkout, OMS, or CRM | Live (`https://halftoned.in`) | Saved directly in Live MySQL (`ht_orders` and `ht_kv.crm_data`), preserved across every deploy |

### Syncing Data Locally (Optional Read-Only Snapshot)
- **Staging -> Local `.local-data/`:** `npm run pull-staging`
- **Live -> Local `.local-data/`:** `npm run pull-live`
  *(Both write only into gitignored `.local-data/` so local testing stays fresh without dirtying Git `data/`.)*
- **Sync Staging into Git `data/store-data.json` manually (if needed):** `npm run seed:staging` *(or `node scripts/pull-live.mjs --seed` for Live; requires `ALLOW_DATA_COMMIT=1` to bypass `.githooks/pre-commit`).*
- **Local Pre-Commit Guard (`.githooks/pre-commit`):** Run `npm run hooks:install` once per clone so local commits touching `data/store-data.json` or `data/uploads/` are automatically blocked unless `ALLOW_DATA_COMMIT=1` is set.

---

## 3. Application Architecture

```mermaid
flowchart TD
  Client["Browser (Storefront / Editor / OMS / CRM)"]
  Server["server.js (Express 5 + Helmet CSP + Compression)"]
  Static["Static Assets: public/ + /uploads (disk to MySQL ht_uploads)"]
  Routes["routes/: legacy.js, webhooks.js, admin.js, api.js, pages.js"]
  Middleware["middleware/: adminAuth, rateLimits, maintenance, validate, errors"]
  Controllers["controllers/: page, admin, order, oms, crm, quote, tracking, newsletter, webhook"]
  Services["services/: db, storeData, orderStore, crmStore, stagingStore, razorpay, shiprocket, mailer, pdf"]
  MySQL["Hostinger MySQL u799023156_halftoned (ht_kv, ht_orders, ht_uploads)"]
  Disk["Local Fallback data/ (store-data.json, crm.json, oms-staging.json, orders/, uploads/)"]

  Client --> Server
  Server --> Static
  Server --> Routes
  Routes --> Middleware --> Controllers --> Services
  Services -- "DATABASE_URL / DB_* configured" --> MySQL
  Services -- "No DB env vars" --> Disk
```

### How Client Rendering Works
1. [controllers/pageController.js](controllers/pageController.js) reads store data via `getStoreData()` (`services/storeData.js`, cached 15s in memory in MySQL mode), strips sensitive fields (`costPrice`, `coupons`, `orderNotifyEmail`) for public pages via `sanitizePublicStoreData()`, and embeds it into `<script type="application/json" id="halftoned-store-data">` in [views/partials/scripts.ejs](views/partials/scripts.ejs).
2. [services/assetVersion.js](services/assetVersion.js) appends a SHA-1 content hash (`?v=xxxxxxxx`) to every CSS/JS asset under `public/`.
3. Client scripts load in order:
   - [public/js/store-core.js](public/js/store-core.js): parses `#halftoned-store-data`, checks `localStorage` draft key `halftoned_store_data_v1` (clears draft automatically if server `_savedAt` is newer), exposes `window.HalftonedStore`.
   - [public/js/app.js](public/js/app.js): renders announcement bar, header, product grid, product modal, cart/checkout, policies, and dismisses `#page-loader` (`is-done`). **Any parse/runtime error before line ~3890 leaves `#page-loader` stuck visible.**
   - Page-specific scripts: [public/js/explainer.js](public/js/explainer.js) (`/`), [public/js/about.js](public/js/about.js) (`/about`), [public/js/editor.js](public/js/editor.js), [public/js/oms.js](public/js/oms.js), [public/js/crm.js](public/js/crm.js).

---

## 4. Repository Directory Structure

```text
Halftone/
├── server.js                    # Express 5 app entry point, Helmet CSP, static + /uploads DB fallback, DB startup
├── package.json                 # ESM config, Node >=22, scripts: start, dev, pull-live
├── .env                         # Local-only env overrides (gitignored; server env vars take precedence)
├── config/
│   └── env.js                   # Parses DB, Admin paths, Razorpay, SMTP, Shiprocket, WhatsApp/Twilio env vars
├── routes/
│   ├── pages.js                 # SSR views: /, /shop, /about + admin pages & print/invoice routes
│   ├── api.js                   # Public JSON/multipart API: /api/coupons/validate, /quote, /orders/*, /newsletter
│   ├── admin.js                 # Basic-auth protected /api/admin/* (store-data, sync, uploads, oms, crm)
│   ├── webhooks.js              # /api/webhooks/razorpay (raw body HMAC verification)
│   └── legacy.js                # 301 redirects from *.html and compatibility handlers for old *.php API URLs
├── middleware/
│   ├── adminAuth.js             # HTTP Basic auth using timing-safe SHA-256 compare; returns 503 if ADMIN_PASSWORD unset
│   ├── maintenance.js           # Blocks checkout endpoints with 503 when settings.maintenanceMode is true
│   ├── rateLimits.js            # express-rate-limit for orders (30/15m), tracking (60/15m), admin failures (20/15m)
│   ├── validate.js              # Zod request validation wrapper
│   └── errors.js                # 404 & JSON/HTML error handlers (renders views/errors/404.ejs & 500.ejs)
├── schemas/
│   ├── storeData.js             # Zod validation for PUT /api/admin/store-data & snapshot imports
│   ├── order.js                 # Zod validation for checkout, payment verify, coupons, newsletter
│   └── adminTools.js            # Zod validation for OMS manual orders, staging batches, CRM & campaigns
├── controllers/
│   ├── pageController.js        # Renders public & admin EJS pages with embedded storeDataJson
│   ├── adminController.js       # Publish store data, full JSON snapshot export/import, image uploads
│   ├── orderController.js       # Coupon validation, server-side pricing/draft, Razorpay & QA checkout, verification
│   ├── omsController.js         # OMS CRUD, pressroom staging batches, Shiprocket push, PDF invoices & print sheets
│   ├── crmController.js         # CRM overview, sync from orders, customer CRUD, newsletter campaigns
│   ├── quoteController.js       # Bulk/custom quote requests with optional image attachment -> email
│   ├── trackingController.js    # Public order lookup + live Shiprocket shipment tracking sync
│   ├── newsletterController.js  # Newsletter email signup -> CRM subscriber
│   └── webhookController.js     # Razorpay payment.captured / order.paid webhook handler
├── services/
│   ├── db.js                    # MySQL pool, schema auto-create (ht_kv, ht_orders, ht_uploads), one-time seed
│   ├── storeData.js             # Store catalog read/write with 15s DB cache + safe JSON embedding
│   ├── orderStore.js            # Order persistence (MySQL or data/orders/*.json + orders.csv)
│   ├── crmStore.js              # Customer & campaign persistence (MySQL or data/crm.json)
│   ├── stagingStore.js          # Pressroom batch persistence (MySQL or data/oms-staging.json)
│   ├── stagingAggregator.js     # FIFO order item allocation & pressroom summary builder
│   ├── catalogHelpers.js        # Variant availability & tiered bulk discount calculation
│   ├── couponService.js         # Server-side coupon validation & discount calculation
│   ├── orderProcessing.js       # Finalizes paid/QA orders (CRM upsert, emails, SMS/WhatsApp, Shiprocket)
│   ├── orderDocuments.js        # Printable HTML packing slips / invoices & PDFKit A4 invoice buffer
│   ├── razorpay.js              # Razorpay order API & HMAC signature verification
│   ├── shiprocket.js            # Shiprocket auth, shipment creation, and tracking API
│   ├── mailer.js                # Nodemailer SMTP emails (order confirmation, PDF invoice, quote, campaigns)
│   ├── textNotifier.js          # Optional WhatsApp Cloud API / Twilio / webhook order notifications
│   ├── imageSignatures.js       # Magic-byte validation for JPG, PNG, WebP, AVIF, GIF uploads
│   ├── assetVersion.js          # Content-hash cache busting (?v=xxxxxxxx) for /public assets
│   └── fsUtil.js                # Atomic file writes, JSON reader, httpError helper
├── views/
│   ├── pages/                   # home.ejs, shop.ejs, about.ejs, editor.ejs, oms.ejs, crm.ejs
│   ├── partials/                # head.ejs, page-loader.ejs, site-header.ejs, site-footer.ejs, scripts.ejs
│   └── errors/                  # 404.ejs, 500.ejs
├── public/
│   ├── css/                     # styles.css, about.css, admin-suite.css, editor.css, mobile-home.css
│   ├── js/                      # store-core.js, app.js, explainer.js, about.js, mobile-home.js, editor.js, oms.js, oms-print.js, crm.js
│   └── images/                  # logo.svg, favicon.svg
├── scripts/
│   └── pull-live.mjs            # CLI script (`npm run pull-live`) to pull live snapshot into local data/
├── data/
│   ├── store-data.json          # Seed/local storefront data
│   ├── orders/                  # Local order JSONs & orders.csv (gitignored)
│   └── uploads/                 # Local image uploads
└── docs/                        # ABOUT_US.md, STORYBOARD_SCREEN_PRINTING.md
```

---

## 5. Routes & Admin URLs

- **Public Storefront:** `/`, `/shop`, `/about` (plus 301 redirects from `/index.html`, `/shop.html`, `/about.html`)
- **Admin Portals (HTTP Basic Auth; defaults in `config/env.js`, overridable via env):**
  - Storefront Editor: `/h-bb34a42b21d6abe0` (`ADMIN_EDITOR_PATH`)
  - OMS: `/h-c18e00da70e68ba3` (`ADMIN_OMS_PATH`), `/<oms>/print`, `/<oms>/print-staging`, `/<oms>/invoice/:receipt`
  - CRM: `/h-e2db7e97106e0077` (`ADMIN_CRM_PATH`)
- **Public API (`/api`):** `POST /coupons/validate`, `POST /newsletter`, `POST /quote`, `POST /orders`, `POST /orders/qa`, `POST /orders/verify`, `GET|POST /orders/track`
- **Webhooks:** `POST /api/webhooks/razorpay` (and legacy `/api/webhook.php`)

---

## 6. Environment Variables (`config/env.js`)

Server-provided environment variables (Hostinger -> **Node.js -> Environment variables**) always override `.env`.

| Group | Variables | Notes |
| :--- | :--- | :--- |
| **Runtime** | `NODE_ENV`, `PORT`, `TRUST_PROXY`, `SITE_ROLE` | `SITE_ROLE` = `local` (default locally), `staging`, or `live` |
| **Catalog Sync** | `SYNC_STORE_FROM_GIT`, `CATALOG_READONLY`, `GITHUB_TOKEN`, `GITHUB_REPO`, `GITHUB_BRANCH` | Staging sets `SITE_ROLE=staging` + `GITHUB_TOKEN` (PAT with Contents Read/Write on `stag`) to commit edits to `stag`; Live sets `SITE_ROLE=live` to lock Live Editor & sync catalog from `master`'s `data/store-data.json` on deploy |
| **Database** | `DATABASE_URL` **or** `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME` | `localhost` auto-maps to `127.0.0.1` for Hostinger MySQL (`u799023156_halftoned`) |
| **Admin** | `ADMIN_PASSWORD`, `ADMIN_USERNAME`, `ADMIN_EDITOR_PATH`, `ADMIN_OMS_PATH`, `ADMIN_CRM_PATH` | `ADMIN_PASSWORD` must be >= 8 chars or all admin routes return `503` |
| **Storage Paths** | `DATA_DIR`, `ORDERS_DIR` | Defaults to `.local-data` locally (`SITE_ROLE=local`) and `data` in production |
| **Razorpay** | `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | Required for live checkout & webhook verification |
| **Email (SMTP)** | `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD`, `ORDER_FROM_EMAIL`, `ORDER_NOTIFY_EMAIL` | Used for order confirmations, PDF invoices, quote requests & CRM campaigns |
| **Shiprocket** | `SHIPROCKET_ENABLED`, `SHIPROCKET_API_EMAIL`, `SHIPROCKET_API_PASSWORD`, `SHIPROCKET_PICKUP_LOCATION`, `SHIPROCKET_AUTO_AWB`, `SHIPROCKET_DEFAULT_*` | Optional automated shipping & tracking sync |
| **Messaging** | `ADMIN_NOTIFY_PHONE`, `WHATSAPP_*`, `TWILIO_*`, `TEXT_WEBHOOK_*` | Optional order SMS/WhatsApp alerts |

---

## 7. Recommended Development & Release Workflow

1. **One-time hook setup per clone**: Run `npm run hooks:install` (`git config core.hooksPath .githooks`) so `.githooks/pre-commit` blocks accidental commits to `data/store-data.json` or `data/uploads/` from local dev.
2. **Develop features locally (`stag`)**: Run `npm run dev` on `http://localhost:3000`. All local Storefront Editor changes (e.g. a test "Notebook" product), uploads, and QA orders write to `.local-data/` (**gitignored**), so `git status` only shows code changes.
3. **Pull latest Staging data commit before pushing code**: Run `git pull --tags origin stag` (brings down any `data/store-data.json` edits committed from Staging with zero conflict since `.local-data/` is separate), run syntax checks (`node --check public/js/app.js`), and push code (`git push origin stag`).
4. **Edit Live Catalog / Blogs ONLY on Staging (`https://staging.halftoned.in`)**:
   - Hostinger Staging env vars: `NODE_ENV=production`, `SITE_ROLE=staging`, `ADMIN_PASSWORD=...`, `GITHUB_TOKEN=...` (`GITHUB_BRANCH=stag`).
   - Open `https://staging.halftoned.in/h-bb34a42b21d6abe0`, edit products/blogs/prices, preview safely, and click **Publish & Commit to stag**. Staging updates and commits `data/store-data.json` (+ new images in `data/uploads/`) to `stag` with full Git history.
5. **Promote Staging -> Live (`stag` -> `master`)**:
   - Review the exact Git diff on GitHub (PR `stag` -> `master`) and click **Merge pull request**.
   - Hostinger Live (`NODE_ENV=production`, `SITE_ROLE=live`, MySQL `u799023156_halftoned` env vars) deploys `master`, detects the updated `data/store-data.json`, and updates Live catalog & uploads in MySQL automatically while keeping Orders, CRM, and pressroom staging intact. Live Editor stays read-only (`403` on catalog writes) so Staging stays your single source of truth.
