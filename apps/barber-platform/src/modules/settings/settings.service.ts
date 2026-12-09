import crypto from 'node:crypto';
import { getBogotaIsoWeekKey, resolveBarberEntitlement } from '../../shared';
import { getEnv } from '../../config/env';
import { createTenantClient, getVerifiedWorkerServiceClient } from '../../database/supabase';
import { WhatsAppCloudAdapter } from '../whatsapp/cloud.adapter';

const pendingOtpStore = new Map<string, { code: string; expiresAt: number }>();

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
    .select('mode, connection_status, display_phone, monthly_utility_count, utility_billing_month')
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
  patch: Partial<{ display_name: string; shop_name: string; public_phone: string; work_schedule: Record<string, unknown> }>
) {
  const db = createTenantClient(accessToken);
  const { data, error } = await db
    .from('barbers')
    .update(patch)
    .eq('id', barberId)
    .select()
    .single();
  if (error) throw error;
  return data;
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
  const code = String(crypto.randomInt(100000, 999999));
  pendingOtpStore.set(`${barberId}:${channel}`, {
    code,
    expiresAt: Date.now() + 10 * 60_000,
  });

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
        to: [target],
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
  const normalizedPhone = target.replace(/\D/g, '');
  const waTarget = normalizedPhone.startsWith('57') ? normalizedPhone : `57${normalizedPhone}`;
  await adapter.sendText(
    env.PLATFORM_SHARED_WA_PHONE_ID,
    env.META_SYSTEM_USER_TOKEN,
    waTarget,
    `Tu código de verificación FAMILIA 1969 es: ${code}. Expira en 10 minutos.`
  );
  return { sent: true, channel };
}

export function confirmVerificationCode(
  barberId: string,
  channel: 'email' | 'whatsapp',
  code: string
): boolean {
  const key = `${barberId}:${channel}`;
  const record = pendingOtpStore.get(key);
  if (!record || record.expiresAt < Date.now()) {
    return false;
  }
  if (record.code !== code.trim()) {
    return false;
  }
  pendingOtpStore.delete(key);
  return true;
}
