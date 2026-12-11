import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import zlib from 'zlib';
import env from './config/env.js';
import { requestLogger, httpLogger } from './middleware/requestLogger.js';
import { metricsCollector } from './middleware/metrics.js';
import { globalLimiter } from './middleware/rateLimit.js';
import { notFoundHandler, errorHandler } from './middleware/errorHandler.js';
import { authenticate } from './middleware/auth.js';
import healthRoutes from './routes/health.routes.js';
import apiRouter from './routes/index.js';

export function createApp() {
  const app = express();

  // Trust proxy for rate limiting / secure cookies behind reverse proxy
  app.set('trust proxy', 1);

  // Security Headers (configured to protect API and allow Swagger UI)
  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginResourcePolicy: { policy: 'cross-origin' },
      frameguard: { action: 'deny' },
      referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
      xContentTypeOptions: true,
      xDnsPrefetchControl: { allow: false }
    })
  );

  // CORS Configuration
  const rawOrigins = [
    env.FRONTEND_URL,
    ...(env.NODE_ENV !== 'production' ? ['http://localhost:3000', 'http://localhost:3001'] : [])
  ].flatMap(u => (u ? u.split(',').map(s => s.trim()).filter(Boolean) : []));

  const allowedOrigins = Array.from(new Set(rawOrigins));

  app.use(
    cors({
      origin: (origin, callback) => {
        // Allow requests with no origin (same-origin Next.js proxy, mobile apps, curl) or configured origins
        if (!origin || allowedOrigins.includes(origin)) {
          callback(null, true);
        } else {
          callback(new Error(`Origin ${origin} not allowed by CORS`));
        }
      },
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'X-Request-Id', 'X-Idempotency-Key', 'X-Guest-Token', 'XSRF-TOKEN', 'x-csrf-token', 'X-CSRF-Token', 'X-Csrf-Token']
    })
  );

  // Parsers
  app.use(express.json({ limit: '2mb' }));
  app.use(express.urlencoded({ extended: true, limit: '2mb' }));
  app.use(cookieParser());

  // Built-in gzip compression for JSON / text payloads > 1KB
  app.use((req, res, next) => {
    const acceptEncoding = req.headers['accept-encoding'] || '';
    if (!acceptEncoding.includes('gzip')) return next();

    const originalJson = res.json.bind(res);
    res.json = (body) => {
      if (res.headersSent) return originalJson(body);
      const raw = JSON.stringify(body);
      if (!raw || raw.length < 1024) {
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        return res.send(raw);
      }
      zlib.gzip(Buffer.from(raw, 'utf8'), (err, compressed) => {
        if (err || res.headersSent) return originalJson(body);
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Content-Encoding', 'gzip');
        res.setHeader('Vary', 'Accept-Encoding');
        res.setHeader('Content-Length', compressed.length);
        res.end(compressed);
      });
      return res;
    };
    next();
  });

  // Request tracing & logging
  app.use(requestLogger);
  app.use(httpLogger);

  // Rate Limiting
  app.use(globalLimiter);

  // Observability & Metrics
  app.use(metricsCollector);

  // Auth context middleware
  app.use(authenticate);

  // Health and Readiness checks (unprefixed)
  app.use(healthRoutes);

  // Mount API router
  app.use('/api', apiRouter);

  // 404 handler
  app.use(notFoundHandler);

  // Centralized Error handler
  app.use(errorHandler);

  return app;
}

export default createApp;
