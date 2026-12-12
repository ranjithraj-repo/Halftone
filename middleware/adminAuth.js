import crypto from 'node:crypto';
import { config } from '../config/env.js';

const sha = (s) => crypto.createHash('sha256').update(String(s)).digest();
const safeEqual = (a, b) => crypto.timingSafeEqual(sha(a), sha(b));

/** HTTP Basic auth for the editor and admin API (credentials from ADMIN_USERNAME / ADMIN_PASSWORD). */
export function adminAuth(req, res, next) {
  res.set('Cache-Control', 'no-store');
  res.set('X-Robots-Tag', 'noindex, nofollow');
  if (!config.admin.enabled) {
    return res
      .status(503)
      .type('text')
      .send('Editor is disabled: set ADMIN_PASSWORD (at least 8 characters) in your environment variables and restart.');
  }

  const header = req.get('authorization') || '';
  const [scheme, encoded] = header.split(' ');
  if (scheme === 'Basic' && encoded) {
    const decoded = Buffer.from(encoded, 'base64').toString('utf8');
    const idx = decoded.indexOf(':');
    const user = decoded.slice(0, idx);
    const pass = decoded.slice(idx + 1);
    const userOk = safeEqual(user, config.admin.username);
    const passOk = safeEqual(pass, config.admin.password);
    if (idx > -1 && userOk && passOk) {
      res.set('Cache-Control', 'no-store');
      return next();
    }
  }

  res.set('WWW-Authenticate', 'Basic realm="Halftoned Editor", charset="UTF-8"');
  return res.status(401).type('text').send('Authentication required.');
}
