// One structured (JSON) logger for the whole API. Level comes from LOG_LEVEL (default: info, silent in tests).
// Secrets that could slip into a logged object are redacted.
import pino from 'pino';
import { env } from './env.js';

export const logger = pino({
  level: process.env.LOG_LEVEL || (env.nodeEnv === 'test' ? 'silent' : 'info'),
  base: { service: 'estate-crm-api' },
  timestamp: pino.stdTimeFunctions.isoTime,
  redact: {
    paths: ['*.password', '*.passwordHash', '*.token', '*.accessToken', '*.refreshToken', 'req.headers.authorization', 'req.headers.cookie'],
    censor: '[redacted]',
  },
});
