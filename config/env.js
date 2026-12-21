import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

export const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Server-provided env vars win over .env (same behaviour as the old PHP loader).
dotenv.config({ path: path.join(ROOT_DIR, '.env'), quiet: true });

const str = (key, fallback = '') => {
  const val = process.env[key];
  return val === undefined ? fallback : String(val).trim();
};
const bool = (key, fallback) => {
  const val = str(key, '');
  if (val === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(val.toLowerCase());
};
const num = (key, fallback) => {
  const val = Number(str(key, ''));
  return Number.isFinite(val) && str(key, '') !== '' ? val : fallback;
};
const isPlaceholder = (val) => !val || val.includes('REPLACE_WITH') || val.startsWith('<');

function parseDbConfig() {
  const rawUrl = str('DATABASE_URL');
  let host = str('DB_HOST');
  let port = num('DB_PORT', 3306);
  let user = str('DB_USER');
  let password = str('DB_PASSWORD');
  let database = str('DB_NAME');

  if (rawUrl) {
    try {
      const u = new URL(rawUrl);
      if (u.hostname) host = host || u.hostname;
      if (u.port) port = Number(u.port) || port;
      if (u.username) user = user || decodeURIComponent(u.username);
      if (u.password) password = password || decodeURIComponent(u.password);
      const dbPath = u.pathname.replace(/^\/+/, '');
      if (dbPath) database = database || decodeURIComponent(dbPath);
    } catch {
      /* ignore malformed DATABASE_URL and fall back to DB_* fields */
    }
  }

  // Hostinger MySQL accepts IPv4 127.0.0.1 rather than ::1 from localhost resolution.
  if (host.toLowerCase() === 'localhost') {
    host = '127.0.0.1';
  }

  return {
    url: rawUrl,
    host,
    port,
    user,
    password,
    database,
    get configured() {
      return Boolean(this.host && this.user && this.database);
    },
  };
}

const nodeEnv = str('NODE_ENV', 'development');
const isProdEnv = nodeEnv === 'production';
const dbConfig = parseDbConfig();
const rawSiteRole = str('SITE_ROLE', '').toLowerCase();
const siteRole = ['local', 'staging', 'live'].includes(rawSiteRole)
  ? rawSiteRole
  : (!isProdEnv && !dbConfig.configured ? 'local' : 'standalone');

// Local development defaults to gitignored .local-data/ so local test data never enters Git or Staging.
const defaultDataDir = siteRole === 'local' ? '.local-data' : 'data';
const dataDir = path.resolve(ROOT_DIR, str('DATA_DIR', defaultDataDir));
// Keep order records (including orders.csv) on a persistent host directory when configured.
const ordersDir = path.resolve(dataDir, str('ORDERS_DIR', 'orders'));

export const config = {
  env: nodeEnv,
  isProd: isProdEnv,
  siteRole,
  catalogReadOnly: bool('CATALOG_READONLY', siteRole === 'live'),
  syncStoreFromGit: bool('SYNC_STORE_FROM_GIT', siteRole === 'live'),
  port: num('PORT', 3000),
  trustProxy: num('TRUST_PROXY', 1),
  db: dbConfig,

  paths: {
    root: ROOT_DIR,
    seedStoreData: path.join(ROOT_DIR, 'data', 'store-data.json'),
    seedUploadsDir: path.join(ROOT_DIR, 'data', 'uploads'),
    dataDir,
    storeData: path.join(dataDir, 'store-data.json'),
    ordersDir,
    uploadsDir: path.join(dataDir, 'uploads'),
    publicDir: path.join(ROOT_DIR, 'public'),
    viewsDir: path.join(ROOT_DIR, 'views'),
  },

  github: (() => {
    const token = str('GITHUB_TOKEN');
    const repo = str('GITHUB_REPO', 'ranjithraj-repo/Halftone');
    const branch = str('GITHUB_BRANCH', 'stag');
    const commitName = str('GITHUB_COMMIT_NAME', 'Halftoned Staging Editor');
    const commitEmail = str('GITHUB_COMMIT_EMAIL', 'hello@halftoned.in');
    return {
      token,
      repo,
      branch,
      commitName,
      commitEmail,
      get enabled() {
        return Boolean(
          !isPlaceholder(this.token)
          && this.repo.includes('/')
          && this.branch
          && siteRole !== 'local'
          && siteRole !== 'live',
        );
      },
    };
  })(),

  admin: (() => {
    const normalizePath = (raw, fallback) => {
      const cleaned = String(raw || '').trim().replace(/^\/+|\/+$/g, '');
      if (!cleaned || !/^[a-zA-Z0-9_-]{4,64}$/.test(cleaned)) return fallback;
      const candidate = `/${cleaned}`;
      if (['/shop', '/about', '/api', '/uploads'].includes(candidate.toLowerCase())) return fallback;
      return candidate;
    };
    const paths = Object.freeze({
      editor: normalizePath(str('ADMIN_EDITOR_PATH'), '/h-bb34a42b21d6abe0'),
      oms: normalizePath(str('ADMIN_OMS_PATH'), '/h-c18e00da70e68ba3'),
      crm: normalizePath(str('ADMIN_CRM_PATH'), '/h-e2db7e97106e0077'),
    });
    return {
      username: str('ADMIN_USERNAME', 'admin'),
      password: str('ADMIN_PASSWORD'),
      paths,
      get enabled() {
        return !isPlaceholder(this.password) && this.password.length >= 8;
      },
    };
  })(),

  razorpay: {
    keyId: str('RAZORPAY_KEY_ID'),
    keySecret: str('RAZORPAY_KEY_SECRET'),
    webhookSecret: str('RAZORPAY_WEBHOOK_SECRET'),
  },

  mail: {
    notifyTo: str('ORDER_NOTIFY_EMAIL'),
    from: str('ORDER_FROM_EMAIL'),
    smtp: {
      host: str('SMTP_HOST'),
      port: num('SMTP_PORT', 465),
      secure: bool('SMTP_SECURE', num('SMTP_PORT', 465) === 465),
      user: str('SMTP_USER'),
      pass: str('SMTP_PASSWORD') || str('SMTP_PASS'),
    },
    get enabled() {
      return Boolean(this.smtp.host) && !isPlaceholder(this.smtp.user) && !isPlaceholder(this.smtp.pass);
    },
  },

  shiprocket: {
    enabled: bool('SHIPROCKET_ENABLED', true),
    email: str('SHIPROCKET_API_EMAIL'),
    password: str('SHIPROCKET_API_PASSWORD'),
    pickupLocation: str('SHIPROCKET_PICKUP_LOCATION', 'Primary'),
    autoAwb: bool('SHIPROCKET_AUTO_AWB', false),
    defaults: {
      weightKg: num('SHIPROCKET_DEFAULT_WEIGHT_KG', 0.25),
      lengthCm: num('SHIPROCKET_DEFAULT_LENGTH_CM', 22),
      breadthCm: num('SHIPROCKET_DEFAULT_BREADTH_CM', 16),
      heightCm: num('SHIPROCKET_DEFAULT_HEIGHT_CM', 2),
    },
    get configured() {
      return this.enabled && !isPlaceholder(this.email) && !isPlaceholder(this.password);
    },
  },

  messaging: {
    adminPhone: str('ADMIN_NOTIFY_PHONE'),
    whatsappCloud: {
      phoneNumberId: str('WHATSAPP_PHONE_NUMBER_ID'),
      accessToken: str('WHATSAPP_ACCESS_TOKEN'),
      apiVersion: str('WHATSAPP_API_VERSION', 'v21.0'),
      adminTemplate: str('WHATSAPP_ADMIN_TEMPLATE'),
      buyerTemplate: str('WHATSAPP_BUYER_TEMPLATE'),
      templateLang: str('WHATSAPP_TEMPLATE_LANG', 'en'),
      get enabled() {
        return !isPlaceholder(this.phoneNumberId) && !isPlaceholder(this.accessToken);
      },
    },
    twilio: {
      accountSid: str('TWILIO_ACCOUNT_SID'),
      authToken: str('TWILIO_AUTH_TOKEN'),
      fromNumber: str('TWILIO_FROM_NUMBER'),
      channel: str('TWILIO_CHANNEL', 'sms').toLowerCase() === 'whatsapp' ? 'whatsapp' : 'sms',
      get enabled() {
        return !isPlaceholder(this.accountSid) && !isPlaceholder(this.authToken) && !isPlaceholder(this.fromNumber);
      },
    },
    webhook: {
      url: str('TEXT_WEBHOOK_URL'),
      token: str('TEXT_WEBHOOK_TOKEN'),
      get enabled() {
        return Boolean(this.url) && !isPlaceholder(this.url);
      },
    },
    get configured() {
      return this.whatsappCloud.enabled || this.twilio.enabled || this.webhook.enabled;
    },
  },
};
