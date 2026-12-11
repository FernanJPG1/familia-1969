-- Migration 0003: Immediate bot activation, verification_challenges, and barber preset bot messages

ALTER TABLE public.barber_whatsapp_channels
  ADD COLUMN IF NOT EXISTS whatsapp_verified BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS verified_phone_e164 TEXT,
  ADD COLUMN IF NOT EXISTS whatsapp_verified_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS bot_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS welcome_message TEXT,
  ADD COLUMN IF NOT EXISTS booking_confirmation_message TEXT,
  ADD COLUMN IF NOT EXISTS handoff_message TEXT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_wa_welcome_message_len'
  ) THEN
    ALTER TABLE public.barber_whatsapp_channels
      ADD CONSTRAINT chk_wa_welcome_message_len
      CHECK (welcome_message IS NULL OR char_length(welcome_message) <= 500);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_wa_booking_confirmation_message_len'
  ) THEN
    ALTER TABLE public.barber_whatsapp_channels
      ADD CONSTRAINT chk_wa_booking_confirmation_message_len
      CHECK (booking_confirmation_message IS NULL OR char_length(booking_confirmation_message) <= 500);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_wa_handoff_message_len'
  ) THEN
    ALTER TABLE public.barber_whatsapp_channels
      ADD CONSTRAINT chk_wa_handoff_message_len
      CHECK (handoff_message IS NULL OR char_length(handoff_message) <= 500);
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.verification_challenges (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  barber_id UUID NOT NULL REFERENCES public.barbers(id) ON DELETE CASCADE,
  channel TEXT NOT NULL CHECK (channel IN ('email', 'whatsapp')),
  target_normalized TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  attempts INT NOT NULL DEFAULT 0,
  expires_at TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_verification_challenges_lookup
  ON public.verification_challenges (barber_id, channel, created_at DESC)
  WHERE consumed_at IS NULL;

ALTER TABLE public.verification_challenges ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.verification_challenges FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.verification_challenges FROM PUBLIC, anon, authenticated;
