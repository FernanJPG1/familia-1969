import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { initAgenda } from './agenda.js';
import { initServices } from './services.js';
import { initWhatsappSetup } from './whatsapp-setup.js';
import { initBilling } from './billing.js';

const themeBtn = document.getElementById('themeToggleBtn');
const logoutBtn = document.getElementById('logoutBtn');
const loginSection = document.getElementById('loginSection');
const registerSection = document.getElementById('registerSection');
const onboardingSection = document.getElementById('onboardingSection');
const workspaceSection = document.getElementById('workspaceSection');
const loginMsg = document.getElementById('loginMsg');
const registerMsg = document.getElementById('registerMsg');
const onboardingMsg = document.getElementById('onboardingMsg');

themeBtn?.addEventListener('click', () => {
  const isDay = document.documentElement.getAttribute('data-theme') === 'daylight';
  if (isDay) {
    document.documentElement.removeAttribute('data-theme');
    themeBtn.textContent = 'Modo Día';
  } else {
    document.documentElement.setAttribute('data-theme', 'daylight');
    themeBtn.textContent = 'Modo Oscuro';
  }
});

function showAuthView(mode) {
  if (mode === 'register') {
    loginSection.classList.add('hidden');
    registerSection.classList.remove('hidden');
  } else {
    registerSection.classList.add('hidden');
    loginSection.classList.remove('hidden');
  }
}

async function bootstrap() {
  const cfgRes = await fetch('/api/public-config');
  const publicConfig = await cfgRes.json();
  const supabase = createClient(publicConfig.supabaseUrl, publicConfig.supabaseAnonKey);

  const urlMode = new URLSearchParams(window.location.search).get('mode');

  document.getElementById('goRegisterLink')?.addEventListener('click', (e) => {
    e.preventDefault();
    history.replaceState(null, '', '/app?mode=register');
    showAuthView('register');
  });

  document.getElementById('goLoginLink')?.addEventListener('click', (e) => {
    e.preventDefault();
    history.replaceState(null, '', '/app');
    showAuthView('login');
  });

  async function loadWorkspace(session) {
    if (!session) {
      showAuthView(urlMode === 'register' ? 'register' : 'login');
      onboardingSection.classList.add('hidden');
      workspaceSection.classList.add('hidden');
      logoutBtn.classList.add('hidden');
      return;
    }

    loginSection.classList.add('hidden');
    registerSection.classList.add('hidden');
    logoutBtn.classList.remove('hidden');

    const token = session.access_token;
    const settingsRes = await fetch('/api/barber/settings', {
      headers: { Authorization: `Bearer ${token}` },
    });

    if (settingsRes.status === 401) {
      await supabase.auth.signOut();
      showAuthView(urlMode === 'register' ? 'register' : 'login');
      onboardingSection.classList.add('hidden');
      workspaceSection.classList.add('hidden');
      logoutBtn.classList.add('hidden');
      return;
    }

    if (settingsRes.status === 404) {
      onboardingSection.classList.remove('hidden');
      workspaceSection.classList.add('hidden');
      document.getElementById('createProfileBtn').onclick = async () => {
        const display_name = document.getElementById('displayNameInput').value.trim();
        const shop_name = document.getElementById('shopNameInput').value.trim();
        const public_phone = document.getElementById('publicPhoneInput').value.trim();
        const createRes = await fetch('/api/barber/profile', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ display_name, shop_name, public_phone }),
        });
        if (!createRes.ok) {
          const err = await createRes.json();
          onboardingMsg.textContent = err.error || 'Error creando perfil';
          return;
        }
        await loadWorkspace(session);
      };
      return;
    }

    if (!settingsRes.ok) {
      const errBody = await settingsRes.json().catch(() => ({}));
      loginMsg.textContent = errBody.error || 'Error cargando tu perfil.';
      showAuthView('login');
      return;
    }

    onboardingSection.classList.add('hidden');
    workspaceSection.classList.remove('hidden');

    const profile = await settingsRes.json();
    document.getElementById('shopTitle').textContent = profile.barber.shop_name;
    const limitLabel = profile.quota.limit >= 1000000 ? 'Ilimitadas' : profile.quota.limit;
    document.getElementById('quotaText').textContent =
      `Plan efectivo: ${profile.quota.effectivePlan.toUpperCase()} · Citas bot esta semana (${profile.quota.week}): ${profile.quota.used} / ${limitLabel}`;

    if (profile.quota.inGrace) {
      document.getElementById('graceBadge').classList.remove('hidden');
    }

    await Promise.all([
      initAgenda(token),
      initServices(token),
      initWhatsappSetup(token, profile, publicConfig),
      initBilling(token, profile, publicConfig),
    ]);
  }

  document.getElementById('loginForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    loginMsg.textContent = '';
    const email = document.getElementById('loginEmail').value.trim();
    const password = document.getElementById('loginPassword').value;
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) {
      loginMsg.textContent = error.message;
      return;
    }
    await loadWorkspace(data.session);
  });

  document.getElementById('registerForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    registerMsg.textContent = '';
    const consent_accepted = document.getElementById('consentCheck').checked;
    const display_name = document.getElementById('regName').value.trim();
    const shop_name = document.getElementById('regShop').value.trim();
    const public_phone = document.getElementById('regPhone').value.trim();
    const email = document.getElementById('regEmail').value.trim();
    const password = document.getElementById('regPassword').value;

    const btn = document.getElementById('registerBtn');
    btn.disabled = true;
    btn.textContent = 'Creando cuenta...';

    try {
      const res = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email,
          password,
          display_name,
          shop_name,
          public_phone,
          consent_accepted,
          policy_version: publicConfig.policyVersion,
        }),
      });
      const payload = await res.json();
      if (!res.ok) {
        registerMsg.textContent = payload.error || 'No se pudo completar el registro.';
        return;
      }

      const { data, error } = await supabase.auth.signInWithPassword({ email, password });
      if (error || !data.session) {
        registerMsg.textContent = error?.message || 'Cuenta creada. Inicia sesión para continuar.';
        return;
      }
      await loadWorkspace(data.session);
    } finally {
      btn.disabled = false;
      btn.textContent = 'Crear mi cuenta gratis';
    }
  });

  logoutBtn?.addEventListener('click', async () => {
    await supabase.auth.signOut();
    await loadWorkspace(null);
  });

  const { data: { session } } = await supabase.auth.getSession();
  await loadWorkspace(session);
}

bootstrap();
