import crypto from 'node:crypto';
import { BillingCycle, PLANS, PaidPlanSlug } from '@familia1969/shared-domain';
import { Request, Response } from 'express';
import { getEnv } from '../../config/env';
import { AuthenticatedRequest } from '../../middlewares/auth.middleware';
import { createTenantClient, getVerifiedWorkerServiceClient } from '../../database/supabase';
import { buildWompiIntegritySignature } from './wompi.adapter';

export const HARD_DECLINE_STATUSES = new Set(['DECLINED', 'ERROR', 'VOIDED']);

export async function createCheckoutSession(req: AuthenticatedRequest, res: Response): Promise<void> {
  const env = getEnv();
  if (!env.BILLING_CHECKOUT_ENABLED) {
    res.status(503).json({ error: 'CHECKOUT_DISABLED_PRE_RUT' });
    return;
  }

  const { plan_slug, cycle } = req.body as { plan_slug: PaidPlanSlug; cycle: BillingCycle };
  if ((plan_slug !== 'inicio' && plan_slug !== 'premium') || (cycle !== 'monthly' && cycle !== 'annual')) {
    res.status(400).json({ error: 'INVALID_PLAN_OR_CYCLE' });
    return;
  }

  const serviceDb = getVerifiedWorkerServiceClient();
  const { data: barber } = await serviceDb
    .from('barbers')
    .select('paid_plan, paid_until')
    .eq('id', req.barberId!)
    .single();

  if (
    barber?.paid_plan === 'premium' &&
    plan_slug === 'inicio' &&
    barber.paid_until &&
    new Date(barber.paid_until).getTime() - Date.now() > 5 * 86400_000
  ) {
    res.status(409).json({ error: 'DOWNGRADE_BLOCKED_UNTIL_5D_REMAINING' });
    return;
  }

  const plan = PLANS[plan_slug];
  const amountCents = cycle === 'annual' ? plan.annualPriceCents : plan.monthlyPriceCents;
  const dateKey = new Date().toISOString().slice(0, 10);
  const cycleKey = `${dateKey}:${plan_slug}:${cycle}`;
  const wompiReference = `F1969-${req.barberId!.slice(0, 8)}-${crypto.randomUUID().slice(0, 8)}`;

  const { error } = await serviceDb.from('billing_transactions').insert({
    barber_id: req.barberId!,
    plan_slug,
    cycle,
    cycle_key: cycleKey,
    wompi_reference: wompiReference,
    amount_cents: amountCents,
    status: 'PENDING',
  });

  if (error) {
    res.status(409).json({ error: 'CHECKOUT_ALREADY_PENDING_OR_PAID' });
    return;
  }

  res.status(201).json({
    reference: wompiReference,
    amountInCents: amountCents,
    currency: 'COP',
    publicKey: env.WOMPI_PUBLIC_KEY,
    integritySignature: buildWompiIntegritySignature(wompiReference, amountCents, 'COP'),
  });
}

export async function savePaymentSource(req: AuthenticatedRequest, res: Response): Promise<void> {
  const { wompi_payment_source_id, payment_type, last4, acceptance_token } = req.body as {
    wompi_payment_source_id: string;
    payment_type: 'CARD' | 'NEQUI';
    last4?: string;
    acceptance_token: string;
  };

  if (!wompi_payment_source_id || !acceptance_token) {
    res.status(400).json({ error: 'MISSING_PAYMENT_SOURCE_OR_ACCEPTANCE_TOKEN' });
    return;
  }

  const acceptanceHash = crypto.createHash('sha256').update(acceptance_token).digest('hex');
  const serviceDb = getVerifiedWorkerServiceClient();
  await serviceDb.from('payment_sources').insert({
    barber_id: req.barberId!,
    wompi_payment_source_id,
    payment_type,
    last4: last4 ?? '',
    acceptance_token_hash: acceptanceHash,
    is_active: true,
  });

  await serviceDb
    .from('barbers')
    .update({ renewal_mode: 'AUTO_DEBIT_TOKEN' })
    .eq('id', req.barberId!);

  res.status(201).json({ ok: true });
}

export async function cancelAutoRenewal(req: AuthenticatedRequest, res: Response): Promise<void> {
  const serviceDb = getVerifiedWorkerServiceClient();
  await serviceDb.from('payment_sources').update({ is_active: false }).eq('barber_id', req.barberId!);
  await serviceDb.from('barbers').update({ renewal_mode: 'MANUAL_CHECKOUT' }).eq('id', req.barberId!);
  res.status(200).json({ ok: true });
}
