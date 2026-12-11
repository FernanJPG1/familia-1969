import crypto from 'node:crypto';
import { getBogotaIsoWeekKey, resolveBarberEntitlement } from '../../shared';
import { getEnv } from '../../config/env';
import { createTenantClient, getVerifiedWorkerServiceClient } from '../../database/supabase';
import { WhatsAppCloudAdapter } from '../whatsapp/cloud.adapter';
import { MAX_INTERACTIVE_BODY_LENGTH, normalizeColombiaWaId, renderBotTemplate, sanitizeBotTemplateInput } from '../whatsapp/templates';

const OTP_MAX_ATTEMPTS = 5;

function hashOtpCode(barberId: string, code: string): string {
  return crypto.createHash('sha256').update(`${barberId}:${code}`).digest('hex');
}

function slugifyShopName(name: string): string {
  const base = name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
  return `${base || 'barberia'}-${crypto.randomBytes(2).toString('hex')}`;
}

export async function createBarberProfile(
  accessToken: string,
  barberId: string,
  email: string,
  input: { display_name: string; shop_name: string; public_phone: string }
) {
  const db = createTenantClient(accessToken);
  const slug = slugifyShopName(input.shop_name);

  const { data: barber, error } = await db
    .from('barbers')
    .insert({
      id: barberId,
      email,
      slug,
      display_name: input.display_name.trim(),
      shop_name: input.shop_name.trim(),
      public_phone: input.public_phone.trim(),
    })
    .select()
    .single();

  if (error) throw error;

  const serviceDb = getVerifiedWorkerServiceClient();
  await serviceDb.from('barber_whatsapp_channels').upsert({
    barber_id: barberId,
    mode: 'SHARED_PLATFORM',
    connection_status: 'SHARED_PLATFORM',
  });

  return barber;
}

export async function registerNewBarberWithProfile(input: {
  email: string;
  password: string;
  display_name: string;
  shop_name: string;
  public_phone: string;
  policy_version: string;
  ip: string;
}) {
  const serviceDb = getVerifiedWorkerServiceClient();
  const email = input.email.trim().toLowerCase();

  const { data: created, error: authErr } = await serviceDb.auth.admin.createUser({
    email,
    password: input.password,
    email_confirm: true,
    user_metadata: {
      display_name: input.display_name.trim(),
      shop_name: input.shop_name.trim(),
    },
  });

  if (authErr || !created.user) {
    throw new Error(authErr?.message ?? 'AUTH_REGISTER_FAILED');
  }

  const barberId = created.user.id;
  const slug = slugifyShopName(input.shop_name);

  const { data: barber, error: barberErr } = await serviceDb
    .from('barbers')
    .insert({
      id: barberId,
      email,
      slug,
      display_name: input.display_name.trim(),
      shop_name: input.shop_name.trim(),
      public_phone: input.public_phone.trim(),
    })
    .select()
    .single();

  if (barberErr) {
    await serviceDb.auth.admin.deleteUser(barberId);
    throw new Error(barberErr.message);
  }

  await serviceDb.from('barber_whatsapp_channels').upsert({
    barber_id: barberId,
    mode: 'SHARED_PLATFORM',
    connection_status: 'SHARED_PLATFORM',
  });

  const ipHash = crypto.createHash('sha256').update(input.ip).digest('hex');
  await serviceDb.from('privacy_consent_logs').insert({
    barber_id: barberId,
    policy_version: input.policy_version,
    consent_ip_hash: ipHash,
  });

  return barber;
}

export async function getBarberProfileAndQuota(accessToken: string, barberId: string) {
  const db = createTenantClient(accessToken);
  const { data: barber, error } = await db
    .from('barbers')
    .select('id, email, slug, display_name, shop_name, public_phone, work_schedule, paid_plan, paid_until, is_vip_lifetime, renewal_mode')
    .eq('id', barberId)
    .maybeSingle();
  if (error) throw error;
  if (!barber) return null;

  const { data: channel } = await db
    .from('barber_whatsapp_channels')
    .select(
      'mode, connection_status, display_phone, monthly_utility_count, utility_billing_month, whatsapp_verified, verified_phone_e164, whatsapp_verified_at, bot_enabled, welcome_message, booking_confirmation_message, handoff_message'
    )
    .eq('barber_id', barberId)
    .maybeSingle();

  const currentWeek = getBogotaIsoWeekKey();
  const { count } = await db
    .from('appointments')
    .select('id', { count: 'exact', head: true })
    .eq('barber_id', barberId)
    .eq('bogota_quota_week', currentWeek)
    .eq('booking_origin', 'WHATSAPP_BOT');

  const entitlement = resolveBarberEntitlement({
    isVipLifetime: barber.is_vip_lifetime,
    paidPlan: barber.paid_plan,
    paidUntil: barber.paid_until,
  });

  return {
    barber,
    channel,
    quota: {
      week: currentWeek,
      used: count ?? 0,
      limit: entitlement.weeklyBotLimit,
      effectivePlan: entitlement.effectivePlan,
      inGrace: entitlement.inGrace,
      remindersEnabled: entitlement.remindersEnabled,
    },
  };
}

