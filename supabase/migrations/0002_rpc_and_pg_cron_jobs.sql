-- FAMILIA 1969 — 0002_rpc_and_pg_cron_jobs.sql
CREATE OR REPLACE FUNCTION public.get_bogota_iso_week(p_ts TIMESTAMPTZ DEFAULT now())
RETURNS TEXT LANGUAGE sql IMMUTABLE AS $$
  SELECT to_char(p_ts AT TIME ZONE 'America/Bogota', 'IYYY-"W"IW');
$$;

CREATE OR REPLACE FUNCTION public.resolve_barber_entitlement(
  p_barber_id UUID,
  p_now TIMESTAMPTZ DEFAULT now()
)
RETURNS TABLE (
  effective_plan TEXT,
  weekly_limit INT,
  reminders_enabled BOOLEAN,
  in_grace BOOLEAN
)
LANGUAGE plpgsql STABLE SECURITY DEFINER AS $$
DECLARE
  v_barber RECORD;
BEGIN
  SELECT is_vip_lifetime, paid_plan, paid_until
  INTO v_barber
  FROM public.barbers
  WHERE id = p_barber_id;

  IF NOT FOUND THEN
    RETURN QUERY SELECT 'basico'::TEXT, 7, FALSE, FALSE;
    RETURN;
  END IF;

  IF v_barber.is_vip_lifetime THEN
    RETURN QUERY SELECT 'vip_lifetime'::TEXT, 2147483647, TRUE, FALSE;
    RETURN;
  END IF;

  IF v_barber.paid_plan IN ('inicio', 'premium')
     AND v_barber.paid_until IS NOT NULL
     AND p_now < (v_barber.paid_until + interval '3 days') THEN
    RETURN QUERY SELECT
      v_barber.paid_plan,
      CASE WHEN v_barber.paid_plan = 'premium' THEN 2147483647 ELSE 25 END,
      TRUE,
      (p_now >= v_barber.paid_until);
    RETURN;
  END IF;

  RETURN QUERY SELECT 'basico'::TEXT, 7, FALSE, FALSE;
END;
$$;

CREATE OR REPLACE FUNCTION public.book_whatsapp_appointment(
  p_barber_id UUID,
  p_client_wa_id TEXT,
  p_client_name TEXT,
  p_service_id UUID,
  p_starts_at TIMESTAMPTZ,
  p_source_wamid TEXT
)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
  v_ent RECORD;
  v_service RECORD;
  v_client_id UUID;
  v_week TEXT := public.get_bogota_iso_week(p_starts_at);
  v_bot_count INT;
  v_active_client_count INT;
  v_ends_at TIMESTAMPTZ;
  v_apt_id UUID;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext(p_barber_id::text || ':' || v_week));

  SELECT * INTO v_ent FROM public.resolve_barber_entitlement(p_barber_id, now());

  SELECT id, duration_minutes, buffer_minutes INTO v_service
  FROM public.services
  WHERE id = p_service_id AND barber_id = p_barber_id AND is_active = TRUE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'SERVICE_NOT_FOUND');
  END IF;

  INSERT INTO public.clients (barber_id, wa_id, name, whatsapp_opt_in_at)
  VALUES (p_barber_id, p_client_wa_id, p_client_name, now())
  ON CONFLICT (barber_id, wa_id)
  DO UPDATE SET name = EXCLUDED.name, whatsapp_opt_in_at = COALESCE(public.clients.whatsapp_opt_in_at, now())
  RETURNING id INTO v_client_id;

  SELECT COUNT(*) INTO v_active_client_count
  FROM public.appointments
  WHERE barber_id = p_barber_id
    AND client_id = v_client_id
    AND booking_origin = 'WHATSAPP_BOT'
    AND status = 'CONFIRMED'
    AND starts_at >= now();

  IF v_active_client_count >= 2 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'CLIENT_ACTIVE_LIMIT_REACHED');
  END IF;

  SELECT COUNT(*) INTO v_bot_count
  FROM public.appointments
  WHERE barber_id = p_barber_id
    AND bogota_quota_week = v_week
    AND booking_origin = 'WHATSAPP_BOT';

  IF v_bot_count >= v_ent.weekly_limit THEN
    INSERT INTO public.quota_rejection_events (barber_id, client_wa_id, bogota_quota_week)
    VALUES (p_barber_id, p_client_wa_id, v_week);

    RETURN jsonb_build_object(
      'ok', false,
      'code', 'QUOTA_HANDOFF',
      'effective_plan', v_ent.effective_plan,
      'used', v_bot_count,
      'limit', v_ent.weekly_limit
    );
  END IF;

  v_ends_at := p_starts_at + ((v_service.duration_minutes + v_service.buffer_minutes) * interval '1 minute');

  INSERT INTO public.appointments (
    barber_id, client_id, service_id, client_name, client_phone,
    starts_at, ends_at, status, booking_origin, bogota_quota_week, source_wamid
  ) VALUES (
    p_barber_id, v_client_id, p_service_id, p_client_name, p_client_wa_id,
    p_starts_at, v_ends_at, 'CONFIRMED', 'WHATSAPP_BOT', v_week, p_source_wamid
  ) RETURNING id INTO v_apt_id;

  RETURN jsonb_build_object(
    'ok', true,
    'appointment_id', v_apt_id,
    'used', v_bot_count + 1,
    'limit', v_ent.weekly_limit,
    'quota_pct', CASE WHEN v_ent.weekly_limit >= 1000000 THEN 0 ELSE ROUND(((v_bot_count + 1)::numeric / v_ent.weekly_limit) * 100) END
  );
