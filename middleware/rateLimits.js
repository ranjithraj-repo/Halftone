import { rateLimit } from 'express-rate-limit';

const jsonLimit = (windowMs, limit, error) =>
  rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req, res) => res.status(429).json({ ok: false, error }),
  });

export const orderLimiter = jsonLimit(15 * 60 * 1000, 30, 'Too many checkout attempts. Please wait a few minutes and try again.');
export const trackLimiter = jsonLimit(15 * 60 * 1000, 60, 'Too many tracking requests. Please wait a few minutes and try again.');

// Counts only failed logins so a working admin session is never throttled.
export const adminLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  handler: (_req, res) => res.status(429).type('text').send('Too many login attempts. Try again in 15 minutes.'),
});
