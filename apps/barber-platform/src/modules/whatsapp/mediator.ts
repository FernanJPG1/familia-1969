import { SupabaseClient } from '@supabase/supabase-js';
import { getEnv } from '../../config/env';
import { decryptWabaToken } from './crypto.vault';

export interface ResolvedChannel {
  barberId: string;
  shopName: string;
  publicPhone: string;
  mode: 'SHARED_PLATFORM' | 'DEDICATED_COEXISTENCE';
  replyPhoneNumberId: string;
  replyAccessToken: string;
  botEnabled: boolean;
  welcomeMessage: string | null;
  bookingConfirmationMessage: string | null;
  handoffMessage: string | null;
}

export function extractBarberSlugFromText(text: string): string | null {
  const match = text.trim().match(/RESERVAR-([a-z0-9-]+)/i);
  return match ? match[1].toLowerCase() : null;
}

export async function resolveInboundChannel(
  db: SupabaseClient,
  inboundPhoneNumberId: string,
  clientWaId: string,
  textBody: string,
  interactiveId?: string
): Promise<ResolvedChannel | null> {
  const env = getEnv();

  if (inboundPhoneNumberId !== env.PLATFORM_SHARED_WA_PHONE_ID) {
    const { data: channel } = await db
      .from('barber_whatsapp_channels')
      .select(
        'barber_id, mode, bot_enabled, welcome_message, booking_confirmation_message, handoff_message, waba_access_token_enc, waba_token_iv, waba_token_tag, barbers!inner(shop_name, public_phone)'
      )
      .eq('phone_number_id', inboundPhoneNumberId)
      .maybeSingle();

    if (!channel) return null;
    const barber = Array.isArray(channel.barbers) ? channel.barbers[0] : channel.barbers;
    const token =
      channel.waba_access_token_enc && channel.waba_token_iv && channel.waba_token_tag
        ? decryptWabaToken(
            Buffer.from(channel.waba_access_token_enc),
            Buffer.from(channel.waba_token_iv),
            Buffer.from(channel.waba_token_tag)
          )
        : env.META_SYSTEM_USER_TOKEN;

    return {
      barberId: channel.barber_id,
      shopName: barber.shop_name,
      publicPhone: barber.public_phone,
      mode: 'DEDICATED_COEXISTENCE',
      replyPhoneNumberId: inboundPhoneNumberId,
      replyAccessToken: token,
      botEnabled: channel.bot_enabled ?? true,
      welcomeMessage: channel.welcome_message ?? null,
      bookingConfirmationMessage: channel.booking_confirmation_message ?? null,
      handoffMessage: channel.handoff_message ?? null,
    };
  }

  let barberId: string | null = null;
  let shopName = 'Barbería';
  let publicPhone = '';

  if (interactiveId?.startsWith('CONFIRM_APT:') || interactiveId?.startsWith('CANCEL_APT:')) {
    const aptId = interactiveId.slice(interactiveId.indexOf(':') + 1);
    const { data: apt } = await db
      .from('appointments')
      .select('barber_id, barbers!inner(shop_name, public_phone), clients!inner(wa_id)')
      .eq('id', aptId)
      .eq('clients.wa_id', clientWaId)
      .maybeSingle();

    if (apt) {
      const barber = Array.isArray(apt.barbers) ? apt.barbers[0] : apt.barbers;
      barberId = apt.barber_id;
      shopName = barber.shop_name;
      publicPhone = barber.public_phone;
    }
  }

  const slug = !barberId ? extractBarberSlugFromText(textBody) : null;

  if (slug) {
    const { data: barber } = await db
      .from('barbers')
      .select('id, shop_name, public_phone')
      .eq('slug', slug)
      .maybeSingle();

    if (barber) {
      barberId = barber.id;
      shopName = barber.shop_name;
      publicPhone = barber.public_phone;

      await db.from('shared_channel_routes').upsert({
        client_wa_id: clientWaId,
        barber_id: barber.id,
        expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
      });
    }
  }

  if (!barberId) {
    const { data: route } = await db
      .from('shared_channel_routes')
      .select('barber_id, expires_at, barbers!inner(shop_name, public_phone)')
      .eq('client_wa_id', clientWaId)
      .gt('expires_at', new Date().toISOString())
      .maybeSingle();

    if (route) {
      const barber = Array.isArray(route.barbers) ? route.barbers[0] : route.barbers;
      barberId = route.barber_id;
      shopName = barber.shop_name;
      publicPhone = barber.public_phone;
    }
  }

  if (!barberId) return null;

  const { data: sharedChannel } = await db
    .from('barber_whatsapp_channels')
    .select('bot_enabled, welcome_message, booking_confirmation_message, handoff_message')
    .eq('barber_id', barberId)
    .maybeSingle();

  return {
    barberId,
    shopName,
    publicPhone,
    mode: 'SHARED_PLATFORM',
    replyPhoneNumberId: env.PLATFORM_SHARED_WA_PHONE_ID,
    replyAccessToken: env.META_SYSTEM_USER_TOKEN,
    botEnabled: sharedChannel?.bot_enabled ?? true,
    welcomeMessage: sharedChannel?.welcome_message ?? null,
    bookingConfirmationMessage: sharedChannel?.booking_confirmation_message ?? null,
    handoffMessage: sharedChannel?.handoff_message ?? null,
  };
}
