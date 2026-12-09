-- FAMILIA 1969 — 0001_init_multi_tenant_schema.sql
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE TABLE IF NOT EXISTS public.barbers (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  slug TEXT UNIQUE NOT NULL,
  display_name TEXT NOT NULL,
  shop_name TEXT NOT NULL,
  public_phone TEXT NOT NULL DEFAULT '',
  work_schedule JSONB NOT NULL DEFAULT '{
    "mon": {"enabled": true, "open": "09:00", "close": "20:00", "lunch_start": "13:00", "lunch_end": "14:00"},
    "tue": {"enabled": true, "open": "09:00", "close": "20:00", "lunch_start": "13:00", "lunch_end": "14:00"},
    "wed": {"enabled": true, "open": "09:00", "close": "20:00", "lunch_start": "13:00", "lunch_end": "14:00"},
    "thu": {"enabled": true, "open": "09:00", "close": "20:00", "lunch_start": "13:00", "lunch_end": "14:00"},
    "fri": {"enabled": true, "open": "09:00", "close": "20:00", "lunch_start": "13:00", "lunch_end": "14:00"},
    "sat": {"enabled": true, "open": "09:00", "close": "19:00", "lunch_start": "13:00", "lunch_end": "14:00"},
    "sun": {"enabled": false, "open": "09:00", "close": "14:00", "lunch_start": null, "lunch_end": null}
  }'::jsonb,
  paid_plan TEXT NOT NULL DEFAULT 'basico' CHECK (paid_plan IN ('basico', 'inicio', 'premium')),
  paid_until TIMESTAMPTZ,
  is_vip_lifetime BOOLEAN NOT NULL DEFAULT FALSE,
  renewal_mode TEXT NOT NULL DEFAULT 'MANUAL_CHECKOUT' CHECK (renewal_mode IN ('MANUAL_CHECKOUT', 'AUTO_DEBIT_TOKEN')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION public.enforce_max_two_vip_seats()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE
  v_count INT;
BEGIN
  IF NEW.is_vip_lifetime THEN
    LOCK TABLE public.barbers IN SHARE ROW EXCLUSIVE MODE;
    SELECT COUNT(*) INTO v_count FROM public.barbers WHERE is_vip_lifetime = TRUE AND id <> NEW.id;
    IF v_count >= 2 THEN
      RAISE EXCEPTION 'VIP_SEAT_LIMIT_REACHED: Maximum 2 active VIP Lifetime seats allowed';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_max_two_vip_seats ON public.barbers;
CREATE TRIGGER trg_enforce_max_two_vip_seats
  BEFORE INSERT OR UPDATE OF is_vip_lifetime ON public.barbers
  FOR EACH ROW EXECUTE FUNCTION public.enforce_max_two_vip_seats();

CREATE TABLE IF NOT EXISTS public.services (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  barber_id UUID NOT NULL REFERENCES public.barbers(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  price_cop INTEGER NOT NULL CHECK (price_cop >= 0),
  duration_minutes INTEGER NOT NULL CHECK (duration_minutes BETWEEN 5 AND 480),
  buffer_minutes INTEGER NOT NULL DEFAULT 0 CHECK (buffer_minutes BETWEEN 0 AND 120),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.clients (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  barber_id UUID NOT NULL REFERENCES public.barbers(id) ON DELETE CASCADE,
  wa_id TEXT NOT NULL,
  name TEXT NOT NULL DEFAULT 'Cliente',
  whatsapp_opt_in_at TIMESTAMPTZ,
  whatsapp_opt_out_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (barber_id, wa_id)
);

CREATE TABLE IF NOT EXISTS public.appointments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  barber_id UUID NOT NULL REFERENCES public.barbers(id) ON DELETE CASCADE,
  client_id UUID REFERENCES public.clients(id) ON DELETE SET NULL,
  service_id UUID REFERENCES public.services(id) ON DELETE SET NULL,
  client_name TEXT NOT NULL,
  client_phone TEXT NOT NULL DEFAULT '',
  starts_at TIMESTAMPTZ NOT NULL,
  ends_at TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL DEFAULT 'CONFIRMED' CHECK (status IN ('CONFIRMED', 'COMPLETED', 'CANCELLED', 'NO_SHOW')),
  booking_origin TEXT NOT NULL DEFAULT 'MANUAL_BARBER' CHECK (booking_origin IN ('WHATSAPP_BOT', 'MANUAL_BARBER')),
  bogota_quota_week TEXT NOT NULL,
  source_wamid TEXT UNIQUE,
  reminder_wamid TEXT,
  reminder_claimed_at TIMESTAMPTZ,
  reminder_sent_at TIMESTAMPTZ,
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (ends_at > starts_at),
  EXCLUDE USING gist (barber_id WITH =, tstzrange(starts_at, ends_at, '[)') WITH &&) WHERE (status <> 'CANCELLED')
);

CREATE OR REPLACE FUNCTION public.prevent_appointment_quota_mutation()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.booking_origin IS DISTINCT FROM OLD.booking_origin
     OR NEW.bogota_quota_week IS DISTINCT FROM OLD.bogota_quota_week THEN
    RAISE EXCEPTION 'IMMUTABLE_QUOTA_FIELDS: booking_origin and bogota_quota_week cannot be modified';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_appointment_quota_mutation ON public.appointments;
CREATE TRIGGER trg_prevent_appointment_quota_mutation
  BEFORE UPDATE ON public.appointments
  FOR EACH ROW EXECUTE FUNCTION public.prevent_appointment_quota_mutation();

CREATE INDEX IF NOT EXISTS idx_appointments_quota_week
  ON public.appointments (barber_id, bogota_quota_week, booking_origin);
CREATE INDEX IF NOT EXISTS idx_appointments_due_reminders
  ON public.appointments (starts_at, reminder_sent_at, reminder_claimed_at);

CREATE TABLE IF NOT EXISTS public.barber_whatsapp_channels (
  barber_id UUID PRIMARY KEY REFERENCES public.barbers(id) ON DELETE CASCADE,
  mode TEXT NOT NULL DEFAULT 'SHARED_PLATFORM' CHECK (mode IN ('SHARED_PLATFORM', 'DEDICATED_COEXISTENCE')),
  phone_number_id TEXT UNIQUE,
  waba_id TEXT,
  display_phone TEXT,
  connection_status TEXT NOT NULL DEFAULT 'SHARED_PLATFORM' CHECK (connection_status IN ('SHARED_PLATFORM', 'EMBEDDED_PENDING', 'CONNECTED', 'TOKEN_REVOKED')),
  waba_access_token_enc BYTEA,
  waba_token_iv BYTEA,
  waba_token_tag BYTEA,
  encryption_key_version SMALLINT NOT NULL DEFAULT 1,
  utility_billing_month TEXT NOT NULL DEFAULT to_char(now() AT TIME ZONE 'America/Bogota', 'YYYY-MM'),
  monthly_utility_count INTEGER NOT NULL DEFAULT 0 CHECK (monthly_utility_count >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_wa_channels_phone_number_id
  ON public.barber_whatsapp_channels (phone_number_id);

CREATE TABLE IF NOT EXISTS public.whatsapp_sessions (
  barber_id UUID NOT NULL REFERENCES public.barbers(id) ON DELETE CASCADE,
  client_wa_id TEXT NOT NULL,
  fsm_state TEXT NOT NULL DEFAULT 'IDLE' CHECK (fsm_state IN ('IDLE', 'AWAITING_BARBER_SLUG', 'SELECTING_SERVICE', 'SELECTING_SLOT', 'CONFIRMING_BOOKING')),
  draft_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  bot_paused_until TIMESTAMPTZ,
  last_interaction_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (barber_id, client_wa_id)
);

CREATE TABLE IF NOT EXISTS public.shared_channel_routes (
  client_wa_id TEXT PRIMARY KEY,
  barber_id UUID NOT NULL REFERENCES public.barbers(id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS public.payment_sources (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  barber_id UUID NOT NULL REFERENCES public.barbers(id) ON DELETE CASCADE,
  wompi_payment_source_id TEXT NOT NULL,
  payment_type TEXT NOT NULL CHECK (payment_type IN ('CARD', 'NEQUI')),
  last4 TEXT NOT NULL DEFAULT '',
  acceptance_token_hash TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.billing_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  barber_id UUID NOT NULL REFERENCES public.barbers(id) ON DELETE CASCADE,
  plan_slug TEXT NOT NULL CHECK (plan_slug IN ('inicio', 'premium')),
  cycle TEXT NOT NULL CHECK (cycle IN ('monthly', 'annual')),
  cycle_key TEXT NOT NULL,
  wompi_reference TEXT UNIQUE NOT NULL,
  wompi_transaction_id TEXT,
  amount_cents BIGINT NOT NULL CHECK (amount_cents > 0),
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'APPROVED', 'DECLINED', 'VOIDED', 'ERROR')),
  raw_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  settled_at TIMESTAMPTZ
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_billing_active_cycle
  ON public.billing_transactions (barber_id, cycle_key)
  WHERE status IN ('PENDING', 'APPROVED');

CREATE TABLE IF NOT EXISTS public.webhook_events (
  wamid TEXT PRIMARY KEY,
  processing_status TEXT NOT NULL DEFAULT 'PROCESSING' CHECK (processing_status IN ('PROCESSING', 'COMPLETED')),
  lease_expires_at TIMESTAMPTZ NOT NULL DEFAULT (now() + interval '60 seconds'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.quota_rejection_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  barber_id UUID NOT NULL REFERENCES public.barbers(id) ON DELETE CASCADE,
  client_wa_id TEXT NOT NULL,
  bogota_quota_week TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.privacy_consent_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  barber_id UUID NOT NULL REFERENCES public.barbers(id) ON DELETE CASCADE,
  policy_version TEXT NOT NULL,
  consent_ip_hash TEXT NOT NULL DEFAULT '',
  accepted_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.admin_users (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT NOT NULL UNIQUE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.admin_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_user_id UUID NOT NULL REFERENCES public.admin_users(user_id),
  target_barber_id UUID REFERENCES public.barbers(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  reason TEXT NOT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Enable & Force RLS across all tables
ALTER TABLE public.barbers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.barbers FORCE ROW LEVEL SECURITY;
ALTER TABLE public.services ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.services FORCE ROW LEVEL SECURITY;
ALTER TABLE public.clients ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clients FORCE ROW LEVEL SECURITY;
ALTER TABLE public.appointments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.appointments FORCE ROW LEVEL SECURITY;
ALTER TABLE public.barber_whatsapp_channels ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.barber_whatsapp_channels FORCE ROW LEVEL SECURITY;
ALTER TABLE public.whatsapp_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.whatsapp_sessions FORCE ROW LEVEL SECURITY;
ALTER TABLE public.shared_channel_routes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shared_channel_routes FORCE ROW LEVEL SECURITY;
ALTER TABLE public.payment_sources ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_sources FORCE ROW LEVEL SECURITY;
ALTER TABLE public.billing_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.billing_transactions FORCE ROW LEVEL SECURITY;
ALTER TABLE public.webhook_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.webhook_events FORCE ROW LEVEL SECURITY;
ALTER TABLE public.quota_rejection_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.quota_rejection_events FORCE ROW LEVEL SECURITY;
ALTER TABLE public.privacy_consent_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.privacy_consent_logs FORCE ROW LEVEL SECURITY;
ALTER TABLE public.admin_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_users FORCE ROW LEVEL SECURITY;
ALTER TABLE public.admin_audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_audit_logs FORCE ROW LEVEL SECURITY;

-- Policies
CREATE POLICY barbers_owner_select ON public.barbers FOR SELECT TO authenticated USING (id = auth.uid());
CREATE POLICY barbers_owner_insert ON public.barbers FOR INSERT TO authenticated WITH CHECK (id = auth.uid());
CREATE POLICY barbers_owner_update ON public.barbers FOR UPDATE TO authenticated USING (id = auth.uid()) WITH CHECK (id = auth.uid());

CREATE POLICY services_owner_all ON public.services FOR ALL TO authenticated USING (barber_id = auth.uid()) WITH CHECK (barber_id = auth.uid());
CREATE POLICY clients_owner_all ON public.clients FOR ALL TO authenticated USING (barber_id = auth.uid()) WITH CHECK (barber_id = auth.uid());

CREATE POLICY appointments_owner_select ON public.appointments FOR SELECT TO authenticated USING (barber_id = auth.uid());
CREATE POLICY appointments_owner_insert ON public.appointments FOR INSERT TO authenticated WITH CHECK (barber_id = auth.uid() AND booking_origin = 'MANUAL_BARBER');
CREATE POLICY appointments_owner_update ON public.appointments FOR UPDATE TO authenticated USING (barber_id = auth.uid()) WITH CHECK (barber_id = auth.uid());

CREATE POLICY wa_channels_owner_select ON public.barber_whatsapp_channels FOR SELECT TO authenticated USING (barber_id = auth.uid());
CREATE POLICY wa_sessions_owner_select ON public.whatsapp_sessions FOR SELECT TO authenticated USING (barber_id = auth.uid());
CREATE POLICY payment_sources_owner_select ON public.payment_sources FOR SELECT TO authenticated USING (barber_id = auth.uid());

CREATE POLICY billing_tx_owner_select ON public.billing_transactions FOR SELECT TO authenticated USING (barber_id = auth.uid());
CREATE POLICY quota_rej_owner_select ON public.quota_rejection_events FOR SELECT TO authenticated USING (barber_id = auth.uid());

CREATE POLICY consent_owner_select ON public.privacy_consent_logs FOR SELECT TO authenticated USING (barber_id = auth.uid());
CREATE POLICY consent_owner_insert ON public.privacy_consent_logs FOR INSERT TO authenticated WITH CHECK (barber_id = auth.uid());

-- Column-level privileges preventing PostgREST privilege escalation ([design-1-1])
REVOKE UPDATE, DELETE ON public.barbers FROM authenticated;
GRANT UPDATE (display_name, shop_name, public_phone, work_schedule) ON public.barbers TO authenticated;

REVOKE SELECT (waba_access_token_enc, waba_token_iv, waba_token_tag) ON public.barber_whatsapp_channels FROM authenticated;
REVOKE DELETE ON public.appointments FROM authenticated;
REVOKE UPDATE, DELETE ON public.privacy_consent_logs FROM authenticated;
REVOKE UPDATE, DELETE ON public.billing_transactions FROM authenticated;
REVOKE UPDATE, DELETE ON public.quota_rejection_events FROM authenticated;
