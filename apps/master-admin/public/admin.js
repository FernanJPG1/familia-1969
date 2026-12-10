import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatCop(amount) {
  return `$${Number(amount || 0).toLocaleString('es-CO')}`;
}

async function init() {
  const cfgRes = await fetch('/api/admin/public-config');
  const cfg = await cfgRes.json();
  const supabase = createClient(cfg.supabaseUrl, cfg.supabaseAnonKey);

  const msg = document.getElementById('adminMsg');
  const loginCard = document.getElementById('adminLoginCard');
  const mfaCard = document.getElementById('mfaSetupCard');
  const dash = document.getElementById('adminDashboard');
  const authLogoutBtn = document.getElementById('authLogoutBtn');
  const adminLogoutBtn = document.getElementById('adminLogoutBtn');

  const state = {
    overview: null,
    logs: [],
    activeTab: 'barbers',
    searchQuery: '',
    userEmail: '',
  };

  function toggleMobileDrawer(open) {
    document.getElementById('adminSidebar')?.classList.toggle('open', open);
    document.getElementById('adminDrawerBackdrop')?.classList.toggle('open', open);
  }

  function closeModal() {
    const host = document.getElementById('adminModalHost');
    if (!host) return;
    host.classList.add('hidden');
    host.innerHTML = '';
  }

  function openModal(html, onMount) {
    const host = document.getElementById('adminModalHost');
    if (!host) return;
    host.innerHTML = `<div class="ws-modal-sheet">${html}</div>`;
    host.classList.remove('hidden');
    host.onclick = (e) => {
      if (e.target === host) closeModal();
    };
    if (onMount) onMount(host, closeModal);
  }

  async function apiFetch(path, options = {}) {
    const { data } = await supabase.auth.getSession();
    const token = data?.session?.access_token;
    if (!token) {
      await supabase.auth.signOut();
      location.reload();
      throw new Error('Sesión expirada');
    }
    const headers = {
      ...(options.headers || {}),
      Authorization: `Bearer ${token}`,
    };
    if (options.body && !headers['Content-Type']) {
      headers['Content-Type'] = 'application/json';
    }
    return fetch(path, { ...options, headers });
  }

  function openVipModal(barber) {
    const willGrant = !barber.is_vip_lifetime;
    openModal(
      `
      <div class="ws-panel-header" style="margin-bottom:14px;">
        <h3 class="ws-panel-title">${willGrant ? 'Asignar Asiento VIP Lifetime' : 'Revocar Asiento VIP'}</h3>
        <button type="button" class="ws-icon-btn" id="vipModalClose" aria-label="Cerrar">✕</button>
      </div>
      <p style="font-size:13px;color:var(--text-secondary);margin-bottom:12px;">
        Barbería: <strong style="color:var(--text-primary);">${escapeHtml(barber.shop_name)}</strong> (${escapeHtml(barber.email)})<br/>
        Acción: <strong style="color:${willGrant ? 'var(--ws-gold)' : 'var(--ws-danger)'};">${willGrant ? 'Activar VIP Ilimitado ($0 COP)' : 'Volver a plan regular'}</strong>
      </p>
      <form id="vipReasonForm">
        <label style="display:block;font-size:12px;font-weight:700;color:var(--text-secondary);margin-bottom:4px;">
          Motivo obligatorio para auditoría inmutable *
        </label>
        <input class="ws-input" name="reason" placeholder="Ej. Barbero fundador / Convenio comercial" required style="margin-bottom:10px;" />
        <p id="vipModalFeedback" class="ws-feedback"></p>
        <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:10px;">
          <button type="button" class="ws-btn" id="vipModalCancel">Cancelar</button>
          <button type="submit" class="ws-btn ${willGrant ? 'ws-btn-gold' : 'ws-btn-danger'}">
            ${willGrant ? 'Confirmar VIP' : 'Revocar VIP'}
          </button>
        </div>
      </form>
      `,
      (host, close) => {
        host.querySelector('#vipModalClose')?.addEventListener('click', close);
        host.querySelector('#vipModalCancel')?.addEventListener('click', close);
        host.querySelector('#vipReasonForm')?.addEventListener('submit', async (e) => {
          e.preventDefault();
          const fb = host.querySelector('#vipModalFeedback');
          const reason = String(new FormData(e.target).get('reason') || '').trim();
          if (!reason) {
            fb.className = 'ws-feedback error';
            fb.textContent = 'Debes escribir un motivo para la auditoría.';
            return;
          }
          const res = await apiFetch('/api/admin/vip-seats', {
            method: 'POST',
            body: JSON.stringify({
              barber_id: barber.id,
              grant: willGrant,
              reason,
            }),
          });
          const payload = await res.json().catch(() => ({}));
          if (!res.ok) {
            fb.className = 'ws-feedback error';
            fb.textContent = payload.error || 'No se pudo actualizar el estado VIP.';
            return;
          }
          close();
          await loadOverview();
        });
      }
    );
  }

  function renderBarbersTab() {
    const el = document.getElementById('admin-tab-barbers');
    const barbers = state.overview?.barbers || [];
    const q = state.searchQuery.trim().toLowerCase();
    const filtered = q
      ? barbers.filter(
          (b) =>
            String(b.shop_name || '').toLowerCase().includes(q) ||
            String(b.email || '').toLowerCase().includes(q) ||
            String(b.slug || '').toLowerCase().includes(q)
        )
      : barbers;

    el.innerHTML = `
      <div class="ws-panel" style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;">
        <div>
          <h2 class="ws-panel-title">Barberos Registrados & Asientos VIP (${filtered.length})</h2>
          <p style="font-size:12.5px;color:var(--text-secondary);margin-top:2px;">
            Asigna o revoca asientos VIP Lifetime sin límite máximo. Cada cambio queda registrado en Auditoría.
          </p>
        </div>
        <input id="barberSearchInput" class="ws-input" type="search" placeholder="Buscar barbería, correo o slug..." value="${escapeHtml(state.searchQuery)}" style="max-width:280px;" />
      </div>

      <div class="ws-panel">
        ${
          filtered.length === 0
            ? '<p style="color:var(--text-secondary);font-size:13px;">No se encontraron barberías.</p>'
            : filtered
                .map(
                  (b) => `
                  <div class="ws-row-card">
                    <div style="min-width:0;">
                      <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                        <strong style="font-size:14.5px;color:var(--text-primary);">${escapeHtml(b.shop_name)}</strong>
                        <span class="ws-status-pill ${b.is_vip_lifetime ? 'vip' : ''}">
                          ${b.is_vip_lifetime ? 'VIP LIFETIME' : escapeHtml(String(b.paid_plan || 'basico').toUpperCase())}
                        </span>
                      </div>
                      <div style="font-size:12px;color:var(--text-secondary);margin-top:3px;">
                        ${escapeHtml(b.email)} · slug: <code>${escapeHtml(b.slug)}</code> · renovación: ${escapeHtml(b.renewal_mode)}
                      </div>
                    </div>
                    <button type="button" class="ws-btn ws-btn-sm ${b.is_vip_lifetime ? 'ws-btn-danger' : 'ws-btn-gold'} vip-modal-btn" data-id="${escapeHtml(b.id)}">
                      ${b.is_vip_lifetime ? 'Revocar VIP' : 'Asignar VIP'}
                    </button>
                  </div>`
                )
                .join('')
        }
      </div>
    `;

    el.querySelector('#barberSearchInput')?.addEventListener('input', (e) => {
      state.searchQuery = e.target.value;
      renderBarbersTab();
    });

    el.querySelectorAll('.vip-modal-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const barber = barbers.find((b) => b.id === btn.dataset.id);
        if (barber) openVipModal(barber);
      });
    });
  }

  function renderChannelsTab() {
    const el = document.getElementById('admin-tab-channels');
    const barbersById = new Map((state.overview?.barbers || []).map((b) => [b.id, b]));
    const channels = state.overview?.channels || [];

    el.innerHTML = `
      <div class="ws-panel">
        <div class="ws-panel-header">
          <h2 class="ws-panel-title">Canales WhatsApp (${channels.length})</h2>
        </div>
        ${
          channels.length === 0
            ? '<p style="color:var(--text-secondary);font-size:13px;">Aún no hay canales registrados.</p>'
            : channels
                .map((c) => {
                  const barber = barbersById.get(c.barber_id);
                  return `
                    <div class="ws-row-card">
                      <div>
                        <strong style="color:var(--text-primary);font-size:14px;">${escapeHtml(barber?.shop_name || c.barber_id)}</strong>
                        <div style="font-size:12px;color:var(--text-secondary);margin-top:2px;">
                          Modo: ${escapeHtml(c.mode)} · Utilidades mes (${escapeHtml(c.utility_billing_month || '-')}): <strong>${Number(c.monthly_utility_count || 0)}</strong>
                        </div>
                      </div>
                      <span class="ws-status-pill ok">${escapeHtml(c.connection_status)}</span>
                    </div>`;
                })
                .join('')
        }
      </div>
    `;
  }

  function renderMetricsTab() {
    const el = document.getElementById('admin-tab-metrics');
    const data = state.overview;
    if (!data) return;

    const total = data.barbers.length;
    const vips = data.barbers.filter((b) => b.is_vip_lifetime).length;
    const paid = data.barbers.filter((b) => !b.is_vip_lifetime && b.paid_plan !== 'basico').length;
    const totalWaMsgs = (data.channels || []).reduce((s, c) => s + Number(c.monthly_utility_count || 0), 0);

    el.innerHTML = `
      <div class="ws-kpi-grid">
        <div class="ws-stat-card">
          <div class="ws-stat-label">MRR Estimado</div>
          <div class="ws-stat-val" style="color:var(--ws-emerald);">${formatCop(data.mrrCop)}</div>
          <div style="font-size:11.5px;color:var(--text-secondary);margin-top:4px;">COP / mes (transacciones aprobadas)</div>
        </div>
        <div class="ws-stat-card">
          <div class="ws-stat-label">Asientos VIP Lifetime</div>
          <div class="ws-stat-val" style="color:var(--ws-gold);">${vips}</div>
          <div style="font-size:11.5px;color:var(--text-secondary);margin-top:4px;">Capacidad: Ilimitada</div>
        </div>
        <div class="ws-stat-card">
          <div class="ws-stat-label">Barberías Totales / Pagas</div>
          <div class="ws-stat-val">${total} / ${paid}</div>
          <div style="font-size:11.5px;color:var(--text-secondary);margin-top:4px;">Total registradas vs planes pagos</div>
        </div>
        <div class="ws-stat-card">
          <div class="ws-stat-label">Mensajes WhatsApp Mes</div>
          <div class="ws-stat-val" style="color:var(--ws-accent-cyan);">${totalWaMsgs.toLocaleString('es-CO')}</div>
          <div style="font-size:11.5px;color:var(--text-secondary);margin-top:4px;">Suma de recordatorios utility</div>
        </div>
      </div>
    `;
  }

  function renderAuditTab() {
    const el = document.getElementById('admin-tab-audit');
    const barbersById = new Map((state.overview?.barbers || []).map((b) => [b.id, b]));
    const logs = state.logs || [];

    el.innerHTML = `
      <div class="ws-panel">
        <div class="ws-panel-header">
          <h2 class="ws-panel-title">Auditoría Inmutable (${logs.length})</h2>
        </div>
        ${
          logs.length === 0
            ? '<p style="color:var(--text-secondary);font-size:13px;">Sin eventos de auditoría.</p>'
            : logs
                .map((l) => {
                  const target = barbersById.get(l.target_barber_id);
                  const dateStr = new Date(l.created_at).toLocaleString('es-CO', { timeZone: 'America/Bogota' });
                  return `
                    <div class="ws-row-card">
                      <div>
                        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                          <span class="ws-status-pill ${l.action === 'GRANT_VIP' ? 'vip' : ''}">${escapeHtml(l.action)}</span>
                          <strong style="font-size:13.5px;color:var(--text-primary);">${escapeHtml(target?.shop_name || l.target_barber_id)}</strong>
                        </div>
                        <div style="font-size:12px;color:var(--text-secondary);margin-top:4px;">Motivo: ${escapeHtml(l.reason)}</div>
                      </div>
                      <span style="font-size:11.5px;color:var(--text-secondary);">${escapeHtml(dateStr)}</span>
                    </div>`;
                })
                .join('')
        }
      </div>
    `;
  }

  function switchAdminTab(tab) {
    state.activeTab = tab;
    const map = {
      barbers: 'admin-tab-barbers',
      channels: 'admin-tab-channels',
      metrics: 'admin-tab-metrics',
      audit: 'admin-tab-audit',
    };
    Object.entries(map).forEach(([k, id]) => {
      document.getElementById(id)?.classList.toggle('hidden', k !== tab);
    });
    document.querySelectorAll('[data-admin-tab]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.adminTab === tab);
    });
    toggleMobileDrawer(false);
    renderActiveTab();
  }

  function renderActiveTab() {
    if (state.activeTab === 'barbers') renderBarbersTab();
    else if (state.activeTab === 'channels') renderChannelsTab();
    else if (state.activeTab === 'metrics') renderMetricsTab();
    else if (state.activeTab === 'audit') renderAuditTab();
  }

  function updateChrome() {
    const data = state.overview;
    if (!data) return;
    const total = data.barbers.length;
    const vipUsed = data.vipSeats?.used ?? data.barbers.filter((b) => b.is_vip_lifetime).length;

    document.getElementById('adminSidebarEmail').textContent = state.userEmail || 'Master Admin';
    document.getElementById('navBarbersCount').textContent = String(total);
    document.getElementById('navChannelsCount').textContent = String((data.channels || []).length);
    document.getElementById('navAuditCount').textContent = String((state.logs || []).length);
    document.getElementById('sidebarVipCount').textContent = `${vipUsed} · Ilimitados`;
    document.getElementById('topbarBarbers').textContent = String(total);
    document.getElementById('topbarVips').textContent = `${vipUsed} (Ilimitados)`;
    document.getElementById('topbarMrr').textContent = formatCop(data.mrrCop);
  }

  async function loadOverview() {
    const res = await apiFetch('/api/admin/overview');
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      msg.textContent = `Acceso denegado: ${err.error || res.status}`;
      document.body.classList.remove('is-workspace');
      dash.classList.add('hidden');
      loginCard.classList.remove('hidden');
      return;
    }
    state.overview = await res.json();

    const auditRes = await apiFetch('/api/admin/audit-logs');
    if (auditRes.ok) {
      const audit = await auditRes.json();
      state.logs = audit.logs || [];
    }

    loginCard.classList.add('hidden');
    mfaCard.classList.add('hidden');
    dash.classList.remove('hidden');
    authLogoutBtn.classList.add('hidden');
    document.body.classList.add('is-workspace');

    updateChrome();
    switchAdminTab(state.activeTab || 'barbers');
  }

  function bindShellEvents() {
    if (bindShellEvents.bound) return;
    bindShellEvents.bound = true;

    document.querySelectorAll('[data-admin-tab]').forEach((btn) => {
      btn.addEventListener('click', () => switchAdminTab(btn.dataset.adminTab));
    });
    document.getElementById('openAdminSidebarBtn')?.addEventListener('click', () => toggleMobileDrawer(true));
    document.getElementById('closeAdminSidebarBtn')?.addEventListener('click', () => toggleMobileDrawer(false));
    document.getElementById('adminDrawerBackdrop')?.addEventListener('click', () => toggleMobileDrawer(false));
    document.getElementById('adminSyncBtn')?.addEventListener('click', () => loadOverview());

    const doLogout = async () => {
      await supabase.auth.signOut();
      location.reload();
    };
    authLogoutBtn?.addEventListener('click', doLogout);
    adminLogoutBtn?.addEventListener('click', doLogout);
  }
  bindShellEvents.bound = false;

  async function ensureMfaAndLoad(session) {
    state.userEmail = session.user?.email || '';
    const { data: aalData } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    if (aalData?.currentLevel === 'aal2') {
      bindShellEvents();
      await loadOverview();
      return;
    }

    document.body.classList.remove('is-workspace');
    loginCard.classList.add('hidden');
    mfaCard.classList.remove('hidden');
    authLogoutBtn.classList.remove('hidden');

    const { data: factors } = await supabase.auth.mfa.listFactors();
    let factorId = factors?.totp?.[0]?.id;

    if (!factorId) {
      const { data: enrolled, error: enrollErr } = await supabase.auth.mfa.enroll({
        factorType: 'totp',
        friendlyName: 'FAMILIA1969 Admin',
      });
      if (enrollErr) {
        document.getElementById('mfaMsg').textContent = enrollErr.message;
        return;
      }
      factorId = enrolled.id;
      document.getElementById('mfaHint').textContent =
        'Escanea este código QR con Google Authenticator o Authy y escribe el código de 6 dígitos:';
      const qrWrap = document.getElementById('mfaQrWrap');
      qrWrap.innerHTML = `<img src="${enrolled.totp.qr_code}" alt="QR MFA" style="width:180px;height:180px;" />`;
      qrWrap.classList.remove('hidden');
      document.getElementById('mfaSecretText').textContent = `Clave manual: ${enrolled.totp.secret}`;
    } else {
      document.getElementById('mfaHint').textContent =
        'Ingresa el código de 6 dígitos de tu app Authenticator para activar la sesión aal2:';
    }

    document.getElementById('mfaVerifyBtn').onclick = async () => {
      const code = document.getElementById('mfaVerifyCode').value.trim();
      const { data: challenge, error: chErr } = await supabase.auth.mfa.challenge({ factorId });
      if (chErr) {
        document.getElementById('mfaMsg').textContent = chErr.message;
        return;
      }
      const { error: verErr } = await supabase.auth.mfa.verify({
        factorId,
        challengeId: challenge.id,
        code,
      });
      if (verErr) {
        document.getElementById('mfaMsg').textContent = verErr.message;
        return;
      }
      bindShellEvents();
      await loadOverview();
    };
  }

  document.getElementById('adminLoginBtn')?.addEventListener('click', async () => {
    msg.textContent = '';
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
      bindShellEvents();
      await loadOverview();
      return;
    }

    await ensureMfaAndLoad(data.session);
  });

  bindShellEvents();
  const { data: { session } } = await supabase.auth.getSession();
  if (session) {
    await ensureMfaAndLoad(session);
  }
}

init();
