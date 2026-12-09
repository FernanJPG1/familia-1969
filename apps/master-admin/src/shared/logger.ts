import pino, { Logger } from 'pino';

export type ServiceName = 'familia1969-barber' | 'familia1969-admin';

export const REDACT_PATHS = [
  'req.headers.authorization',
  'req.headers["x-hub-signature-256"]',
  'req.headers["x-internal-cron-signature"]',
  '*.access_token',
  '*.waba_token',
  '*.waba_access_token_enc',
  '*.apikey',
  '*.password',
  '*.wompi_payment_source_id',
  '*.signature',
];

export function createRedactedLogger(serviceName: ServiceName, traceId?: string): Logger {
  return pino({
    level: process.env.LOG_LEVEL ?? 'info',
    base: {
      service: serviceName,
      git_sha: process.env.VERCEL_GIT_COMMIT_SHA ?? 'local',
      ...(traceId ? { trace_id: traceId } : {}),
    },
    redact: {
      paths: REDACT_PATHS,
      censor: '[REDACTED]',
    },
  });
}
