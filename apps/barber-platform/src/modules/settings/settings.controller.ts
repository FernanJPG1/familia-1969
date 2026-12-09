import { POLICY_VERSION } from '@familia1969/shared-domain';
import { Request, Response } from 'express';
import { getEnv } from '../../config/env';
import { AuthenticatedRequest } from '../../middlewares/auth.middleware';
import {
  getBarberProfileAndQuota,
  recordBarberConsent,
  updateBarberSettings,
} from './settings.service';

export function getPublicConfigHandler(_req: Request, res: Response): void {
  const env = getEnv();
  res.status(200).json({
    supabaseUrl: env.SUPABASE_URL,
    supabaseAnonKey: env.SUPABASE_ANON_KEY,
    wompiPublicKey: env.WOMPI_PUBLIC_KEY,
    metaAppId: env.META_APP_ID,
    metaCoexistenceEnabled: env.META_COEXISTENCE_ENABLED,
    billingCheckoutEnabled: env.BILLING_CHECKOUT_ENABLED,
    sharedWhatsappE164: env.PLATFORM_SHARED_WA_E164,
    policyVersion: POLICY_VERSION,
  });
}

export async function getSettingsHandler(req: AuthenticatedRequest, res: Response): Promise<void> {
  const profile = await getBarberProfileAndQuota(req.accessToken!, req.barberId!);
  if (!profile) {
    res.status(404).json({ error: 'BARBER_PROFILE_NOT_FOUND' });
    return;
  }
  res.status(200).json(profile);
}

export async function patchSettingsHandler(req: AuthenticatedRequest, res: Response): Promise<void> {
  const updated = await updateBarberSettings(req.accessToken!, req.barberId!, req.body);
  res.status(200).json({ barber: updated });
}

export async function postConsentHandler(req: AuthenticatedRequest, res: Response): Promise<void> {
  const policyVersion = String((req.body as { policy_version?: string })?.policy_version ?? POLICY_VERSION);
  await recordBarberConsent(req.accessToken!, req.barberId!, policyVersion, req.ip ?? '');
  res.status(201).json({ ok: true, policyVersion });
}