EXCEPTION WHEN exclusion_violation THEN
  RETURN jsonb_build_object('ok', false, 'code', 'SLOT_CONFLICT');
END;
$$;

CREATE OR REPLACE FUNCTION public.claim_due_utility_reminders(p_limit INT DEFAULT 50)
RETURNS TABLE (
  appointment_id UUID,
  barber_id UUID,
  shop_name TEXT,
  client_wa_id TEXT,
  starts_at TIMESTAMPTZ,
  service_name TEXT
)
LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
  v_month TEXT := to_char(now() AT TIME ZONE 'America/Bogota', 'YYYY-MM');
  v_row RECORD;
BEGIN
  FOR v_row IN
    SELECT a.id AS appointment_id, a.barber_id, b.shop_name, c.wa_id AS client_wa_id, a.starts_at, COALESCE(s.name, 'Servicio') AS service_name
    FROM public.appointments a
    JOIN public.barbers b ON b.id = a.barber_id
    JOIN public.clients c ON c.id = a.client_id
    LEFT JOIN public.services s ON s.id = a.service_id
    JOIN public.barber_whatsapp_channels ch ON ch.barber_id = a.barber_id
    CROSS JOIN LATERAL public.resolve_barber_entitlement(a.barber_id, now()) ent
    WHERE a.status = 'CONFIRMED'
      AND a.reminder_sent_at IS NULL
      AND (a.reminder_claimed_at IS NULL OR a.reminder_claimed_at < now() - interval '5 minutes')
      AND a.starts_at BETWEEN now() AND (now() + interval '2 hours 15 minutes')
      AND c.whatsapp_opt_out_at IS NULL
      AND ent.reminders_enabled = TRUE
      AND (ch.utility_billing_month <> v_month OR ch.monthly_utility_count < 1500)
    ORDER BY a.starts_at ASC
    LIMIT p_limit
    FOR UPDATE OF a SKIP LOCKED
  LOOP
    UPDATE public.appointments SET reminder_claimed_at = now() WHERE id = v_row.appointment_id;
    UPDATE public.barber_whatsapp_channels
      SET monthly_utility_count = CASE WHEN utility_billing_month <> v_month THEN 1 ELSE monthly_utility_count + 1 END,
          utility_billing_month = v_month
      WHERE barber_whatsapp_channels.barber_id = v_row.barber_id;

    appointment_id := v_row.appointment_id;
    barber_id := v_row.barber_id;
    shop_name := v_row.shop_name;
    client_wa_id := v_row.client_wa_id;
    starts_at := v_row.starts_at;
    service_name := v_row.service_name;
    RETURN NEXT;
  END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION public.apply_wompi_settlement(
  p_wompi_reference TEXT,
  p_wompi_tx_id TEXT,
  p_status TEXT,
  p_amount_cents BIGINT,
  p_payload JSONB
)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
  v_tx RECORD;
  v_barber RECORD;
  v_interval INTERVAL;
  v_base TIMESTAMPTZ;
  v_bonus_days NUMERIC := 0;
  v_new_until TIMESTAMPTZ;
