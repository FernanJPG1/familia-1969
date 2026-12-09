import crypto from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import {
  buildWompiIntegritySignature,
  verifyWompiEventChecksum,
} from '../apps/barber-platform/src/modules/billing/wompi.adapter';
import { processWompiWebhook } from '../apps/barber-platform/src/modules/billing/webhook.controller';

describe('Wompi integrity, event checksums, and idempotent settlement', () => {
  it('computes SHA-256 integrity signature and verifies webhook checksum', () => {
    process.env.WOMPI_INTEGRITY_SECRET = 'integ_test_secret';
    const sig = buildWompiIntegritySignature('REF-1', 6990000, 'COP');
    expect(sig).toMatch(/^[0-9a-f]{64}$/);

    const eventsSecret = 'events_test_secret';
    const data = { transaction: { id: 'tx-1', status: 'APPROVED', amount_in_cents: 6990000 } };
    const timestamp = 1790000000;
    const checksum = crypto
      .createHash('sha256')
      .update(`tx-1APPROVED6990000${timestamp}${eventsSecret}`)
      .digest('hex');

    const payload = {
      data,
      timestamp,
      signature: {
        properties: ['transaction.id', 'transaction.status', 'transaction.amount_in_cents'],
        checksum,
      },
    };

    expect(verifyWompiEventChecksum(payload, eventsSecret)).toBe(true);
    expect(verifyWompiEventChecksum(payload, 'wrong_secret')).toBe(false);
  });

  it('invokes apply_wompi_settlement RPC once per webhook reference', async () => {
    const rpcMock = vi
      .fn()
      .mockResolvedValueOnce({ data: { ok: true, code: 'APPROVED' }, error: null })
      .mockResolvedValueOnce({ data: { ok: true, code: 'ALREADY_SETTLED' }, error: null });

    const payload = {
      data: { transaction: { id: 'tx-1', reference: 'REF-1', status: 'APPROVED', amount_in_cents: 6990000 } },
    };

    const first = await processWompiWebhook(payload, { rpc: rpcMock } as never);
    const second = await processWompiWebhook(payload, { rpc: rpcMock } as never);

    expect(first.code).toBe('APPROVED');
    expect(second.code).toBe('ALREADY_SETTLED');
    expect(rpcMock).toHaveBeenCalledTimes(2);
  });
});
