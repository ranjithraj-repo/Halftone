import fs from 'node:fs/promises';
import express from 'express';
import helmet from 'helmet';
import morgan from 'morgan';
import compression from 'compression';
import { config } from './config/env.js';
import { isDbConfigured, ensureDbReady, dbGetUpload, closeDbPool } from './services/db.js';
import { getStoreData } from './services/storeData.js';
import { assetUrl } from './services/assetVersion.js';
import pagesRouter from './routes/pages.js';
import apiRouter from './routes/api.js';
import adminRouter from './routes/admin.js';
import webhooksRouter from './routes/webhooks.js';
import legacyRouter from './routes/legacy.js';
import { notFound, errorHandler } from './middleware/errors.js';

const app = express();

app.set('trust proxy', config.trustProxy);
app.set('view engine', 'ejs');
app.set('views', config.paths.viewsDir);
app.disable('x-powered-by');
app.locals.assetUrl = assetUrl;

const razorpay = 'https://*.razorpay.com';
app.use(
  helmet({
    contentSecurityPolicy: {
      useDefaults: true,
      directives: {
        'default-src': ["'self'"],
        'script-src': ["'self'", 'https://checkout.razorpay.com'],
        'style-src': ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
        'font-src': ["'self'", 'data:', 'https://fonts.gstatic.com'],
        'img-src': ["'self'", 'data:', 'blob:', 'https:'],
        'connect-src': ["'self'", razorpay],
        'frame-src': ["'self'", razorpay],
        'form-action': ["'self'", razorpay],
        'frame-ancestors': ["'self'"],
        'upgrade-insecure-requests': config.isProd ? [] : null,
      },
    },
    // Razorpay opens UPI / net-banking popups that talk back to this window.
    crossOriginOpenerPolicy: { policy: 'same-origin-allow-popups' },
  }),
);
app.use(compression());
app.use(morgan(config.isProd ? 'combined' : 'dev'));

app.use(
  express.static(config.paths.publicDir, {
    index: false,
    setHeaders: (res, filePath) => {
      if (/\.(css|js)$/i.test(filePath)) {
        res.setHeader('Cache-Control', 'no-cache, must-revalidate');
      }
    },
  }),
);
app.use('/uploads', express.static(config.paths.uploadsDir, { index: false, maxAge: '30d', immutable: true }));
if (config.paths.seedUploadsDir && config.paths.seedUploadsDir !== config.paths.uploadsDir) {
  app.use('/uploads', express.static(config.paths.seedUploadsDir, { index: false, maxAge: '30d', immutable: true }));
}
app.get('/uploads/:filename', async (req, res, next) => {
  const filename = String(req.params.filename || '').trim();
  if (!isDbConfigured() || !/^[A-Za-z0-9._-]+$/.test(filename)) return next();
  try {
    const file = await dbGetUpload(filename);
    if (!file) return next();
    res.setHeader('Content-Type', file.mimeType || 'application/octet-stream');
    res.setHeader('Cache-Control', 'public, max-age=2592000, immutable');
    return res.send(file.buffer);
  } catch (err) {
    return next(err);
  }
});
app.get('/favicon.ico', (_req, res) => res.redirect(301, '/images/favicon.svg'));

app.use(legacyRouter);
app.use('/api/webhooks', webhooksRouter);
app.use('/api/admin', adminRouter);
app.use('/api', express.json({ limit: '100kb' }), apiRouter);
app.use(pagesRouter);

app.use(notFound);
app.use(errorHandler);

async function startServer() {
  await Promise.all([
    fs.mkdir(config.paths.ordersDir, { recursive: true }),
    fs.mkdir(config.paths.uploadsDir, { recursive: true }),
  ]);
  if (isDbConfigured()) {
    await ensureDbReady();
    console.log(
      `[storage] Role=${config.siteRole} | MySQL connected (${config.db.host}:${config.db.port}/${config.db.database})`
      + `${config.syncStoreFromGit ? ' | Git catalog sync ON' : ''}`
      + `${config.catalogReadOnly ? ' | Catalog read-only ON' : ''}`,
    );
  } else {
    const localNote = config.siteRole === 'local' ? ' (local-only, gitignored)' : '';
    const gitNote = config.github.enabled ? ` | Git auto-commit -> ${config.github.repo}@${config.github.branch}` : '';
    console.log(`[storage] Role=${config.siteRole} | Using JSON/file storage under ${config.paths.dataDir}${localNote}${gitNote}`);
  }
  await getStoreData();

  if (!config.admin.enabled) console.warn('[admin] ADMIN_PASSWORD is not set (min 8 chars) — admin portal is disabled.');
  if (!config.mail.enabled) console.warn('[mailer] SMTP is not configured — order emails will be skipped.');

  const server = app.listen(config.port, () => {
    console.log(`Halftoned.in running on http://localhost:${config.port} (${config.env})`);
  });

  const shutdown = () => server.close(async () => {
    await closeDbPool();
    process.exit(0);
  });
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

// Hostinger's Node.js loader requires this ESM entry point. Keep async startup
// inside a function so the module itself has no top-level await.
startServer().catch((err) => {
  console.error('[startup] Failed to start Halftoned.in:', err);
  process.exitCode = 1;
});

export default app;
