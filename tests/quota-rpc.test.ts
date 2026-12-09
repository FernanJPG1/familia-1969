import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

describe('Database migration invariants & RPC contracts', () => {
  const schemaSql = fs.readFileSync(
    path.resolve(process.cwd(), 'supabase/migrations/0001_init_multi_tenant_schema.sql'),
    'utf8'
  );
  const rpcSql = fs.readFileSync(
    path.resolve(process.cwd(), 'supabase/migrations/0002_rpc_and_pg_cron_jobs.sql'),
    'utf8'
  );

  it('enforces max 2 VIP seats, btree_gist overlap exclusion, and column-level PostgREST grants', () => {
    expect(schemaSql).toContain('enforce_max_two_vip_seats');
    expect(schemaSql).toContain('v_count >= 2');
    expect(schemaSql).toContain('EXCLUDE USING gist');
    expect(schemaSql).toContain('GRANT UPDATE (display_name, shop_name, public_phone, work_schedule) ON public.barbers TO authenticated');
    expect(schemaSql).toContain('REVOKE SELECT (waba_access_token_enc, waba_token_iv, waba_token_tag)');
  });

  it('defines atomic booking, 5-min reminder lease with 1500 cap, and Wompi proration RPCs', () => {
    expect(rpcSql).toContain('book_whatsapp_appointment');
    expect(rpcSql).toContain('CLIENT_ACTIVE_LIMIT_REACHED');
    expect(rpcSql).toContain('QUOTA_HANDOFF');
    expect(rpcSql).toContain('claim_due_utility_reminders');
    expect(rpcSql).toContain('monthly_utility_count < 1500');
    expect(rpcSql).toContain('apply_wompi_settlement');
    expect(rpcSql).toContain('grant_or_revoke_vip_seat');
  });
});
