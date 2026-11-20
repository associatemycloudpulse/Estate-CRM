import { AppError } from '../utils/AppError.js';

/**
 * Validates request parts with Zod schemas.
 *   validate({ body: schema, query: schema, params: schema })
 * Parsed (coerced/stripped) values land on `req.validated.{body,query,params}`;
 * `req.body` is also replaced. Express 5 makes `req.query` read-only, so always
 * read query values from `req.validated.query`.
 */
export function validate(schemas = {}) {
  return (req, res, next) => {
    const validated = {};
    const issues = [];

    for (const part of ['params', 'query', 'body']) {
      const schema = schemas[part];
      if (!schema) continue;
      const result = schema.safeParse(req[part] ?? {});
      if (result.success) {
        validated[part] = result.data;
      } else {
        for (const issue of result.error.issues) {
          issues.push({ in: part, path: issue.path.join('.'), message: issue.message });
        }
      }
    }

    if (issues.length) {
      return next(
        new AppError('Validation failed', { status: 422, code: 'VALIDATION_ERROR', details: issues }),
      );
    }

    req.validated = validated;
    if (validated.body) req.body = validated.body;
    return next();
  };
}
