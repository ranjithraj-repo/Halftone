import fs from 'node:fs/promises';
import express from 'express';
import helmet from 'helmet';
import morgan from 'morgan';
import compression from 'compression';
import { config } from './config/env.js';
import { getStoreData } from './services/storeData.js';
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

app.use(express.static(config.paths.publicDir, { index: false }));
app.use('/uploads', express.static(config.paths.uploadsDir, { index: false, maxAge: '30d', immutable: true }));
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
  const storeData = await getStoreData();

  const keyId = config.razorpay.keyId || String(storeData?.settings?.razorpayKeyId || '').trim();
  const keyIdMode = keyId.startsWith('rzp_test_') ? 'test' : keyId.startsWith('rzp_live_') ? 'live' : 'unknown';
  const keyIdSource = config.razorpay.keyId ? 'environment' : storeData?.settings?.razorpayKeyId ? 'store settings' : 'missing';
  console.log(`[razorpay] credentials: key_id=${keyId || 'missing'}; key_id_mode=${keyIdMode}; key_id_source=${keyIdSource}; key_secret=${config.razorpay.keySecret ? 'configured' : 'missing'}`);

  if (!config.admin.enabled) console.warn('[editor] ADMIN_PASSWORD is not set (min 8 chars) — /editor is disabled.');
  if (!config.mail.enabled) console.warn('[mailer] SMTP is not configured — order emails will be skipped.');

  const server = app.listen(config.port, () => {
    console.log(`Halftoned.in running on http://localhost:${config.port} (${config.env})`);
  });

  const shutdown = () => server.close(() => process.exit(0));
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
