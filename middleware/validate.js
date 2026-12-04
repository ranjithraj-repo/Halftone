/**
 * Validates req[source] against a zod schema and replaces it with the parsed value.
 * Responds with the first issue's message in the `{ ok: false, error }` shape the storefront expects.
 */
export const validate = (schema, source = 'body') => (req, res, next) => {
  const result = schema.safeParse(req[source] ?? {});
  if (!result.success) {
    const issue = result.error.issues[0];
    const where = issue.path.length ? ` (${issue.path.join('.')})` : '';
    const message = source === 'body' && req.validationVerbose ? `${issue.message}${where}` : issue.message;
    return res.status(400).json({ ok: false, error: message });
  }
  if (source === 'query') {
    Object.defineProperty(req, 'query', { value: result.data, writable: true, configurable: true });
  } else {
    req[source] = result.data;
  }
  return next();
};

export const verboseValidation = (req, _res, next) => {
  req.validationVerbose = true;
  next();
};
