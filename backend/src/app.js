// Express app factory. Middleware order matters: request id first (so every log/error carries it), then
// security headers, CORS, body parsing, and the rate limiter in front of the API routes.
import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { corsOptions } from './config/cors.js';
import apiRoutes from './routes/index.js';
import { errorHandler, notFoundHandler } from './middlewares/error.middleware.js';
import { apiLimiter } from './middlewares/rate-limit.middleware.js';
import { createRequestLogger } from './middlewares/request-logger.middleware.js';
import { requestId } from './middlewares/request-id.middleware.js';
import { env } from './config/env.js';

export function createApp() {
  const app = express();

  app.set('trust proxy', env.trustProxy);
  app.disable('x-powered-by');
  app.use(requestId);
  if (env.nodeEnv !== 'test') app.use(createRequestLogger()); // after the id so every line carries it; silent in tests
  // Behind a TLS-terminating proxy, send any plain-HTTP request to HTTPS (production only; health probes stay reachable).
  if (env.nodeEnv === 'production') {
    app.use((req, res, next) => {
      if (req.secure || /^\/api\/v1\/health(\/|$)/.test(req.path)) return next();
      return res.redirect(308, `https://${req.headers.host}${req.originalUrl}`);
    });
  }
  app.use(helmet());
  app.use(cors(corsOptions));
  // The raw bytes are kept because webhook signatures are computed over the exact body the provider sent,
  // which re-serialised JSON would not reproduce.
  app.use(
    express.json({
      limit: '1mb',
      verify: (req, res, buf) => {
        req.rawBody = buf;
      },
    }),
  );
  app.use(cookieParser());

  app.get('/', (req, res) => {
    res.json({ message: 'Estate CRM API', docs: '/api/v1/health' });
  });

  app.use('/api/v1', apiLimiter, apiRoutes);
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
