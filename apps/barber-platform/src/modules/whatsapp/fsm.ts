import { SupabaseClient } from '@supabase/supabase-js';
import { WhatsAppCloudAdapter } from './cloud.adapter';
import { ResolvedChannel } from './mediator';
import { MAX_INTERACTIVE_BODY_LENGTH, renderBotTemplate } from './templates';

export type FsmState =
  | 'IDLE'
  | 'AWAITING_BARBER_SLUG'
  | 'SELECTING_SERVICE'
  | 'SELECTING_SLOT'
  | 'CONFIRMING_BOOKING';

export interface FsmInboundInput {
  wamid: string;
  clientWaId: string;
  clientName: string;
  textBody: string;
  interactiveId?: string;
}

export function formatColombiaPhoneDisplay(rawPhone: string): string {
  const digits = rawPhone.replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('57')) {
    return `+57 ${digits.slice(2, 5)} ${digits.slice(5, 8)} ${digits.slice(8)}`;
  }
  if (digits.length === 10) {
    return `+57 ${digits.slice(0, 3)} ${digits.slice(3, 6)} ${digits.slice(6)}`;
  }
  return rawPhone || 'nuestro WhatsApp directo';
}

export function buildQuotaHandoffReply(channel: ResolvedChannel, clientName = 'Cliente'): string {
  const phoneDigits = channel.publicPhone.replace(/\D/g, '');
  const waLink = phoneDigits
    ? `https://wa.me/${phoneDigits.startsWith('57') ? phoneDigits : `57${phoneDigits}`}`
    : '';
  const formattedPhone = formatColombiaPhoneDisplay(channel.publicPhone);
  const defaultReply =
    channel.mode === 'SHARED_PLATFORM'
      ? `¡Hola! En ${channel.shopName} atendemos tu solicitud directamente con el barbero. ` +
        (waLink
          ? `Escríbele aquí: ${waLink} o llámalo al ${formattedPhone} para confirmar tu horario.`
          : `Comunícate al ${formattedPhone} para confirmar tu horario.`)
      : `¡Hola! Un barbero de ${channel.shopName} tomará tu solicitud personalmente en este chat en unos momentos.`;

  return renderBotTemplate(
    channel.handoffMessage,
    defaultReply,
    {
      cliente: clientName,
      barberia: channel.shopName,
      enlace: waLink || formattedPhone,
    },
    4096
  );
}

