import cors from 'cors';
import { NextFunction, Request, Response } from 'express';
import { getEnv } from '../config/env';

export function securityHeadersMiddleware(_req: Request, res: Response, next: NextFunction): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Strict-Transport-Security', 'max-age=63072000; includeSubDomains');
  next();
}

export function createAppCorsMiddleware() {
  const env = getEnv();
  const allowedOrigins = new Set([
    env.APP_BASE_URL,
    'https://familia1969.com',
    'https://www.familia1969.com',
    'http://localhost:3000',
  ]);

  return cors({
    origin: (origin, cb) => {
      if (!origin || allowedOrigins.has(origin)) {
        cb(null, true);
        return;
      }
      cb(new Error('CORS_ORIGIN_DENIED'));
    },
    credentials: true,
  });
}
