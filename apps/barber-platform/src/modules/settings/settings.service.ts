import crypto from 'node:crypto';
import { getBogotaIsoWeekKey, resolveBarberEntitlement } from '@familia1969/shared-domain';
import { createTenantClient } from '../../database/supabase';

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
