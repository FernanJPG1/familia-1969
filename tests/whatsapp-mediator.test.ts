import crypto from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import {
  buildQuotaHandoffReply,
  handleFsmTurn,
} from '../apps/barber-platform/src/modules/whatsapp/fsm';
import {
  processMetaWebhookPayload,
  verifyMetaWebhookSignature,
} from '../apps/barber-platform/src/modules/whatsapp/webhook.controller';
import { WhatsAppCloudAdapter } from '../apps/barber-platform/src/modules/whatsapp/cloud.adapter';

describe('WhatsApp mediator, webhook security, and FSM', () => {
  it('verifies X-Hub-Signature-256 and rejects tampered payloads', () => {
    const secret = 'test-meta-secret';
    const raw = Buffer.from(JSON.stringify({ object: 'whatsapp_business_account' }));
    const sig = 'sha256=' + crypto.createHmac('sha256', secret).update(raw).digest('hex');

    expect(verifyMetaWebhookSignature(raw, sig, secret)).toBe(true);
    expect(verifyMetaWebhookSignature(Buffer.from('tampered'), sig, secret)).toBe(false);
    expect(verifyMetaWebhookSignature(raw, undefined, secret)).toBe(false);
  });

  it('short-circuits statuses in memory with 0 DB hits and persists bot pause on smb_message_echoes', async () => {
    const upsertMock = vi.fn().mockResolvedValue({ error: null });
    const fromMock = vi.fn((table: string) => {
      if (table === 'barber_whatsapp_channels') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: { barber_id: 'barber-1' } }),
            }),
          }),
        };
      }
      if (table === 'whatsapp_sessions') {
        return { upsert: upsertMock };
      }
      throw new Error(`Unexpected DB hit on ${table}`);
    });

    const statusPayload = {
      entry: [{ changes: [{ field: 'messages', value: { metadata: { phone_number_id: 'pn-1' }, statuses: [{ id: 'w1', status: 'read' }] } }] }],
    };

    const statusResult = await processMetaWebhookPayload(statusPayload, {
      db: { from: fromMock } as never,
      adapter: new WhatsAppCloudAdapter({ postMessage: vi.fn() }),
    });
    expect(statusResult.droppedStatuses).toBe(1);
    expect(fromMock).not.toHaveBeenCalled();

    const echoPayload = {
      entry: [{ changes: [{ field: 'smb_message_echoes', value: { metadata: { phone_number_id: 'pn-1' }, message_echoes: [{ to: '573001112233' }] } }] }],
    };
    const echoResult = await processMetaWebhookPayload(echoPayload, {
      db: { from: fromMock } as never,
      adapter: new WhatsAppCloudAdapter({ postMessage: vi.fn() }),
    });
    expect(echoResult.processedEchoes).toBe(1);
    expect(upsertMock).toHaveBeenCalledOnce();
  });

  it('builds channel-aware QUOTA_HANDOFF replies and handles PARAR opt-out', async () => {
    const sharedReply = buildQuotaHandoffReply({
      barberId: 'b1',
      shopName: 'Barberia 1969',
      publicPhone: '3001234567',
      mode: 'SHARED_PLATFORM',
      replyPhoneNumberId: 'shared-1',
      replyAccessToken: 'tok',
    });
    expect(sharedReply).toContain('https://wa.me/573001234567');
    expect(sharedReply).not.toContain('tel:');

    const sendTextMock = vi.fn().mockResolvedValue('wamid-out');
    const upsertClientMock = vi.fn().mockResolvedValue({ error: null });
    const db = {
      from: () => ({ upsert: upsertClientMock }),
    } as never;
    const adapter = new WhatsAppCloudAdapter({
      postMessage: async (_p, _t, payload) => {
        sendTextMock(payload);
        return 'wamid-out';
      },
    });

    const res = await handleFsmTurn(
      db,
      adapter,
      {
        barberId: 'b1',
        shopName: 'Barberia 1969',
        publicPhone: '3001234567',
        mode: 'SHARED_PLATFORM',
        replyPhoneNumberId: 'shared-1',
        replyAccessToken: 'tok',
      },
      {
        wamid: 'w-in-1',
        clientWaId: '573009998877',
        clientName: 'Carlos',
        textBody: 'PARAR',
      }
    );
    expect(res.action).toBe('OPT_OUT');
    expect(upsertClientMock).toHaveBeenCalledOnce();
    expect(sendTextMock).toHaveBeenCalledOnce();
  });
});
