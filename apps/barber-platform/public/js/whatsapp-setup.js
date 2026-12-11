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
    whatsapp_verified: false,
    bot_enabled: true,
    welcome_message: '',
    booking_confirmation_message: '',
    handoff_message: '',
  };
  const botEnabled = channel.bot_enabled !== false;
  const isVerified = Boolean(channel.whatsapp_verified);

  waCard.innerHTML = `
    <div class="ws-panel-header">
      <h3 class="ws-panel-title">Canal de WhatsApp</h3>
      <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">
        <span class="ws-status-pill ${isVerified ? 'completed' : ''}">${isVerified ? 'Verificado' : 'Pendiente OTP'}</span>
        <span class="ws-status-pill completed">${escapeHtml(channel.connection_status)}</span>
      </div>
    </div>

    <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;padding:10px 12px;background:var(--bg-elevated);border:1px solid var(--border-subtle);border-radius:10px;margin-bottom:12px;">
      <div>
        <div style="font-size:13px;font-weight:600;color:var(--text-primary);">Bot de respuestas automáticas</div>
        <div style="font-size:11px;color:var(--text-secondary);">Se activa automáticamente al vincular o verificar tu número.</div>
      </div>
      <label style="display:flex;align-items:center;gap:6px;cursor:pointer;font-size:12px;color:var(--text-primary);">
        <input id="botEnabledToggle" type="checkbox" ${botEnabled ? 'checked' : ''} />
        <span>${botEnabled ? 'Activo' : 'Pausado'}</span>
      </label>
    </div>

    <p style="font-size:13px;color:var(--text-secondary);margin-bottom:10px;">
      Recordatorios este mes: <strong style="color:var(--text-primary);">${channel.monthly_utility_count ?? 0} / 1,500</strong>
    </p>

    <label class="ws-field-label">Enlace directo compartido para tus clientes</label>
    <code style="display:block;padding:10px;background:var(--bg-elevated);border:1px solid var(--border-subtle);border-radius:10px;word-break:break-all;font-size:12px;margin-bottom:10px;color:var(--ws-accent-cyan);">${escapeHtml(deepLink)}</code>

    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:14px;">
      <button id="settingsCopyWaBtn" class="ws-btn ws-btn-wa" type="button">Copiar enlace</button>
      ${
        deepLink.startsWith('https://')
          ? `<a class="ws-btn" href="${escapeHtml(deepLink)}" target="_blank" rel="noopener noreferrer" style="text-decoration:none;">Probar bot en WhatsApp</a>`
          : ''
      }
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

    <hr style="border:none;border-top:1px solid var(--border-subtle);margin:16px 0;" />

    <form id="botMessagesForm">
      <div style="font-size:14px;font-weight:600;color:var(--text-primary);margin-bottom:4px;">Mensajes predeterminados del Bot</div>
      <p style="font-size:12px;color:var(--text-secondary);margin-bottom:12px;">
        Deja un campo vacío para usar el mensaje estándar. Máximo 500 caracteres por mensaje.
      </p>

      <label class="ws-field-label">Saludo inicial (variables: <code>{cliente}</code>, <code>{barberia}</code>)</label>
      <textarea class="ws-input" name="welcome_message" rows="2" maxlength="500" placeholder="¡Hola {cliente}! Bienvenido a {barberia}. Selecciona el servicio que deseas agendar:">${escapeHtml(channel.welcome_message || '')}</textarea>

      <label class="ws-field-label">Confirmación de cita (variables: <code>{cliente}</code>, <code>{barberia}</code>, <code>{servicio}</code>, <code>{fecha}</code>, <code>{hora}</code>)</label>
      <textarea class="ws-input" name="booking_confirmation_message" rows="2" maxlength="500" placeholder="¡Listo {cliente}! Tu cita de {servicio} en {barberia} el {fecha} a las {hora} quedó confirmada.">${escapeHtml(channel.booking_confirmation_message || '')}</textarea>

      <label class="ws-field-label">Mensaje cuando el bot está pausado o sin cupo (variables: <code>{cliente}</code>, <code>{barberia}</code>, <code>{enlace}</code>)</label>
      <textarea class="ws-input" name="handoff_message" rows="2" maxlength="500" placeholder="¡Hola {cliente}! En {barberia} te atendemos directo aquí: {enlace}">${escapeHtml(channel.handoff_message || '')}</textarea>

      <button class="ws-btn ws-btn-primary" type="submit" style="width:100%;margin-top:6px;">Guardar mensajes predeterminados</button>
      <p id="botMessagesFeedback" class="ws-feedback"></p>
    </form>
  `;

  waCard.querySelector('#botEnabledToggle')?.addEventListener('change', async (e) => {
    const msgEl = waCard.querySelector('#waTestMsg');
    const enabled = Boolean(e.target.checked);
    const res = await apiFetch('/api/barber/settings', {
      method: 'PATCH',
      body: JSON.stringify({ bot_enabled: enabled }),
    });
    if (res.ok) {
      msgEl.className = 'ws-feedback ok';
      msgEl.textContent = enabled ? 'Bot activado.' : 'Bot pausado.';
      await refreshProfile();
      renderWhatsappAndProfile();
    } else {
      e.target.checked = !enabled;
      msgEl.className = 'ws-feedback error';
      msgEl.textContent = 'No se pudo actualizar el estado del bot.';
    }
  });

  waCard.querySelector('#botMessagesForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fb = waCard.querySelector('#botMessagesFeedback');
    const fd = new FormData(e.target);
    const res = await apiFetch('/api/barber/settings', {
      method: 'PATCH',
      body: JSON.stringify({
        welcome_message: String(fd.get('welcome_message') || ''),
        booking_confirmation_message: String(fd.get('booking_confirmation_message') || ''),
        handoff_message: String(fd.get('handoff_message') || ''),
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      fb.className = 'ws-feedback ok';
      fb.textContent = 'Mensajes predeterminados guardados.';
      await refreshProfile();
    } else {
      fb.className = 'ws-feedback error';
      fb.textContent = data.error || 'No se pudieron guardar los mensajes.';
    }
  });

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
      msgEl.textContent = data.welcomeSent
        ? '¡WhatsApp verificado y bot activado! Ya te enviamos el menú de prueba a tu WhatsApp.'
        : '¡WhatsApp verificado y bot activado! Usa "Probar bot en WhatsApp" para iniciar el chat.';
      await refreshProfile();
      renderWhatsappAndProfile();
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