export async function handleFsmTurn(
  db: SupabaseClient,
  adapter: WhatsAppCloudAdapter,
  channel: ResolvedChannel,
  input: FsmInboundInput,
  now: Date = new Date()
): Promise<{ action: string }> {
  const normalizedText = input.textBody.trim().toUpperCase();

  // Client opt-out compliance (PARAR / STOP)
  if (normalizedText === 'PARAR' || normalizedText === 'STOP') {
    await db
      .from('clients')
      .upsert(
        {
          barber_id: channel.barberId,
          wa_id: input.clientWaId,
          name: input.clientName,
          whatsapp_opt_out_at: now.toISOString(),
        },
        { onConflict: 'barber_id,wa_id' }
      );
    await adapter.sendText(
      channel.replyPhoneNumberId,
      channel.replyAccessToken,
      input.clientWaId,
      'Has desactivado los recordatorios automáticos por WhatsApp. Si deseas volver a agendar, escríbenos cuando quieras.'
    );
    return { action: 'OPT_OUT' };
  }

  // Reminder quick-reply payloads work even when 24h shared route expired
  if (input.interactiveId?.startsWith('CONFIRM_APT:')) {
    await adapter.sendText(
      channel.replyPhoneNumberId,
      channel.replyAccessToken,
      input.clientWaId,
      `¡Gracias! Tu cita en ${channel.shopName} sigue confirmada. Te esperamos.`
    );
    return { action: 'REMINDER_CONFIRMED' };
  }

  if (input.interactiveId?.startsWith('CANCEL_APT:')) {
    const aptId = input.interactiveId.slice('CANCEL_APT:'.length);
    await db
      .from('appointments')
      .update({ status: 'CANCELLED' })
      .eq('id', aptId)
      .eq('barber_id', channel.barberId);

    await adapter.sendText(
      channel.replyPhoneNumberId,
      channel.replyAccessToken,
      input.clientWaId,
      `Tu cita en ${channel.shopName} ha sido cancelada. Escribe *agendar* si deseas elegir otro horario.`
    );
    return { action: 'REMINDER_CANCELLED' };
  }

  const { data: session } = await db
    .from('whatsapp_sessions')
    .select('fsm_state, draft_payload, bot_paused_until')
    .eq('barber_id', channel.barberId)
    .eq('client_wa_id', input.clientWaId)
    .maybeSingle();

  if (channel.botEnabled === false) {
    if (channel.mode === 'DEDICATED_COEXISTENCE') {
      return { action: 'PAUSED_SKIP' };
    }
    await adapter.sendText(
      channel.replyPhoneNumberId,
      channel.replyAccessToken,
      input.clientWaId,
      buildQuotaHandoffReply(channel, input.clientName)
    );
    return { action: 'BOT_DISABLED_HANDOFF' };
  }

  if (session?.bot_paused_until && new Date(session.bot_paused_until).getTime() > now.getTime()) {
    return { action: 'PAUSED_SKIP' };
  }

  const currentState: FsmState = (session?.fsm_state as FsmState) ?? 'IDLE';
  const draft = (session?.draft_payload as Record<string, string>) ?? {};

  if (currentState === 'IDLE' || normalizedText.startsWith('RESERVAR-')) {
    const { data: services } = await db
      .from('services')
      .select('id, name, price_cop, duration_minutes')
      .eq('barber_id', channel.barberId)
      .eq('is_active', true)
      .limit(10);

    if (!services || services.length === 0) {
      await adapter.sendText(
        channel.replyPhoneNumberId,
        channel.replyAccessToken,
        input.clientWaId,
        `Hola, bienvenido a ${channel.shopName}. Escríbenos directamente para consultar disponibilidad.`
      );
      return { action: 'NO_SERVICES' };
    }

    await db.from('whatsapp_sessions').upsert({
      barber_id: channel.barberId,
      client_wa_id: input.clientWaId,
      fsm_state: 'SELECTING_SERVICE',
      draft_payload: {},
      last_interaction_at: now.toISOString(),
    });

    const welcomeBody = renderBotTemplate(
      channel.welcomeMessage,
      '¡Hola {cliente}! Bienvenido a {barberia}. Selecciona el servicio que deseas agendar:',
      { cliente: input.clientName, barberia: channel.shopName },
      MAX_INTERACTIVE_BODY_LENGTH
    );

    await adapter.sendListMenu(
      channel.replyPhoneNumberId,
      channel.replyAccessToken,
      input.clientWaId,
      welcomeBody,
      'Ver servicios',
      services.map((s) => ({
        id: `SVC:${s.id}`,
        title: s.name,
        description: `$${Number(s.price_cop).toLocaleString('es-CO')} COP · ${s.duration_minutes} min`,
      }))
    );
    return { action: 'PROMPT_SERVICE' };
  }

  if (currentState === 'SELECTING_SERVICE' && input.interactiveId?.startsWith('SVC:')) {
    const serviceId = input.interactiveId.slice('SVC:'.length);
    const { data: svc } = await db
      .from('services')
      .select('name')
      .eq('id', serviceId)
      .eq('barber_id', channel.barberId)
      .maybeSingle();
    const serviceName = svc?.name ?? 'tu servicio';

    // Propose next 3 hourly slots starting next hour in Bogota
    const baseHour = new Date(now.getTime() + 2 * 60 * 60 * 1000);
    baseHour.setUTCMinutes(0, 0, 0);
    const slots = [0, 1, 2].map((offset) => {
      const slotTime = new Date(baseHour.getTime() + offset * 60 * 60 * 1000);
      const label = slotTime.toLocaleTimeString('es-CO', {
        timeZone: 'America/Bogota',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
      });
      return { id: `SLOT:${slotTime.toISOString()}`, title: label };
    });

    await db.from('whatsapp_sessions').upsert({
      barber_id: channel.barberId,
      client_wa_id: input.clientWaId,
      fsm_state: 'SELECTING_SLOT',
      draft_payload: { serviceId, serviceName },
      last_interaction_at: now.toISOString(),
    });

    await adapter.sendReplyButtons(
      channel.replyPhoneNumberId,
      channel.replyAccessToken,
      input.clientWaId,
      '¿Qué horario prefieres hoy?',
      slots
    );
    return { action: 'PROMPT_SLOT' };
  }

  if (currentState === 'SELECTING_SLOT' && input.interactiveId?.startsWith('SLOT:')) {
    const startsAt = input.interactiveId.slice('SLOT:'.length);
    const serviceId = draft.serviceId;
    if (!serviceId) {
      await db.from('whatsapp_sessions').upsert({
        barber_id: channel.barberId,
        client_wa_id: input.clientWaId,
        fsm_state: 'IDLE',
        draft_payload: {},
        last_interaction_at: now.toISOString(),
      });
      return { action: 'RESET_MISSING_SERVICE' };
    }

    const { data: booking } = await db.rpc('book_whatsapp_appointment', {
      p_barber_id: channel.barberId,
      p_client_wa_id: input.clientWaId,
      p_client_name: input.clientName,
      p_service_id: serviceId,
      p_starts_at: startsAt,
      p_source_wamid: input.wamid,
    });

    if (booking?.ok) {
      await db.from('whatsapp_sessions').upsert({
        barber_id: channel.barberId,
        client_wa_id: input.clientWaId,
        fsm_state: 'IDLE',
        draft_payload: {},
        last_interaction_at: now.toISOString(),
      });
      const slotDate = new Date(startsAt);
      const fecha = Number.isNaN(slotDate.getTime())
        ? ''
        : slotDate.toLocaleDateString('es-CO', {
            timeZone: 'America/Bogota',
            weekday: 'short',
            day: 'numeric',
            month: 'short',
          });
      const hora = Number.isNaN(slotDate.getTime())
        ? ''
        : slotDate.toLocaleTimeString('es-CO', {
            timeZone: 'America/Bogota',
            hour: '2-digit',
            minute: '2-digit',
            hour12: true,
          });
      const renderedConfirm = renderBotTemplate(
        channel.bookingConfirmationMessage,
        '¡Listo! Tu cita en {barberia} quedó confirmada.',
        {
          cliente: input.clientName,
          barberia: channel.shopName,
          servicio: draft.serviceName ?? 'tu servicio',
          fecha,
          hora,
        },
        4000
      );
      const confirmBody = /\bPARAR\b/i.test(renderedConfirm)
        ? renderedConfirm
        : `${renderedConfirm} Para cancelar recordatorios responde PARAR.`;

      await adapter.sendText(
        channel.replyPhoneNumberId,
        channel.replyAccessToken,
        input.clientWaId,
        confirmBody
      );
      return { action: 'BOOKED' };
    }

    if (booking?.code === 'QUOTA_HANDOFF') {
      await db.from('whatsapp_sessions').upsert({
        barber_id: channel.barberId,
        client_wa_id: input.clientWaId,
        fsm_state: 'IDLE',
        draft_payload: {},
        bot_paused_until:
          channel.mode === 'DEDICATED_COEXISTENCE'
            ? new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString()
            : null,
        last_interaction_at: now.toISOString(),
      });

      await adapter.sendText(
        channel.replyPhoneNumberId,
        channel.replyAccessToken,
        input.clientWaId,
        buildQuotaHandoffReply(channel, input.clientName)
      );
      return { action: 'QUOTA_HANDOFF' };
    }

    if (booking?.code === 'CLIENT_ACTIVE_LIMIT_REACHED') {
      await adapter.sendText(
        channel.replyPhoneNumberId,
        channel.replyAccessToken,
        input.clientWaId,
        `Ya tienes 2 citas activas programadas en ${channel.shopName}. Cancela una antes de agendar otra.`
      );
      return { action: 'CLIENT_ACTIVE_LIMIT_REACHED' };
    }

    await adapter.sendText(
      channel.replyPhoneNumberId,
      channel.replyAccessToken,
      input.clientWaId,
      'Ese horario acaba de ocuparse. Escribe *agendar* para elegir otro espacio disponible.'
    );
    return { action: 'SLOT_CONFLICT' };
  }

  return { action: 'IGNORED' };
}
