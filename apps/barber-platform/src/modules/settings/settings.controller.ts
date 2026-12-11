import { POLICY_VERSION } from '../../shared';
import { Request, Response } from 'express';
import { getEnv } from '../../config/env';
import { createTenantClient } from '../../database/supabase';
import { AuthenticatedRequest } from '../../middlewares/auth.middleware';
import {
  confirmVerificationCode,
  createBarberProfile,
  getBarberProfileAndQuota,
  recordBarberConsent,
  registerNewBarberWithProfile,
  sendVerificationCode,
  updateBarberSettings,
} from './settings.service';

export function getPublicConfigHandler(_req: Request, res: Response): void {
  const env = getEnv();
  res.status(200).json({
    supabaseUrl: env.SUPABASE_URL,
    supabaseAnonKey: env.SUPABASE_ANON_KEY,
    wompiPublicKey: env.WOMPI_PUBLIC_KEY,
    metaAppId: env.META_APP_ID,
    metaEmbeddedSignupConfigId: env.META_EMBEDDED_SIGNUP_CONFIG_ID,
    metaCoexistenceEnabled: env.META_COEXISTENCE_ENABLED,
    billingCheckoutEnabled: env.BILLING_CHECKOUT_ENABLED,
    sharedWhatsappE164: env.PLATFORM_SHARED_WA_E164,
    policyVersion: POLICY_VERSION,
  });
}

export async function postAuthRegisterHandler(req: Request, res: Response): Promise<void> {
  const { email, password, display_name, shop_name, public_phone, consent_accepted, policy_version } = req.body as {
    email?: string;
    password?: string;
    display_name?: string;
    shop_name?: string;
    public_phone?: string;
    consent_accepted?: boolean;
    policy_version?: string;
  };

  if (!consent_accepted) {
    res.status(400).json({ error: 'Debes aceptar la Política de Privacidad (Ley 1581 de 2012).' });
    return;
  }
  if (!email?.trim() || !password || password.length < 6) {
    res.status(400).json({ error: 'Ingresa un correo válido y una contraseña de al menos 6 caracteres.' });
    return;
  }
  if (!display_name?.trim() || !shop_name?.trim()) {
    res.status(400).json({ error: 'Ingresa tu nombre y el nombre de tu barbería.' });
    return;
  }

  try {
    const barber = await registerNewBarberWithProfile({
      email,
      password,
      display_name,
      shop_name,
      public_phone: public_phone ?? '',
      policy_version: policy_version ?? POLICY_VERSION,
      ip: req.ip ?? '',
    });
    res.status(201).json({ ok: true, barber });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Error creando la cuenta';
    res.status(400).json({ error: msg });
  }
}

export async function getSettingsHandler(req: AuthenticatedRequest, res: Response): Promise<void> {
  const profile = await getBarberProfileAndQuota(req.accessToken!, req.barberId!);
  if (!profile) {
    res.status(404).json({ error: 'BARBER_PROFILE_NOT_FOUND' });
    return;
  }
  res.status(200).json(profile);
}

export async function postProfileHandler(req: AuthenticatedRequest, res: Response): Promise<void> {
  const client = createTenantClient(req.accessToken!);
  const { data: userData } = await client.auth.getUser(req.accessToken!);
  const email = userData.user?.email ?? '';
  const { display_name, shop_name, public_phone } = req.body as {
    display_name: string;
    shop_name: string;
    public_phone: string;
  };
  if (!display_name?.trim() || !shop_name?.trim()) {
    res.status(400).json({ error: 'DISPLAY_NAME_AND_SHOP_NAME_REQUIRED' });
    return;
  }
  const barber = await createBarberProfile(req.accessToken!, req.barberId!, email, {
    display_name,
    shop_name,
    public_phone: public_phone ?? '',
  });
  res.status(201).json({ barber });
}

export async function patchSettingsHandler(req: AuthenticatedRequest, res: Response): Promise<void> {
  try {
    const updated = await updateBarberSettings(req.accessToken!, req.barberId!, req.body ?? {});
    res.status(200).json({ barber: updated });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'SETTINGS_UPDATE_FAILED';
    if (msg.startsWith('TEMPLATE_TOO_LONG')) {
      res.status(400).json({ error: msg });
      return;
    }
    res.status(400).json({ error: msg });
  }
}

export async function postConsentHandler(req: AuthenticatedRequest, res: Response): Promise<void> {
  const policyVersion = String((req.body as { policy_version?: string })?.policy_version ?? POLICY_VERSION);
  await recordBarberConsent(req.accessToken!, req.barberId!, policyVersion, req.ip ?? '');
  res.status(201).json({ ok: true, policyVersion });
}

export async function postSendVerificationHandler(req: AuthenticatedRequest, res: Response): Promise<void> {
  const { channel, target } = req.body as { channel: 'email' | 'whatsapp'; target: string };
  if ((channel !== 'email' && channel !== 'whatsapp') || !target?.trim()) {
    res.status(400).json({ error: 'CHANNEL_AND_TARGET_REQUIRED' });
    return;
  }
  try {
    const result = await sendVerificationCode(req.barberId!, channel, target.trim());
    res.status(200).json(result);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'VERIFICATION_SEND_FAILED';
    res.status(503).json({ error: msg });
  }
}

export async function postConfirmVerificationHandler(req: AuthenticatedRequest, res: Response): Promise<void> {
  const { channel, code } = req.body as { channel: 'email' | 'whatsapp'; code: string };
  if ((channel !== 'email' && channel !== 'whatsapp') || !code?.trim()) {
    res.status(400).json({ error: 'CHANNEL_AND_CODE_REQUIRED' });
    return;
  }
  const result = await confirmVerificationCode(req.barberId!, channel, code);
  if (!result.verified) {
    res.status(400).json({ error: 'INVALID_OR_EXPIRED_CODE' });
    return;
  }
  res.status(200).json({
    verified: true,
    channel,
    botEnabled: result.botEnabled ?? true,
    welcomeSent: result.welcomeSent ?? false,
  });
}
