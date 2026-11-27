import { ApiError } from '../utils/ApiError.js';

/** Validates req.body / req.params with a zod schema; the parsed value replaces the body. */
export const validate =
  (schema, source = 'body') =>
  (req, _res, next) => {
    const result = schema.safeParse(req[source] ?? {});
    if (!result.success) {
      const details = result.error.issues.map((i) => ({ field: i.path.join('.'), message: i.message }));
      const first = details[0];
      return next(ApiError.badRequest(first ? `${first.field ? first.field + ': ' : ''}${first.message}` : 'Invalid input', details));
    }
    if (source === 'body') req.body = result.data;
    next();
  };
