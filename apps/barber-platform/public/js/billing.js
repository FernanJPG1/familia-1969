import { apiFetch, escapeHtml, workspaceState } from './state.js';

export function renderBilling() {
  const card = document.getElementById('billingCard');
  const profile = workspaceState.profile;
  const publicConfig = workspaceState.publicConfig;
  if (!card || !profile) return;

  const enabled = Boolean(publicConfig?.billingCheckoutEnabled);
  const rawLimit = profile.quota.limit;
  const isUnlimited =
    rawLimit === null ||
    rawLimit === undefined ||
    !Number.isFinite(Number(rawLimit)) ||
    Number(rawLimit) >= 1000000;
  const limitLabel = isUnlimited ? '∞ (Ilimitadas)' : String(rawLimit);
  const isLifetime = Boolean(profile.barber.is_vip_lifetime);
  const effPlan = String(profile.quota.effectivePlan || 'basico').toLowerCase();
  const isPaidVip = !isLifetime && (effPlan === 'inicio' || effPlan === 'premium');
  const planBadgeText = isLifetime
    ? 'VIP DE POR VIDA'
    : isPaidVip
    ? `VIP PAGO · ${effPlan.toUpperCase()}`
    : 'PLAN BÁSICO';
  const paidUntilStr =
    isPaidVip && profile.barber.paid_until
      ? ` · Vigente hasta: ${new Date(profile.barber.paid_until).toLocaleDateString('es-CO')}`
      : '';

  card.innerHTML = `
    <div class="ws-panel-header">
      <h3 class="ws-panel-title">Suscripción y Plan (Wompi COP)</h3>
      <span class="ws-status-pill ${isLifetime ? '' : isPaidVip ? 'completed' : ''}">${escapeHtml(planBadgeText)}</span>
    </div>

    <p style="font-size:13px;color:var(--text-secondary);margin-bottom:8px;">
      Tipo de cuenta: <strong style="color:var(--text-primary);">${escapeHtml(planBadgeText)}</strong>${escapeHtml(paidUntilStr)}
    </p>
    <p style="font-size:13px;color:var(--text-secondary);margin-bottom:8px;">
      Plan base: <strong style="color:var(--text-primary);">${escapeHtml(profile.barber.paid_plan.toUpperCase())}</strong> · Renovación: <strong style="color:var(--text-primary);">${escapeHtml(profile.barber.renewal_mode)}</strong>
    </p>
    <p style="font-size:13px;color:var(--text-secondary);margin-bottom:14px;">
      Citas bot esta semana (${escapeHtml(profile.quota.week)}): <strong style="color:var(--text-primary);">${profile.quota.used} / ${limitLabel}</strong>
    </p>

    ${
      enabled
        ? `<div style="display:flex;gap:10px;flex-wrap:wrap;">
             <button id="buyInicioBtn" class="ws-btn ws-btn-gold" type="button">Pagar Inicio ($69,900/mes)</button>
             <button id="buyPremiumBtn" class="ws-btn ws-btn-primary" type="button">Pagar Premium ($99,900/mes)</button>
           </div>`
        : `<div style="padding:10px 12px;border-radius:10px;background:var(--ws-gold-soft);color:var(--ws-gold);font-size:12.5px;font-weight:700;">
             Checkout comercial en preparación (pre-RUT). Tu cuenta opera con cuotas activas sin cobros.
           </div>`
    }
    <p id="billingFeedback" class="ws-feedback"></p>
  `;

  async function startCheckout(planSlug) {
    const fb = card.querySelector('#billingFeedback');
    const res = await apiFetch('/api/billing/checkout-session', {
      method: 'POST',
      body: JSON.stringify({ plan_slug: planSlug, cycle: 'monthly' }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      fb.className = 'ws-feedback error';
      fb.textContent = data.error || 'Error iniciando checkout';
      return;
    }
    fb.className = 'ws-feedback ok';
    fb.textContent = `Referencia Wompi lista: ${data.reference}`;
  }

  card.querySelector('#buyInicioBtn')?.addEventListener('click', () => startCheckout('inicio'));
  card.querySelector('#buyPremiumBtn')?.addEventListener('click', () => startCheckout('premium'));
}
