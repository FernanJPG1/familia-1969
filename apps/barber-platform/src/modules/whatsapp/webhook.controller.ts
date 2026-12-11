import crypto from 'node:crypto';
import { Request, Response } from 'express';
import { getEnv } from '../../config/env';
import { getVerifiedWorkerServiceClient } from '../../database/supabase';
import { AuthenticatedRequest } from '../../middlewares/auth.middleware';
import { WhatsAppCloudAdapter } from './cloud.adapter';
import { encryptWabaToken } from './crypto.vault';
import { handleFsmTurn } from './fsm';
import { resolveInboundChannel } from './mediator';

export function verifyMetaWebhookSignature(rawBody: Buffer, signatureHeader: string | undefined, appSecret: string): boolean {
  if (!signatureHeader || !signatureHeader.startsWith('sha256=')) {
    return false;
  }
  const expected = crypto.createHmac('sha256', appSecret).update(rawBody).digest('hex');
  const actual = signatureHeader.slice('sha256='.length);
  if (expected.length !== actual.length) return false;
  return crypto.timingSafeEqual(Buffer.from(expected, 'utf8'), Buffer.from(actual, 'utf8'));
}

export function handleMetaWebhookChallenge(req: Request, res: Response): void {
  const env = getEnv();
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];

  if (mode === 'subscribe' && token === env.META_WEBHOOK_VERIFY_TOKEN) {
    res.status(200).send(String(challenge ?? ''));
    return;
  }
  res.status(403).json({ error: 'WEBHOOK_VERIFY_FAILED' });
}

export async function processMetaWebhookPayload(
  payload: Record<string, unknown>,
  deps = {
    db: getVerifiedWorkerServiceClient(),
    adapter: new WhatsAppCloudAdapter(),
  }
): Promise<{ droppedStatuses: number; processedEchoes: number; processedMessages: number }> {
  const entries = (payload.entry as Array<Record<string, unknown>>) ?? [];
  let droppedStatuses = 0;
  let processedEchoes = 0;
  let processedMessages = 0;

  for (const entry of entries) {
    const changes = (entry.changes as Array<Record<string, unknown>>) ?? [];
    for (const change of changes) {
      const field = String(change.field ?? '');
      const value = (change.value as Record<string, unknown>) ?? {};
      const metadata = (value.metadata as Record<string, unknown>) ?? {};
      const phoneNumberId = String(metadata.phone_number_id ?? '');

      if (field === 'smb_message_echoes') {
        const echoes = (value.message_echoes as Array<Record<string, unknown>>) ?? [];
        if (echoes.length > 0 && phoneNumberId) {
          const { data: channel } = await deps.db
            .from('barber_whatsapp_channels')
            .select('barber_id')
            .eq('phone_number_id', phoneNumberId)
            .maybeSingle();

          if (channel) {
            const pausedUntil = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();
            for (const echo of echoes) {
              const clientWaId = String(echo.to ?? '');
              if (!clientWaId) continue;
              await deps.db.from('whatsapp_sessions').upsert({
                barber_id: channel.barber_id,
                client_wa_id: clientWaId,
                bot_paused_until: pausedUntil,
                last_interaction_at: new Date().toISOString(),
              });
              processedEchoes += 1;
            }
          }
        }
        continue;
      }

      const statuses = (value.statuses as Array<unknown>) ?? [];
      const messages = (value.messages as Array<Record<string, unknown>>) ?? [];
      if (statuses.length > 0 && messages.length === 0) {
        droppedStatuses += statuses.length;
        continue;
      }

      const contacts = (value.contacts as Array<Record<string, unknown>>) ?? [];
      const contactName = String((contacts[0]?.profile as Record<string, unknown>)?.name ?? 'Cliente');

      for (const msg of messages) {
        const wamid = String(msg.id ?? '');
        const from = String(msg.from ?? '');
        if (!wamid || !from || !phoneNumberId) continue;

        // 2-state lease deduplication: PROCESSING (60s) -> COMPLETED
        const { data: existing } = await deps.db
          .from('webhook_events')
          .select('processing_status, lease_expires_at')
          .eq('wamid', wamid)
          .maybeSingle();

        if (
          existing?.processing_status === 'COMPLETED' ||
          (existing?.processing_status === 'PROCESSING' &&
            new Date(existing.lease_expires_at).getTime() > Date.now())
        ) {
          continue;
        }

        await deps.db.from('webhook_events').upsert({
          wamid,
          processing_status: 'PROCESSING',
          lease_expires_at: new Date(Date.now() + 60 * 1000).toISOString(),
        });

        const textBody = String((msg.text as Record<string, unknown>)?.body ?? '');
        const interactive = msg.interactive as Record<string, unknown> | undefined;
        const interactiveId =
          String((interactive?.button_reply as Record<string, unknown>)?.id ?? '') ||
          String((interactive?.list_reply as Record<string, unknown>)?.id ?? '') ||
          undefined;

        const channel = await resolveInboundChannel(deps.db, phoneNumberId, from, textBody, interactiveId);
        if (channel) {
          await handleFsmTurn(deps.db, deps.adapter, channel, {
            wamid,
            clientWaId: from,
            clientName: contactName,
            textBody,
            interactiveId,
          });
        }

        await deps.db
          .from('webhook_events')
          .update({ processing_status: 'COMPLETED' })
          .eq('wamid', wamid);
        processedMessages += 1;
      }
    }
  }

  return { droppedStatuses, processedEchoes, processedMessages };
}