export async function updateBarberSettings(
  accessToken: string,
  barberId: string,
  rawPatch: Record<string, unknown>
) {
  const db = createTenantClient(accessToken);
  const serviceDb = getVerifiedWorkerServiceClient();

  const barberPatch: Record<string, unknown> = {};
  if (typeof rawPatch.display_name === 'string') barberPatch.display_name = rawPatch.display_name.trim();
  if (typeof rawPatch.shop_name === 'string') barberPatch.shop_name = rawPatch.shop_name.trim();
  if (typeof rawPatch.public_phone === 'string') barberPatch.public_phone = rawPatch.public_phone.trim();
  if (rawPatch.work_schedule && typeof rawPatch.work_schedule === 'object' && !Array.isArray(rawPatch.work_schedule)) {
    barberPatch.work_schedule = rawPatch.work_schedule;
  }

  const channelPatch: Record<string, unknown> = {};
  if (typeof rawPatch.bot_enabled === 'boolean') channelPatch.bot_enabled = rawPatch.bot_enabled;
  if ('welcome_message' in rawPatch) channelPatch.welcome_message = sanitizeBotTemplateInput(rawPatch.welcome_message);
  if ('booking_confirmation_message' in rawPatch) {
    channelPatch.booking_confirmation_message = sanitizeBotTemplateInput(rawPatch.booking_confirmation_message);
  }
  if ('handoff_message' in rawPatch) channelPatch.handoff_message = sanitizeBotTemplateInput(rawPatch.handoff_message);

  if (typeof barberPatch.public_phone === 'string') {
    const newE164 = normalizeColombiaWaId(barberPatch.public_phone);
    const { data: existingChannel } = await serviceDb
      .from('barber_whatsapp_channels')
      .select('verified_phone_e164')
      .eq('barber_id', barberId)
      .maybeSingle();

    const oldE164 = existingChannel?.verified_phone_e164;
    if (oldE164 && oldE164 !== newE164) {
      await serviceDb
        .from('shared_channel_routes')
        .delete()
        .eq('client_wa_id', oldE164)
        .eq('barber_id', barberId);
      channelPatch.whatsapp_verified = false;
      channelPatch.verified_phone_e164 = null;
    }
  }

  let updatedBarber = null;
  if (Object.keys(barberPatch).length > 0) {
    const { data, error } = await db
      .from('barbers')
      .update(barberPatch)
      .eq('id', barberId)
      .select()
      .single();
    if (error) throw error;
    updatedBarber = data;
  } else {
    const { data, error } = await db.from('barbers').select().eq('id', barberId).single();
    if (error) throw error;
    updatedBarber = data;
  }

  if (Object.keys(channelPatch).length > 0) {
    channelPatch.updated_at = new Date().toISOString();
    const { error: chErr } = await serviceDb
      .from('barber_whatsapp_channels')
      .update(channelPatch)
      .eq('barber_id', barberId);
    if (chErr) throw chErr;
  }

  return updatedBarber;
}

export async function recordBarberConsent(
  accessToken: string,
  barberId: string,
  policyVersion: string,
  ip: string
) {
  const db = createTenantClient(accessToken);
  const ipHash = crypto.createHash('sha256').update(ip).digest('hex');
  const { error } = await db.from('privacy_consent_logs').insert({
    barber_id: barberId,
    policy_version: policyVersion,
    consent_ip_hash: ipHash,
  });
  if (error) throw error;
}

export async function sendVerificationCode(
  barberId: string,
  channel: 'email' | 'whatsapp',
  target: string
): Promise<{ sent: boolean; channel: string }> {
  const env = getEnv();
  const serviceDb = getVerifiedWorkerServiceClient();
  const code = String(crypto.randomInt(100000, 999999));
  const targetNormalized =
    channel === 'whatsapp' ? normalizeColombiaWaId(target) : target.trim().toLowerCase();

  if (!targetNormalized) {
    throw new Error('INVALID_TARGET');
  }

  const expiresAt = new Date(Date.now() + 10 * 60_000).toISOString();
  const { error: challengeErr } = await serviceDb.from('verification_challenges').insert({
    barber_id: barberId,
    channel,
    target_normalized: targetNormalized,
    code_hash: hashOtpCode(barberId, code),
    expires_at: expiresAt,
  });
  if (challengeErr) throw challengeErr;

  if (channel === 'email') {
    if (!env.RESEND_API_KEY) {
      throw new Error('EMAIL_PROVIDER_NOT_CONFIGURED');
    }
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.RESEND_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: 'FAMILIA 1969 <noreply@familia1969.com>',
        to: [targetNormalized],
        subject: `Tu código de verificación FAMILIA 1969: ${code}`,
        html: `<p>Tu código de verificación es: <strong>${code}</strong>. Expira en 10 minutos.</p>`,
      }),
    });
    if (!res.ok) {
      const txt = await res.text();
      throw new Error(`RESEND_ERROR: ${txt}`);
    }
    return { sent: true, channel };
  }

  if (!env.META_SYSTEM_USER_TOKEN || !env.PLATFORM_SHARED_WA_PHONE_ID) {
    throw new Error('WHATSAPP_PROVIDER_NOT_CONFIGURED');
  }
  const adapter = new WhatsAppCloudAdapter();
  await adapter.sendText(
    env.PLATFORM_SHARED_WA_PHONE_ID,
    env.META_SYSTEM_USER_TOKEN,
    targetNormalized,
    `Tu código de verificación FAMILIA 1969 es: ${code}. Expira en 10 minutos.`
  );
  return { sent: true, channel };
}

