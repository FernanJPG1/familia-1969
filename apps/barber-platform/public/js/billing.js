export async function initBilling(token, profile, publicConfig) {
  const card = document.getElementById('billingCard');
  const enabled = Boolean(publicConfig.billingCheckoutEnabled);

  card.innerHTML = `
    <h3 style="margin-bottom:10px;">Suscripción y Facturación (Wompi COP)</h3>
    <p style="font-size:0.9rem;color:var(--text-secondary);margin-bottom:12px;">
      Plan guardado: <strong>${profile.barber.paid_plan.toUpperCase()}</strong> · Renovación: <strong>${profile.barber.renewal_mode}</strong>
    </p>
    ${
      enabled
        ? `<div style="display:flex;gap:10px;flex-wrap:wrap;">
             <button id="buyInicioBtn" class="btn btn-gold" type="button">Pagar Inicio ($69,900/mes)</button>
             <button id="buyPremiumBtn" class="btn btn-ghost" type="button">Pagar Premium ($99,900/mes)</button>
           </div>`
        : `<p class="badge-warn">Checkout comercial en preparación (pre-RUT). Tu cuenta opera con cuotas activas sin cobros.</p>`
    }
  `;

  async function startCheckout(planSlug) {
    const res = await fetch('/api/billing/checkout-session', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ plan_slug: planSlug, cycle: 'monthly' }),
    });
    const data = await res.json();
    if (!res.ok) {
      alert(data.error || 'Error iniciando checkout');
      return;
    }
    alert(`Referencia Wompi lista: ${data.reference}`);
  }

  document.getElementById('buyInicioBtn')?.addEventListener('click', () => startCheckout('inicio'));
  document.getElementById('buyPremiumBtn')?.addEventListener('click', () => startCheckout('premium'));
}
