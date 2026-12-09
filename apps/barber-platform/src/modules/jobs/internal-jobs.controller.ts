import crypto from 'node:crypto';
import { NextFunction, Request, Response } from 'express';
import { getEnv } from '../../config/env';
import { getVerifiedWorkerServiceClient } from '../../database/supabase';
import { WhatsAppCloudAdapter } from '../whatsapp/cloud.adapter';

export function verifyInternalCronHmac(req: Request, res: Response, next: NextFunction): void {
  const env = getEnv();
  const sig = req.header('x-internal-cron-signature') ?? '';
  const bearer = req.header('authorization') ?? '';
  const expectedToken = env.INTERNAL_CRON_HMAC_SECRET;

  if (!expectedToken) {
    res.status(503).json({ error: 'CRON_SECRET_UNCONFIGURED' });
    return;
  }

  if (bearer === `Bearer ${expectedToken}`) {
    next();
    return;
  }

  const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.from(JSON.stringify(req.body ?? {}));
  const computed = crypto.createHmac('sha256', expectedToken).update(raw).digest('hex');
  if (sig.length === computed.length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(computed))) {
    next();
    return;
  }

  res.status(401).json({ error: 'INVALID_INTERNAL_CRON_SIGNATURE' });
}

export async function dispatchDueReminders(_req: Request, res: Response): Promise<void> {
  const env = getEnv();
  const db = getVerifiedWorkerServiceClient();
  const adapter = new WhatsAppCloudAdapter();

  const { data: claimed, error } = await db.rpc('claim_due_utility_reminders', { p_limit: 50 });
  if (error) {
    res.status(500).json({ error: error.message });
    return;
  }

  let sent = 0;
  for (const row of (claimed as Array<{
    appointment_id: string;
    shop_name: string;
    client_wa_id: string;
    starts_at: string;
    service_name: string;
  }>) ?? []) {
    const timeLabel = new Date(row.starts_at).toLocaleTimeString('es-CO', {
      timeZone: 'America/Bogota',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });

    const wamid = await adapter.sendReplyButtons(
      env.PLATFORM_SHARED_WA_PHONE_ID,
      env.META_SYSTEM_USER_TOKEN,
      row.client_wa_id,
      `Recordatorio de ${row.shop_name}: tienes ${row.service_name} hoy a las ${timeLabel}.`,
      [
        { id: `CONFIRM_APT:${row.appointment_id}`, title: 'Confirmar asistencia' },
        { id: `CANCEL_APT:${row.appointment_id}`, title: 'Cancelar cita' },
      ]
    );

    await db
      .from('appointments')
      .update({ reminder_sent_at: new Date().toISOString(), reminder_wamid: wamid })
      .eq('id', row.appointment_id);
    sent += 1;
  }

  res.status(200).json({ ok: true, sent });
}

export async function reconcileBilling(_req: Request, res: Response): Promise<void> {
  const db = getVerifiedWorkerServiceClient();
  const expiredCutoff = new Date(Date.now() - 45 * 60 * 1000).toISOString();

  await db
    .from('billing_transactions')
    .update({ status: 'VOIDED', settled_at: new Date().toISOString() })
    .eq('status', 'PENDING')
    .lt('created_at', expiredCutoff);

  res.status(200).json({ ok: true });
}
