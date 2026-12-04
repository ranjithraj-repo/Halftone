const wantsJson = (req) => req.originalUrl.startsWith('/api/') || req.accepts(['html', 'json']) === 'json';

export function notFound(req, res) {
  if (wantsJson(req)) {
    return res.status(404).json({ ok: false, error: 'Not found' });
  }
  return res.status(404).render('errors/404', { title: 'Page not found — Halftoned.in' });
}

// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, _next) {
  let status = Number(err.status || err.statusCode) || 500;
  if (err.type === 'entity.too.large') status = 413;
  if (err.type === 'entity.parse.failed') status = 400;
  if (err.name === 'MulterError') status = err.code === 'LIMIT_FILE_SIZE' ? 413 : 400;

  if (status >= 500) console.error(`[error] ${req.method} ${req.originalUrl}`, err);

  const message =
    status >= 500 && !err.expose
      ? 'Something went wrong on our side. Please try again.'
      : err.type === 'entity.parse.failed'
        ? 'Invalid JSON body.'
        : err.code === 'LIMIT_FILE_SIZE'
          ? 'Image is too large (max 5 MB).'
          : err.message;

  if (res.headersSent) return undefined;
  if (wantsJson(req)) return res.status(status).json({ ok: false, error: message });
  return res.status(status).render('errors/500', { title: 'Something went wrong — Halftoned.in', status, message });
}
