import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { initAgenda } from './agenda.js';
import { initServices } from './services.js';
import { initWhatsappSetup } from './whatsapp-setup.js';
import { initBilling } from './billing.js';

const themeBtn = document.getElementById('themeToggleBtn');
const logoutBtn = document.getElementById('logoutBtn');
const authSection = document.getElementById('authSection');
const onboardingSection = document.getElementById('onboardingSection');
const workspaceSection = document.getElementById('workspaceSection');
const authMsg = document.getElementById('authMsg');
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

async function bootstrap() {
  const cfgRes = await fetch('/api/public-config');
  const publicConfig = await cfgRes.json();
  const supabase = createClient(publicConfig.supabaseUrl, publicConfig.supabaseAnonKey);

  async function loadWorkspace(session) {
    if (!session) {
      authSection.classList.remove('hidden');
      onboardingSection.classList.add('hidden');
      workspaceSection.classList.add('hidden');
      logoutBtn.classList.add('hidden');
      return;
    }

    authSection.classList.add('hidden');
    logoutBtn.classList.remove('hidden');

    const token = session.access_token;
    const settingsRes = await fetch('/api/barber/settings', {
      headers: { Authorization: `Bearer ${token}` },
    });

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

  document.getElementById('loginBtn')?.addEventListener('click', async () => {
    const email = document.getElementById('emailInput').value.trim();
    const password = document.getElementById('passwordInput').value;
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) {
      authMsg.textContent = error.message;
      return;
    }
    await loadWorkspace(data.session);
  });

  document.getElementById('registerBtn')?.addEventListener('click', async () => {
    if (!document.getElementById('consentCheck').checked) {
      authMsg.textContent = 'Debes aceptar la Política de Privacidad (Ley 1581 de 2012) para registrarte.';
      return;
    }
    const email = document.getElementById('emailInput').value.trim();
    const password = document.getElementById('passwordInput').value;
    const { data, error } = await supabase.auth.signUp({ email, password });
    if (error) {
      authMsg.textContent = error.message;
      return;
    }
    if (data.session) {
      await fetch('/api/barber/consent', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${data.session.access_token}`,
        },
        body: JSON.stringify({ policy_version: publicConfig.policyVersion }),
      });
      await loadWorkspace(data.session);
    } else {
      authMsg.textContent = 'Revisa tu correo para confirmar tu cuenta e iniciar sesión.';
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
