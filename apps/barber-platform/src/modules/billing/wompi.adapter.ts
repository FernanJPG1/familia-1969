import crypto from 'node:crypto';
import { getEnv } from '../../config/env';

export function buildWompiIntegritySignature(
  reference: string,
  amountInCents: number,
  currency = 'COP'
): string {
  const secret = getEnv().WOMPI_INTEGRITY_SECRET;
  return crypto
    .createHash('sha256')
    .update(`${reference}${amountInCents}${currency}${secret}`)
    .digest('hex');
}

export function verifyWompiEventChecksum(
  payload: {
    signature?: { properties?: string[]; checksum?: string };
    timestamp?: number;
    data?: Record<string, unknown>;
  },
  eventsSecret: string
): boolean {
  const props = payload.signature?.properties ?? [];
  const provided = payload.signature?.checksum ?? '';
  if (!props.length || !provided || payload.timestamp === undefined) return false;

  const values = props.map((propPath) => {
    const parts = propPath.split('.');
    let cursor: unknown = payload.data;
    for (const part of parts) {
      if (cursor && typeof cursor === 'object') {
        cursor = (cursor as Record<string, unknown>)[part];
      } else {
        cursor = undefined;
      }
    }
    return String(cursor ?? '');
  });

  const computed = crypto
    .createHash('sha256')
    .update(`${values.join('')}${payload.timestamp}${eventsSecret}`)
    .digest('hex');

  if (computed.length !== provided.length) return false;
  return crypto.timingSafeEqual(Buffer.from(computed, 'utf8'), Buffer.from(provided, 'utf8'));
}
