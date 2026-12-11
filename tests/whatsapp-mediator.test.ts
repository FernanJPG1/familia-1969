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
import {
  renderBotTemplate,
  sanitizeBotTemplateInput,
} from '../apps/barber-platform/src/modules/whatsapp/templates';
import { WhatsAppCloudAdapter } from '../apps/barber-platform/src/modules/whatsapp/cloud.adapter';

const baseChannel = {
  barberId: 'b1',
  shopName: 'Barberia 1969',
  publicPhone: '3001234567',
  mode: 'SHARED_PLATFORM' as const,
  replyPhoneNumberId: 'shared-1',
  replyAccessToken: 'tok',
  botEnabled: true,
  welcomeMessage: null,
  bookingConfirmationMessage: null,
  handoffMessage: null,
};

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
    const sharedReply = buildQuotaHandoffReply(baseChannel);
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
      baseChannel,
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

  it('renders preset templates safely, falls back when blank, and enforces length caps', () => {
    expect(
      renderBotTemplate(null, 'Hola {cliente} de {barberia}', {
        cliente: 'Juan',
        barberia: 'Quiron',
      })
    ).toBe('Hola Juan de Quiron');

    expect(
      renderBotTemplate(
        'Bienvenido {cliente} a {barberia} ($& test)',
        'fallback',
        { cliente: '{barberia}', barberia: 'Quiron' },
        50
      )
    ).toBe('Bienvenido {barberia} a Quiron ($& test)');

    expect(sanitizeBotTemplateInput('   ')).toBeNull();
    expect(() => sanitizeBotTemplateInput('a'.repeat(501))).toThrow('TEMPLATE_TOO_LONG');
  });

  it('respects botEnabled = false per channel mode and renders custom welcome/confirmation messages', async () => {
    const sentPayloads: Array<Record<string, unknown>> = [];
    const adapter = new WhatsAppCloudAdapter({
      postMessage: async (_p, _t, payload) => {
        sentPayloads.push(payload);
        return 'wamid-out';
      },
    });

    const dbPaused = {
      from: () => ({
        select: () => ({
          eq: () => ({
            eq: () => ({ maybeSingle: async () => ({ data: null }) }),
          }),
        }),
      }),
    } as never;

    const dedicatedPaused = await handleFsmTurn(
      dbPaused,
      adapter,
      { ...baseChannel, mode: 'DEDICATED_COEXISTENCE', botEnabled: false },
      { wamid: 'w1', clientWaId: '573001112233', clientName: 'Ana', textBody: 'Hola' }
    );
    expect(dedicatedPaused.action).toBe('PAUSED_SKIP');
    expect(sentPayloads).toHaveLength(0);

    const sharedPaused = await handleFsmTurn(
      dbPaused,
      adapter,
      {
        ...baseChannel,
        botEnabled: false,
        handoffMessage: 'Hola {cliente}, escríbenos directo: {enlace}',
      },
      { wamid: 'w2', clientWaId: '573001112233', clientName: 'Ana', textBody: 'Hola' }
    );
    expect(sharedPaused.action).toBe('BOT_DISABLED_HANDOFF');
    expect((sentPayloads[0].text as { body: string }).body).toBe(
      'Hola Ana, escríbenos directo: https://wa.me/573001234567'
    );

    const dbBooking = {
      from: (table: string) => {
        if (table === 'whatsapp_sessions') {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  maybeSingle: async () => ({
                    data: {
                      fsm_state: 'SELECTING_SLOT',
                      draft_payload: { serviceId: 'svc-1', serviceName: 'Corte Clásico' },
                      bot_paused_until: null,
                    },
                  }),
                }),
              }),
            }),
            upsert: async () => ({ error: null }),
          };
        }
        throw new Error(`Unexpected table ${table}`);
      },
      rpc: async () => ({ data: { ok: true, appointment_id: 'apt-1' } }),
    } as never;

    const booked = await handleFsmTurn(
      dbBooking,
      adapter,
      {
        ...baseChannel,
        bookingConfirmationMessage: 'Confirmado {cliente}: {servicio} en {barberia} ({hora}).',
      },
      {
        wamid: 'w3',
        clientWaId: '573001112233',
        clientName: 'Ana',
        textBody: '',
        interactiveId: 'SLOT:2026-12-10T20:00:00.000Z',
      }
    );
    expect(booked.action).toBe('BOOKED');
    const confirmText = (sentPayloads[1].text as { body: string }).body;
    expect(confirmText).toContain('Confirmado Ana: Corte Clásico en Barberia 1969');
    expect(confirmText).toContain('PARAR.');
  });
});
