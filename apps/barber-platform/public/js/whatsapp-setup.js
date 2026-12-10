import {
  apiFetch,
  escapeHtml,
  getSharedWhatsappDeepLink,
  refreshProfile,
  workspaceState,
} from './state.js';

export function renderWhatsappAndProfile() {
  const waCard = document.getElementById('whatsappCard');
  const profileCard = document.getElementById('profileSettingsCard');
  const profile = workspaceState.profile;
  const publicConfig = workspaceState.publicConfig;
  if (!waCard || !profile) return;

  const deepLink = getSharedWhatsappDeepLink();
  const channel = profile.channel ?? {
    mode: 'SHARED_PLATFORM',
    connection_status: 'SHARED_PLATFORM',
    monthly_utility_count: 0,
  };

  waCard.innerHTML = `
    <div class="ws-panel-header">
      <h3 class="ws-panel-title">Canal de WhatsApp</h3>
      <span class="ws-status-pill completed">${escapeHtml(channel.connection_status)}</span>
    </div>

    <p style="font-size:13px;color:var(--text-secondary);margin-bottom:10px;">
      Recordatorios este mes: <strong style="color:var(--text-primary);">${channel.monthly_utility_count} / 1,500</strong>
    </p>

    <label class="ws-field-label">Enlace directo compartido para tus clientes</label>
    <code style="display:block;padding:10px;background:var(--bg-elevated);border:1px solid var(--border-subtle);border-radius:10px;word-break:break-all;font-size:12px;margin-bottom:10px;color:var(--ws-accent-cyan);">${escapeHtml(deepLink)}</code>

    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:14px;">
      <button id="settingsCopyWaBtn" class="ws-btn ws-btn-wa" type="button">Copiar enlace</button>
      <button id="testWaCodeBtn" class="ws-btn" type="button">Enviar código OTP de prueba</button>
    </div>

    <form id="confirmWaOtpForm" style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
      <input class="ws-input" name="code" placeholder="Código OTP (6 dígitos)" maxlength="6" style="margin:0;flex:1;min-width:160px;" required />
      <button class="ws-btn ws-btn-primary" type="submit">Verificar WhatsApp</button>
    </form>
    <p id="waTestMsg" class="ws-feedback"></p>

    ${
      publicConfig?.metaCoexistenceEnabled
        ? '<button id="embeddedSignupBtn" class="ws-btn ws-btn-gold" style="margin-top:12px;width:100%;" type="button">Conectar número propio (Meta Coexistence)</button>'
        : '<p style="margin-top:12px;font-size:12px;color:var(--text-secondary);">Conexión de número propio (Coexistence) habilitada tras aprobación Meta Tech Provider.</p>'
    }
  `;

  waCard.querySelector('#embeddedSignupBtn')?.addEventListener('click', () => {
    const msgEl = waCard.querySelector('#waTestMsg');
    if (!window.FB || !publicConfig?.metaAppId || !publicConfig?.metaEmbeddedSignupConfigId) {
      msgEl.className = 'ws-feedback error';
      msgEl.textContent = 'Configura META_APP_ID y META_EMBEDDED_SIGNUP_CONFIG_ID en Vercel.';
      return;
    }
    window.FB.init({ appId: publicConfig.metaAppId, autoLogAppEvents: true, xfbml: true, version: 'v21.0' });
    let sessionMeta = {};
    const onMessage = (event) => {
      if (event.origin !== 'https://www.facebook.com' && event.origin !== 'https://web.facebook.com') return;
      try {
        const parsed = JSON.parse(event.data);
        if (parsed.type === 'WA_EMBEDDED_SIGNUP' && parsed.event === 'FINISH') {
          sessionMeta = parsed.data || {};
        }
      } catch {}
    };
    window.addEventListener('message', onMessage);

    window.FB.login(
      async (response) => {
        window.removeEventListener('message', onMessage);
        if (!response.authResponse?.code) {
          msgEl.className = 'ws-feedback error';
          msgEl.textContent = 'Conexión cancelada.';
          return;
        }
        const saveRes = await apiFetch('/api/whatsapp/embedded-signup', {
          method: 'POST',
          body: JSON.stringify({
            code: response.authResponse.code,
            phone_number_id: sessionMeta.phone_number_id,
            waba_id: sessionMeta.waba_id,
          }),
        });
        if (saveRes.ok) {
          msgEl.className = 'ws-feedback ok';
          msgEl.textContent = '¡Número propio conectado en modo Coexistence!';
          await refreshProfile();
        } else {
          msgEl.className = 'ws-feedback error';
          msgEl.textContent = 'No se pudo guardar la conexión de WhatsApp.';
        }
      },
      {
        config_id: publicConfig.metaEmbeddedSignupConfigId,
        response_type: 'code',
        override_default_response_type: true,
        extras: { setup: {}, featureType: 'whatsapp_business_app_onboarding', sessionInfoVersion: '3' },
      }
    );
  });

  waCard.querySelector('#settingsCopyWaBtn')?.addEventListener('click', async () => {
    const msgEl = waCard.querySelector('#waTestMsg');
    try {
      await navigator.clipboard.writeText(deepLink);
      msgEl.className = 'ws-feedback ok';
      msgEl.textContent = 'Enlace de WhatsApp copiado al portapapeles.';
    } catch {
      msgEl.className = 'ws-feedback error';
      msgEl.textContent = 'No se pudo copiar automáticamente; selecciona el enlace manualmente.';
    }
  });

  waCard.querySelector('#testWaCodeBtn')?.addEventListener('click', async () => {
    const msgEl = waCard.querySelector('#waTestMsg');
    const phone = profile.barber.public_phone;
    if (!phone) {
      msgEl.className = 'ws-feedback error';
      msgEl.textContent = 'Guarda primero tu número de WhatsApp en Perfil de la Barbería.';
      return;
    }
    const res = await apiFetch('/api/barber/verify/send', {
      method: 'POST',
      body: JSON.stringify({ channel: 'whatsapp', target: phone }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      msgEl.className = 'ws-feedback ok';
      msgEl.textContent = 'Código enviado a tu WhatsApp. Ingrésalo abajo para confirmar.';
    } else {
      msgEl.className = 'ws-feedback error';
      msgEl.textContent = data.error || 'No se pudo enviar el código OTP.';
    }
  });

  waCard.querySelector('#confirmWaOtpForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const msgEl = waCard.querySelector('#waTestMsg');
    const code = String(new FormData(e.target).get('code') || '').trim();
    const res = await apiFetch('/api/barber/verify/confirm', {
      method: 'POST',
      body: JSON.stringify({ channel: 'whatsapp', code }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      msgEl.className = 'ws-feedback ok';
      msgEl.textContent = 'WhatsApp verificado correctamente.';
      await refreshProfile();
    } else {
      msgEl.className = 'ws-feedback error';
      msgEl.textContent = data.error || 'Código inválido o expirado.';
    }
  });

  if (profileCard) {
    const sched = profile.barber.work_schedule || {};
    profileCard.innerHTML = `
      <div class="ws-panel-header">
        <h3 class="ws-panel-title">Perfil y Horario de la Barbería</h3>
      </div>
      <form id="barberProfileForm">
        <label class="ws-field-label">Tu nombre</label>
        <input class="ws-input" name="display_name" value="${escapeHtml(profile.barber.display_name || '')}" required />

        <label class="ws-field-label">Nombre de la barbería</label>
        <input class="ws-input" name="shop_name" value="${escapeHtml(profile.barber.shop_name || '')}" required />

        <label class="ws-field-label">WhatsApp público (+57)</label>
        <input class="ws-input" name="public_phone" type="tel" value="${escapeHtml(profile.barber.public_phone || '')}" />

        <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
          <div>
            <label class="ws-field-label">Hora apertura</label>
            <input class="ws-input" name="open_time" type="time" value="${escapeHtml(sched.open_time || '08:00')}" />
          </div>
          <div>
            <label class="ws-field-label">Hora cierre</label>
            <input class="ws-input" name="close_time" type="time" value="${escapeHtml(sched.close_time || '20:00')}" />
          </div>
        </div>

        <p id="profileSaveMsg" class="ws-feedback"></p>
        <button class="ws-btn ws-btn-primary" type="submit" style="width:100%;">Guardar Perfil</button>
      </form>
    `;

    profileCard.querySelector('#barberProfileForm')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const msgEl = profileCard.querySelector('#profileSaveMsg');
      const form = new FormData(e.target);
      const res = await apiFetch('/api/barber/settings', {
        method: 'PATCH',
        body: JSON.stringify({
          display_name: String(form.get('display_name') || '').trim(),
          shop_name: String(form.get('shop_name') || '').trim(),
          public_phone: String(form.get('public_phone') || '').trim(),
          work_schedule: {
            ...sched,
            open_time: String(form.get('open_time') || '08:00'),
            close_time: String(form.get('close_time') || '20:00'),
          },
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        msgEl.className = 'ws-feedback error';
        msgEl.textContent = data.error || 'No se pudo actualizar el perfil.';
        return;
      }
      msgEl.className = 'ws-feedback ok';
      msgEl.textContent = 'Perfil y horario guardados.';
      await refreshProfile();
    });
  }
}
