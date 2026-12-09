import { Request, Response } from 'express';
import { getEnv } from '../../config/env';
import { getVerifiedWorkerServiceClient } from '../../database/supabase';
import { verifyWompiEventChecksum } from './wompi.adapter';

export async function processWompiWebhook(
  payload: Record<string, unknown>,
  db = getVerifiedWorkerServiceClient()
): Promise<Record<string, unknown>> {
  const data = (payload.data as Record<string, unknown>) ?? {};
  const tx = (data.transaction as Record<string, unknown>) ?? {};
  const reference = String(tx.reference ?? '');
  const txId = String(tx.id ?? '');
  const status = String(tx.status ?? 'ERROR');
  const amountCents = Number(tx.amount_in_cents ?? 0);

  if (!reference) return { ok: false, code: 'MISSING_REFERENCE' };

  const { data: result, error } = await db.rpc('apply_wompi_settlement', {
    p_wompi_reference: reference,
    p_wompi_tx_id: txId,
    p_status: status,
    p_amount_cents: amountCents,
    p_payload: payload,
  });

  if (error) throw error;
  return (result as Record<string, unknown>) ?? { ok: true };
}

export async function handleWompiWebhookPost(req: Request, res: Response): Promise<void> {
  const env = getEnv();
  const payload = req.body as {
    event?: string;
    signature?: { properties?: string[]; checksum?: string };
    timestamp?: number;
    data?: Record<string, unknown>;
  };

  if (!verifyWompiEventChecksum(payload, env.WOMPI_EVENTS_SECRET)) {
    res.status(401).json({ error: 'INVALID_WOMPI_CHECKSUM' });
    return;
  }

  const result = await processWompiWebhook(payload as Record<string, unknown>);
  res.status(200).json(result);
}
