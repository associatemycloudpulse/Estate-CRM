import { AppError } from '../utils/AppError.js';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';

export function notFoundHandler(req, res, next) {
  next(new AppError(`Route not found: ${req.method} ${req.originalUrl}`, { status: 404, code: 'NOT_FOUND' }));
}

export function errorHandler(err, req, res, next) {
  // A Mongo duplicate-key error is a conflict the person can understand; its raw text (collection and index names) is not.
  const duplicate = err.code === 11000;
  const known = err instanceof AppError || Boolean(err.status || err.statusCode) || duplicate;
  const status = duplicate ? 409 : err.status || err.statusCode || 500;
  const code = duplicate ? 'CONFLICT' : typeof err.code === 'string' ? err.code : 'INTERNAL_ERROR';
  // Unexpected failures never show their own text outside development: it can name collections, indexes or file paths.
  const exposeText = env.nodeEnv !== 'production' || (known && status < 500);
  const message = duplicate ? 'A record with these details already exists' : exposeText ? err.message || 'Internal server error' : 'Internal server error';

  if (env.nodeEnv !== 'test') {
    if (status >= 500) logger.error({ err, rid: req.id }, `[${status}] ${code}: ${message}`);
    else logger.warn({ rid: req.id }, `[${status}] ${code}: ${message}`);
  }

  res.status(status).json({
    message,
    code,
    details: status < 500 || env.nodeEnv !== 'production' ? err.details : undefined,
    requestId: req.id,
    ...(env.nodeEnv === 'development' && status >= 500 ? { stack: err.stack } : {}),
  });
}
