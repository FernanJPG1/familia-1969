import { PLANS, normalizeMrrCop } from '../shared';
import { Request, Response } from 'express';
import { getAdminEnv } from '../config/env';
import { AdminRequest, getAdminServiceDb } from '../middlewares/admin-auth';

export function getAdminPublicConfig(_req: Request, res: Response): void {
  const env = getAdminEnv();
  res.status(200).json({
    supabaseUrl: env.SUPABASE_URL,
    supabaseAnonKey: env.SUPABASE_ANON_KEY,
  });
}

export async function getAdminOverview(_req: AdminRequest, res: Response): Promise<void> {
  const db = getAdminServiceDb();
  const { data: barbers, error: barbersErr } = await db
    .from('barbers')
    .select('id, email, slug, shop_name, paid_plan, paid_until, is_vip_lifetime, renewal_mode, created_at')
    .order('created_at', { ascending: false });
  if (barbersErr) {
    res.status(500).json({ error: barbersErr.message });
    return;
  }

  const { data: channels, error: channelsErr } = await db
    .from('barber_whatsapp_channels')
    .select('barber_id, mode, connection_status, monthly_utility_count, utility_billing_month');
  if (channelsErr) {
    res.status(500).json({ error: channelsErr.message });
    return;
  }

  const { data: approvedTxs, error: txErr } = await db
    .from('billing_transactions')
    .select('barber_id, plan_slug, cycle, amount_cents')
    .eq('status', 'APPROVED');
  if (txErr) {
    res.status(500).json({ error: txErr.message });
    return;
  }

  let mrrCop = 0;
  for (const tx of approvedTxs ?? []) {
    mrrCop += normalizeMrrCop(
      tx.plan_slug as 'inicio' | 'premium',
      tx.cycle as 'monthly' | 'annual',
      Math.round(Number(tx.amount_cents) / 100)
    );
  }

  const vipUsed = (barbers ?? []).filter((b) => b.is_vip_lifetime).length;

  res.status(200).json({
    mrrCop,
    vipSeats: { used: vipUsed, max: null },
    barbers: barbers ?? [],
    channels: channels ?? [],
    plans: PLANS,
  });
}

export async function postVipSeat(req: AdminRequest, res: Response): Promise<void> {
  const { barber_id, grant, reason } = req.body as {
    barber_id: string;
    grant: boolean;
    reason: string;
  };

  if (!barber_id || typeof grant !== 'boolean' || !reason?.trim()) {
    res.status(400).json({ error: 'BARBER_ID_GRANT_AND_REASON_REQUIRED' });
    return;
  }

  const db = getAdminServiceDb();
  const { error } = await db.rpc('grant_or_revoke_vip_seat', {
    p_admin_id: req.adminUserId!,
    p_barber_id: barber_id,
    p_grant: grant,
    p_reason: reason.trim(),
  });

  if (error) {
    res.status(409).json({ error: error.message });
    return;
  }

  res.status(200).json({ ok: true });
}

export async function getAdminAuditLogs(_req: AdminRequest, res: Response): Promise<void> {
  const db = getAdminServiceDb();
  const { data, error } = await db
    .from('admin_audit_logs')
    .select('id, admin_user_id, target_barber_id, action, reason, created_at')
    .order('created_at', { ascending: false })
    .limit(100);
  if (error) {
    res.status(500).json({ error: error.message });
    return;
  }

  res.status(200).json({ logs: data ?? [] });
}