export async function handleMetaWebhookPost(req: Request, res: Response): Promise<void> {
  const env = getEnv();
  const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.from(JSON.stringify(req.body ?? {}));
  const sig = req.header('x-hub-signature-256');

  if (!verifyMetaWebhookSignature(rawBody, sig, env.META_APP_SECRET)) {
    res.status(401).json({ error: 'INVALID_META_SIGNATURE' });
    return;
  }

  const parsed = JSON.parse(rawBody.toString('utf8')) as Record<string, unknown>;
  await processMetaWebhookPayload(parsed);
  res.status(200).json({ ok: true });
}

export async function handleEmbeddedSignupConnect(req: AuthenticatedRequest, res: Response): Promise<void> {
  const env = getEnv();
  if (!env.META_COEXISTENCE_ENABLED) {
    res.status(503).json({ error: 'META_COEXISTENCE_DISABLED' });
    return;
  }

  const { code, phone_number_id, waba_id, display_phone } = req.body as {
    code?: string;
    phone_number_id?: string;
    waba_id?: string;
    display_phone?: string;
  };

  if (!code || !phone_number_id) {
    res.status(400).json({ error: 'CODE_AND_PHONE_NUMBER_ID_REQUIRED' });
    return;
  }

  const adapter = new WhatsAppCloudAdapter();
  const { accessToken } = await adapter.exchangeEmbeddedSignupCode(code);
  const { cipher, iv, tag } = encryptWabaToken(accessToken);

  const db = getVerifiedWorkerServiceClient();
  const { error } = await db.from('barber_whatsapp_channels').upsert({
    barber_id: req.barberId!,
    mode: 'DEDICATED_COEXISTENCE',
    phone_number_id,
    waba_id: waba_id ?? null,
    display_phone: display_phone ?? null,
    connection_status: 'CONNECTED',
    whatsapp_verified: true,
    whatsapp_verified_at: new Date().toISOString(),
    bot_enabled: true,
    waba_access_token_enc: `\\x${cipher.toString('hex')}`,
    waba_token_iv: `\\x${iv.toString('hex')}`,
    waba_token_tag: `\\x${tag.toString('hex')}`,
    encryption_key_version: 1,
    updated_at: new Date().toISOString(),
  });

  if (error) {
    res.status(409).json({ error: error.message });
    return;
  }

  res.status(200).json({ ok: true, mode: 'DEDICATED_COEXISTENCE', connection_status: 'CONNECTED' });
}
