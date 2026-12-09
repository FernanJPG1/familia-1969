import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

async function init() {
  const cfgRes = await fetch('/api/admin/public-config');
  const cfg = await cfgRes.json();
  const supabase = createClient(cfg.supabaseUrl, cfg.supabaseAnonKey);

  const msg = document.getElementById('adminMsg');
  const loginCard = document.getElementById('adminLoginCard');
  const dash = document.getElementById('adminDashboard');
  const logoutBtn = document.getElementById('adminLogoutBtn');

  async function loadOverview(token) {
    const res = await fetch('/api/admin/overview', {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) {
      const err = await res.json();
      msg.textContent = `Acceso denegado: ${err.error}`;
      return;
    }
    const data = await res.json();
    loginCard.classList.add('hidden');
    dash.classList.remove('hidden');
    logoutBtn.classList.remove('hidden');

    document.getElementById('kpiCard').innerHTML = `
      <h3>Métricas Globales</h3>
      <p>MRR Estimado: <strong>$${Number(data.mrrCop).toLocaleString('es-CO')} COP</strong> · Asientos VIP Lifetime: <strong>${data.vipSeats.used} / ${data.vipSeats.max}</strong></p>
    `;

    document.getElementById('barbersCard').innerHTML = `
      <h3>Barberos (${data.barbers.length})</h3>
      ${data.barbers
        .map(
          (b) => `<div style="padding:8px 0;border-bottom:1px solid var(--border-subtle);display:flex;justify-content:space-between;align-items:center;">
            <span><strong>${b.shop_name}</strong> (${b.email}) · Plan: ${b.is_vip_lifetime ? 'VIP LIFETIME' : b.paid_plan}</span>
            <button class="btn vip-toggle" data-id="${b.id}" data-grant="${!b.is_vip_lifetime}">${b.is_vip_lifetime ? 'Revocar VIP' : 'Asignar VIP'}</button>
          </div>`
        )
        .join('')}
    `;

    document.querySelectorAll('.vip-toggle').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const reason = prompt('Motivo obligatorio para auditoría VIP:');
        if (!reason) return;
        await fetch('/api/admin/vip-seats', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({
            barber_id: btn.dataset.id,
            grant: btn.dataset.grant === 'true',
            reason,
          }),
        });
        await loadOverview(token);
      });
    });

    const auditRes = await fetch('/api/admin/audit-logs', {
      headers: { Authorization: `Bearer ${token}` },
    });
    const audit = await auditRes.json();
    document.getElementById('auditCard').innerHTML = `
      <h3>Auditoría Inmutable</h3>
      ${(audit.logs || []).map((l) => `<div style="font-size:0.85rem;padding:4px 0;">${l.created_at} · <strong>${l.action}</strong> · ${l.reason}</div>`).join('')}
    `;
  }

  document.getElementById('adminLoginBtn')?.addEventListener('click', async () => {
    const email = document.getElementById('adminEmail').value.trim();
    const password = document.getElementById('adminPass').value;
    const code = document.getElementById('adminTotp').value.trim();

    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error || !data.session) {
      msg.textContent = error?.message || 'Error de autenticación';
      return;
    }

    const { data: factors } = await supabase.auth.mfa.listFactors();
    const totpFactor = factors?.totp?.[0];
    if (totpFactor && code) {
      const { data: challenge } = await supabase.auth.mfa.challenge({ factorId: totpFactor.id });
      await supabase.auth.mfa.verify({ factorId: totpFactor.id, challengeId: challenge.id, code });
    }

    const { data: refreshed } = await supabase.auth.getSession();
    await loadOverview(refreshed.session.access_token);
  });

  logoutBtn?.addEventListener('click', async () => {
    await supabase.auth.signOut();
    location.reload();
  });
}

init();
