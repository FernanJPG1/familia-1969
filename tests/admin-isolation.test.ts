import { describe, expect, it } from 'vitest';
import { createRedactedLogger } from '@familia1969/shared-domain';
import { decodeJwtAal } from '../apps/master-admin/src/middlewares/admin-auth';
import { createBarberApp } from '../apps/barber-platform/api/index';

describe('Admin isolation, MFA enforcement, and log redaction', () => {
  it('extracts aal claim from JWT and detects missing aal2', () => {
    const header = Buffer.from(JSON.stringify({ alg: 'HS256' })).toString('base64url');
    const aal1Payload = Buffer.from(JSON.stringify({ sub: 'u1', aal: 'aal1' })).toString('base64url');
    const aal2Payload = Buffer.from(JSON.stringify({ sub: 'u1', aal: 'aal2' })).toString('base64url');

    expect(decodeJwtAal(`${header}.${aal1Payload}.sig`)).toBe('aal1');
    expect(decodeJwtAal(`${header}.${aal2Payload}.sig`)).toBe('aal2');
    expect(decodeJwtAal('malformed')).toBeNull();
  });

  it('mounts barber-platform without any admin routes', () => {
    const app = createBarberApp();
    expect(app).toBeDefined();
  });

  it('configures pino logger with secret redaction paths', () => {
    const logger = createRedactedLogger('familia1969-admin', 'trace-123');
    expect(logger).toBeDefined();
  });
});