export async function confirmVerificationCode(
  barberId: string,
  channel: 'email' | 'whatsapp',
  code: string
): Promise<{ verified: boolean; botEnabled?: boolean; welcomeSent?: boolean }> {
  const serviceDb = getVerifiedWorkerServiceClient();
  const nowIso = new Date().toISOString();

  const { data: challenge } = await serviceDb
    .from('verification_challenges')
    .select('id, target_normalized, code_hash, attempts')
    .eq('barber_id', barberId)
    .eq('channel', channel)
    .is('consumed_at', null)
    .gt('expires_at', nowIso)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (!challenge || challenge.attempts >= OTP_MAX_ATTEMPTS) {
    return { verified: false };
  }

  const candidateHash = Buffer.from(hashOtpCode(barberId, code.trim()), 'utf8');
  const storedHash = Buffer.from(challenge.code_hash, 'utf8');
  const matches =
    candidateHash.length === storedHash.length && crypto.timingSafeEqual(candidateHash, storedHash);

  if (!matches) {
    await serviceDb
      .from('verification_challenges')
      .update({ attempts: challenge.attempts + 1 })
      .eq('id', challenge.id);
    return { verified: false };
  }

  const { data: consumed } = await serviceDb
    .from('verification_challenges')
    .update({ consumed_at: nowIso })
    .eq('id', challenge.id)
    .is('consumed_at', null)
    .select('id')
    .maybeSingle();

  if (!consumed) {
    return { verified: false };
  }

  if (channel !== 'whatsapp') {
    return { verified: true };
  }

  const verifiedAt = new Date().toISOString();
  await serviceDb
    .from('barber_whatsapp_channels')
    .upsert({
      barber_id: barberId,
      whatsapp_verified: true,
      verified_phone_e164: challenge.target_normalized,
      whatsapp_verified_at: verifiedAt,
      bot_enabled: true,
      updated_at: verifiedAt,
    });

  await serviceDb.from('shared_channel_routes').upsert({
    client_wa_id: challenge.target_normalized,
    barber_id: barberId,
    expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
  });

  const env = getEnv();
  let welcomeSent = false;
  if (env.META_SYSTEM_USER_TOKEN && env.PLATFORM_SHARED_WA_PHONE_ID) {
    try {
      const [{ data: barber }, { data: ch }, { data: services }] = await Promise.all([
        serviceDb.from('barbers').select('display_name, shop_name').eq('id', barberId).maybeSingle(),
        serviceDb.from('barber_whatsapp_channels').select('welcome_message').eq('barber_id', barberId).maybeSingle(),
        serviceDb
          .from('services')
          .select('id, name, price_cop, duration_minutes')
          .eq('barber_id', barberId)
          .eq('is_active', true)
          .limit(10),
      ]);

      const adapter = new WhatsAppCloudAdapter();
      const shopName = barber?.shop_name ?? 'tu barbería';
      const displayName = barber?.display_name ?? 'Barbero';

      if (services && services.length > 0) {
        await serviceDb.from('whatsapp_sessions').upsert({
          barber_id: barberId,
          client_wa_id: challenge.target_normalized,
          fsm_state: 'SELECTING_SERVICE',
          draft_payload: {},
          last_interaction_at: verifiedAt,
        });
        const welcomeBody = renderBotTemplate(
          ch?.welcome_message ?? null,
          '¡Bot activado en {barberia}! Hola {cliente}, ya puedes probar tu bot aquí mismo. Selecciona un servicio:',
          { cliente: displayName, barberia: shopName },
          MAX_INTERACTIVE_BODY_LENGTH
        );
        await adapter.sendListMenu(
          env.PLATFORM_SHARED_WA_PHONE_ID,
          env.META_SYSTEM_USER_TOKEN,
          challenge.target_normalized,
          welcomeBody,
          'Ver servicios',
          services.map((s) => ({
            id: `SVC:${s.id}`,
            title: s.name,
            description: `$${Number(s.price_cop).toLocaleString('es-CO')} COP · ${s.duration_minutes} min`,
          }))
        );
      } else {
        await adapter.sendText(
          env.PLATFORM_SHARED_WA_PHONE_ID,
          env.META_SYSTEM_USER_TOKEN,
          challenge.target_normalized,
          `¡Listo! Tu bot de ${shopName} ya está activo. Agrega al menos un servicio en tu panel para que los clientes puedan agendar.`
        );
      }
      welcomeSent = true;
    } catch {
      // Verification succeeded even if Meta 24h window blocks proactive welcome
      welcomeSent = false;
    }
  }

  return { verified: true, botEnabled: true, welcomeSent };
}