BEGIN
  SELECT * INTO v_tx FROM public.billing_transactions WHERE wompi_reference = p_wompi_reference FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'TX_NOT_FOUND');
  END IF;

  IF v_tx.status <> 'PENDING' THEN
    RETURN jsonb_build_object('ok', true, 'code', 'ALREADY_SETTLED', 'status', v_tx.status);
  END IF;

  UPDATE public.billing_transactions
  SET status = p_status,
      wompi_transaction_id = p_wompi_tx_id,
      raw_payload = p_payload,
      settled_at = now()
  WHERE id = v_tx.id AND status = 'PENDING';

  IF p_status <> 'APPROVED' THEN
    RETURN jsonb_build_object('ok', true, 'code', 'SETTLED_NON_APPROVED', 'status', p_status);
  END IF;

  SELECT * INTO v_barber FROM public.barbers WHERE id = v_tx.barber_id FOR UPDATE;
  v_interval := CASE WHEN v_tx.cycle = 'annual' THEN interval '365 days' ELSE interval '30 days' END;
  v_base := GREATEST(now(), COALESCE(v_barber.paid_until, now()));

  -- Prorate remaining inicio days when upgrading inicio -> premium
  IF v_barber.paid_plan = 'inicio' AND v_tx.plan_slug = 'premium' AND v_barber.paid_until IS NOT NULL AND v_barber.paid_until > now() THEN
    v_bonus_days := EXTRACT(EPOCH FROM (v_barber.paid_until - now())) / 86400.0 * (69900.0 / 99900.0);
    v_new_until := now() + v_interval + (v_bonus_days * interval '1 day');
  ELSE
    v_new_until := v_base + v_interval;
  END IF;

  UPDATE public.barbers
  SET paid_plan = v_tx.plan_slug,
      paid_until = v_new_until,
      updated_at = now()
  WHERE id = v_tx.barber_id;

  RETURN jsonb_build_object('ok', true, 'code', 'APPROVED', 'paid_until', v_new_until);
END;
$$;

CREATE OR REPLACE FUNCTION public.grant_or_revoke_vip_seat(
  p_admin_id UUID,
  p_barber_id UUID,
  p_grant BOOLEAN,
  p_reason TEXT
)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER AS $$
BEGIN
  UPDATE public.barbers
  SET is_vip_lifetime = p_grant,
      renewal_mode = CASE WHEN p_grant THEN 'MANUAL_CHECKOUT' ELSE renewal_mode END,
      updated_at = now()
  WHERE id = p_barber_id;

  INSERT INTO public.admin_audit_logs (admin_user_id, target_barber_id, action, reason)
  VALUES (p_admin_id, p_barber_id, CASE WHEN p_grant THEN 'GRANT_VIP' ELSE 'REVOKE_VIP' END, p_reason);
END;
$$;

-- Optional pg_cron setup (safe if pg_cron / vault extensions exist)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.schedule(
      'familia1969_purge_webhook_events',
      '0 8 * * *',
      $cron$DELETE FROM public.webhook_events WHERE created_at < now() - interval '14 days';$cron$
    );
  END IF;
END $$;
