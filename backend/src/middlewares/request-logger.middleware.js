// One log line per finished request: method, path, status, duration, request id and (when signed in) user id.
// Only the path is logged, never the query string or body, because those can carry tokens and personal data.

import { logger } from '../config/logger.js';

const HEALTH_PATH = /^\/api\/v1\/health(\/|$)/;
// Webhook URLs and unsubscribe links carry a secret in the path; the log keeps the route, not the secret.
const SECRET_PATH = /^(\/api\/v1\/(?:webhooks\/[^/]+|public\/unsubscribe))\/[^/]+/;
export const redactPath = (path) => path.replace(SECRET_PATH, '$1/[redacted]');

/**
 * `log` has info / warn / error (console by default). Health probes are skipped so a load balancer pinging every
 * few seconds does not drown out real traffic.
 */
export function createRequestLogger({ log = logger,skip = (req) => HEALTH_PATH.test(req.path), now = () => performance.now() } = {}) {
  return function requestLogger(req, res, next) {
    if (skip(req)) return next();
    const started = now();
    // `finish` fires when the response has been handed to the network; `close` covers a client that hung up early.
    let logged = false;
    const write = (aborted) => {
      if (logged) return;
      logged = true;
      const ms = Math.round(now() - started);
      const path = redactPath(req.originalUrl.split('?')[0]);
      const user = req.user?._id ? ` user=${req.user._id}` : '';
      const line = `${req.method} ${path} ${aborted ? 'aborted' : res.statusCode} ${ms}ms rid=${req.id ?? '-'}${user}`;
      if (aborted || res.statusCode >= 500) log.error(line);
      else if (res.statusCode >= 400) log.warn(line);
      else log.info(line);
    };
    res.on('finish', () => write(false));
    res.on('close', () => write(!res.writableFinished));
    return next();
  };
}
