# Halftoned.in — Architecture, Branches & Database Guide

Node.js (`>=22`, ESM) + Express 5 storefront, Storefront Editor, Order Management System (OMS), and CRM for **Halftoned.in** (Umamaheswari Prints, Chennai).
change done by ranjith small check
---

## 1. Environments & Git Branch Map (`stag`, `master`, `main`)

```mermaid
flowchart LR
  Local["Local Dev (d:/Halftone) - localhost:3000"]
  StagBranch["Git branch: stag (staging / dev)"]
  MasterBranch["Git branch: master (production)"]
  StagingSite["Staging: staging.halftoned.in (no live DB)"]
  LiveSite["Live: halftoned.in (MySQL u799023156_halftoned)"]

  Local -- "git push origin stag" --> StagBranch
  StagBranch -- "auto-deploy" --> StagingSite
  StagBranch -- "GitHub PR (stag to master)" --> MasterBranch
  MasterBranch -- "auto-deploy (recommended)" --> LiveSite
```

| Branch / Env | Purpose | Current State / Hostinger Mapping | Storage Used |
| :--- | :--- | :--- | :--- |
| **Local (`d:\Halftone`)** | Local code & UI testing (`npm run dev` / `npm start`) | `http://localhost:3000` (local `.env` only has `ADMIN_PASSWORD`) | Local JSON/files under `data/` |
| **`stag`** (`origin/stag`) | Staging / active integration branch | Deploys to `https://staging.halftoned.in` *(Note: on 2026-12-18, `halftoned.in` in Hostinger also deployed from `stag`; keep `halftoned.in` pointed at `master` and `staging.halftoned.in` pointed at `stag` for clean separation)* | Local build `data/` (no DB env vars configured — **never** point staging at the live DB) |
| **`master`** (`origin/master`) | Production branch (default `HEAD` on GitHub) | Production codebase for `https://halftoned.in` (updated via PRs from `stag` -> `master`) | Hostinger MySQL `u799023156_halftoned` (when `DB_*` / `DATABASE_URL` env vars are set in Hostinger) |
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

| What You Update | Where You Update It | Reflects on Live (`halftoned.in`)? |
| :--- | :--- | :--- |
| **Code** (`server.js`, `views/`, `public/css/`, `public/js/`) | Local `d:\Halftone` | **No** — only local until committed & pushed |
| **Code** | Pushed to `stag` | Updates `staging.halftoned.in` *(updates live only if Hostinger `halftoned.in` is tracking `stag`)* |
| **Code** | Merged `stag` -> `master` | **Yes** — auto-deploys `halftoned.in` (when tracking `master`); does **not** erase MySQL data |
| **Catalog / Content** via Editor (`/h-bb34a42b21d6abe0`) | Local (`http://localhost:3000`) | **No** — writes only to local `data/store-data.json` |
| **Catalog / Content** via Editor | Staging (`staging.halftoned.in`) | **No** — isolated as long as staging does not have live DB env vars |
| **Catalog / Content** via Editor | Live (`https://halftoned.in/h-bb34a42b21d6abe0`) | **Yes** — saves directly into MySQL `u799023156_halftoned` (`ht_kv.store_data`) |
| **Orders / Customers** via OMS or CRM | Live (`https://halftoned.in`) | **Yes** — saved directly in `ht_orders` and `ht_kv.crm_data` |
| **Editing `data/store-data.json` directly in Git** | Committed & pushed to `master` | **No (when MySQL is connected)** — `runOneTimeSeed()` in `services/db.js` only seeds `store_data` once if `ht_kv` has no `store_data` row yet |

### Syncing Data Between Live and Local
- **Live -> Local:** Ensure local `.env` has the same `ADMIN_PASSWORD` as live, then run:
  ```bash
  npm run pull-live
  ```
  (`scripts/pull-live.mjs` calls `GET https://halftoned.in/api/admin/sync/snapshot` and saves `data/store-data.json`, `data/crm.json`, and `data/orders/*.json` locally.)
- **Local -> Live:** In Local Editor -> Backup menu -> export JSON or Full Snapshot, then import in Live Editor (`PUT /api/admin/store-data` or `POST /api/admin/sync/import`). *(Or edit directly in Live Editor.)*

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
| **Runtime** | `NODE_ENV`, `PORT`, `TRUST_PROXY` | Defaults: `development`, `3000`, `1` (`NODE_ENV=production` enables CSP `upgrade-insecure-requests`) |
| **Database** | `DATABASE_URL` **or** `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME` | `localhost` auto-maps to `127.0.0.1` for Hostinger MySQL (`u799023156_halftoned`) |
| **Admin** | `ADMIN_PASSWORD`, `ADMIN_USERNAME`, `ADMIN_EDITOR_PATH`, `ADMIN_OMS_PATH`, `ADMIN_CRM_PATH` | `ADMIN_PASSWORD` must be >= 8 chars or all admin routes return `503` |
| **Storage Paths** | `DATA_DIR`, `ORDERS_DIR` | Defaults: `./data` and `<DATA_DIR>/orders` |
| **Razorpay** | `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | Required for live checkout & webhook verification |
| **Email (SMTP)** | `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD`, `ORDER_FROM_EMAIL`, `ORDER_NOTIFY_EMAIL` | Used for order confirmations, PDF invoices, quote requests & CRM campaigns |
| **Shiprocket** | `SHIPROCKET_ENABLED`, `SHIPROCKET_API_EMAIL`, `SHIPROCKET_API_PASSWORD`, `SHIPROCKET_PICKUP_LOCATION`, `SHIPROCKET_AUTO_AWB`, `SHIPROCKET_DEFAULT_*` | Optional automated shipping & tracking sync |
| **Messaging** | `ADMIN_NOTIFY_PHONE`, `WHATSAPP_*`, `TWILIO_*`, `TEXT_WEBHOOK_*` | Optional order SMS/WhatsApp alerts |

---

## 7. Recommended Development & Release Workflow

1. Work locally on `stag` (`npm run dev` -> test on `http://localhost:3000`).
2. Before pushing `public/js/*.js`, run syntax checks (`node --check public/js/app.js`).
3. Push to `stag` (`git push origin stag`) -> verify on `https://staging.halftoned.in`.
4. Open a PR on GitHub (`stag` -> `master`) and merge -> deploys `https://halftoned.in` without touching MySQL data.
5. **Keep staging & live isolated:** configure `halftoned.in` to auto-deploy `master` with `u799023156_halftoned` env vars, and keep `staging.halftoned.in` on `stag` without production DB credentials.
