import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import {
  addDaysIso,
  computeAppointmentsRevenue,
  formatBogotaDateLabel,
  formatCop,
  getBogotaTodayIso,
  getDayAppointments,
  getSharedWhatsappDeepLink,
  notifyState,
  refreshAppointmentsWindow,
  refreshProfile,
  refreshServices,
  subscribeState,
  workspaceState,
} from './state.js';
import { openNewBookingModal, renderAgenda } from './agenda.js';
import { openServiceModal, renderServices } from './services.js';
import { renderCaja } from './caja.js';
import { renderWhatsappAndProfile } from './whatsapp-setup.js';
import { renderBilling } from './billing.js';

const THEME_STORAGE_KEY = 'familia1969_theme';

const loginSection = document.getElementById('loginSection');
const registerSection = document.getElementById('registerSection');
const onboardingSection = document.getElementById('onboardingSection');
const workspaceSection = document.getElementById('workspaceSection');
const loginMsg = document.getElementById('loginMsg');
const registerMsg = document.getElementById('registerMsg');
const onboardingMsg = document.getElementById('onboardingMsg');

const themeButtons = [
  document.getElementById('authThemeToggleBtn'),
  document.getElementById('themeToggleBtn'),
].filter(Boolean);

function applyTheme(theme) {
  const isDay = theme === 'daylight';
  if (isDay) {
    document.documentElement.setAttribute('data-theme', 'daylight');
  } else {
    document.documentElement.removeAttribute('data-theme');
  }
  themeButtons.forEach((btn) => {
    btn.textContent = isDay ? 'Modo Oscuro' : 'Modo Día';
  });
  try {
    localStorage.setItem(THEME_STORAGE_KEY, isDay ? 'daylight' : 'dark');
  } catch {
    // ignore storage failures
  }
}

function initTheme() {
  let saved = 'dark';
  try {
    saved = localStorage.getItem(THEME_STORAGE_KEY) || 'dark';
  } catch {
    saved = 'dark';
  }
  applyTheme(saved);
  themeButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const currentlyDay = document.documentElement.getAttribute('data-theme') === 'daylight';
      applyTheme(currentlyDay ? 'dark' : 'daylight');
    });
  });
}

function showAuthView(mode) {
  document.body.classList.remove('is-workspace');
  if (mode === 'register') {
    loginSection.classList.add('hidden');
    registerSection.classList.remove('hidden');
  } else {
    registerSection.classList.add('hidden');
    loginSection.classList.remove('hidden');
  }
}

function toggleMobileDrawer(open) {
  document.getElementById('wsSidebar')?.classList.toggle('open', open);
  document.getElementById('drawerBackdrop')?.classList.toggle('open', open);
}

function switchTab(tabName) {
  workspaceState.activeTab = tabName;
  const panes = {
    agenda: 'tab-agenda-view',
    services: 'tab-services-view',
    caja: 'tab-caja-view',
    settings: 'tab-settings-view',
  };
  Object.entries(panes).forEach(([key, id]) => {
    document.getElementById(id)?.classList.toggle('hidden', key !== tabName);
  });

  document.querySelectorAll('[data-tab]').forEach((el) => {
    el.classList.toggle('active', el.dataset.tab === tabName);
  });

  toggleMobileDrawer(false);
  renderActiveTab();
}

function renderActiveTab() {
  if (workspaceState.activeTab === 'agenda') renderAgenda();
  else if (workspaceState.activeTab === 'services') renderServices();
  else if (workspaceState.activeTab === 'caja') renderCaja();
  else if (workspaceState.activeTab === 'settings') {
    renderWhatsappAndProfile();
    renderBilling();
  }
}

function updateShellChrome() {
  const profile = workspaceState.profile;
  if (!profile) return;

  const barberName = profile.barber.display_name || 'Barbero';
  const shopName = profile.barber.shop_name || 'Mi Barbería';
  const initials = barberName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0].toUpperCase())
    .join('') || 'BR';

  document.getElementById('sidebarAvatar').textContent = initials;
  document.getElementById('sidebarBarberName').textContent = barberName;
  const shopEl = document.getElementById('sidebarShopName');
  if (shopEl) {
    shopEl.innerHTML = `<span class="ws-pulse-dot"></span><span>${shopName.replace(/</g, '&lt;')}</span>`;
  }

  const rawLimit = profile.quota.limit;
  const isUnlimited =
    rawLimit === null ||
    rawLimit === undefined ||
    !Number.isFinite(Number(rawLimit)) ||
    Number(rawLimit) >= 1000000;
  const limit = isUnlimited ? Infinity : Number(rawLimit);
  const used = Number(profile.quota.used || 0);
  const limitLabel = isUnlimited ? '∞' : String(limit);
  const pct = isUnlimited
    ? used > 0
      ? Math.min(100, used * 4)
      : 0
    : limit > 0
    ? Math.min(100, Math.round((used / limit) * 100))
    : 0;

  const isLifetime = Boolean(profile.barber.is_vip_lifetime);
  const effPlan = String(profile.quota.effectivePlan || 'basico').toLowerCase();
  const isPaidVip = !isLifetime && (effPlan === 'inicio' || effPlan === 'premium');
  const planDisplayLabel = isLifetime
    ? 'VIP DE POR VIDA'
    : isPaidVip
    ? `VIP PAGO · ${effPlan.toUpperCase()}`
    : 'PLAN BÁSICO';

  document.getElementById('sidebarPlanLabel').textContent = planDisplayLabel;
  document.getElementById('sidebarQuotaLabel').textContent = `${used} / ${limitLabel}`;
  document.getElementById('sidebarQuotaFill').style.width = `${pct}%`;
  document.getElementById('graceBadge')?.classList.toggle('hidden', !profile.quota.inGrace);

  const planPill = document.getElementById('topbarPlanPill');
  if (planPill) {
    planPill.textContent = `${planDisplayLabel} · ${used}/${limitLabel}`;
  }

  // Date & KPIs
  document.getElementById('topbarDateLabel').textContent = formatBogotaDateLabel(workspaceState.selectedDate);

  const todayIso = getBogotaTodayIso();
  const todayApts = getDayAppointments(todayIso);
  const todayRevenue = computeAppointmentsRevenue(todayApts);
  const todayActiveCount = todayApts.filter((a) => a.status !== 'CANCELLED').length;

  document.getElementById('topbarRevenue').textContent = formatCop(todayRevenue);
  document.getElementById('topbarBookings').textContent = String(todayActiveCount);
  document.getElementById('navAgendaCount').textContent = String(todayActiveCount);
  document.getElementById('navServicesCount').textContent = String(
    (workspaceState.services || []).filter((s) => s.is_active !== false).length
  );
}

function bindShellEvents(supabase, loadWorkspace) {
  if (bindShellEvents.bound) return;
  bindShellEvents.bound = true;

  document.querySelectorAll('[data-tab]').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  document.getElementById('topbarPlanPill')?.addEventListener('click', () => switchTab('settings'));
  document.getElementById('openSidebarBtn')?.addEventListener('click', () => toggleMobileDrawer(true));
  document.getElementById('closeSidebarBtn')?.addEventListener('click', () => toggleMobileDrawer(false));
  document.getElementById('drawerBackdrop')?.addEventListener('click', () => toggleMobileDrawer(false));

  document.getElementById('prevDayBtn')?.addEventListener('click', async () => {
    workspaceState.selectedDate = addDaysIso(workspaceState.selectedDate, -1);
    await refreshAppointmentsWindow(workspaceState.selectedDate);
    notifyState();
  });

  document.getElementById('nextDayBtn')?.addEventListener('click', async () => {
    workspaceState.selectedDate = addDaysIso(workspaceState.selectedDate, 1);
    await refreshAppointmentsWindow(workspaceState.selectedDate);
    notifyState();
  });

  document.getElementById('todayBtn')?.addEventListener('click', async () => {
    workspaceState.selectedDate = getBogotaTodayIso();
    await refreshAppointmentsWindow(workspaceState.selectedDate);
    notifyState();
  });

  document.getElementById('quickNewServiceBtn')?.addEventListener('click', () => openServiceModal());
  document.getElementById('quickNewBookingBtn')?.addEventListener('click', () => openNewBookingModal());

  document.getElementById('syncWorkspaceBtn')?.addEventListener('click', async () => {
    await Promise.all([
      refreshProfile(),
      refreshServices(),
      refreshAppointmentsWindow(workspaceState.selectedDate, true),
    ]);
    renderActiveTab();
  });

  document.getElementById('copyWaLinkBtn')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    const deepLink = getSharedWhatsappDeepLink();
    if (!deepLink) return;
    try {
      await navigator.clipboard.writeText(deepLink);
      const label = btn.querySelector('span');
      if (label) {
        const prev = label.textContent;
        label.textContent = '¡Copiado!';
        setTimeout(() => {
          label.textContent = prev;
        }, 1600);
      }
    } catch {
      switchTab('settings');
    }
  });

  document.getElementById('logoutBtn')?.addEventListener('click', async () => {
    await supabase.auth.signOut();
    await loadWorkspace(null);
  });

  subscribeState(() => {
    updateShellChrome();
    renderActiveTab();
  });
}
bindShellEvents.bound = false;

async function bootstrap() {
  initTheme();

  const cfgRes = await fetch('/api/public-config');
  const publicConfig = await cfgRes.json();
  const supabase = createClient(publicConfig.supabaseUrl, publicConfig.supabaseAnonKey);
  workspaceState.supabase = supabase;
  workspaceState.publicConfig = publicConfig;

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
      workspaceState.profile = null;
      workspaceState.services = [];
      workspaceState.appointments = [];
      workspaceState.rangeStart = null;
      workspaceState.rangeEnd = null;
      showAuthView(urlMode === 'register' ? 'register' : 'login');
      onboardingSection.classList.add('hidden');
      workspaceSection.classList.add('hidden');
      return;
    }

    loginSection.classList.add('hidden');
    registerSection.classList.add('hidden');

    const token = session.access_token;
    const settingsRes = await fetch('/api/barber/settings', {
      headers: { Authorization: `Bearer ${token}` },
    });

    if (settingsRes.status === 401) {
      await supabase.auth.signOut();
      await loadWorkspace(null);
      return;
    }

    if (settingsRes.status === 404) {
      document.body.classList.remove('is-workspace');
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
          const err = await createRes.json().catch(() => ({}));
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

    workspaceState.profile = await settingsRes.json();
    workspaceState.onUnauthorized = async () => {
      await supabase.auth.signOut();
      await loadWorkspace(null);
    };

    onboardingSection.classList.add('hidden');
    workspaceSection.classList.remove('hidden');
    document.body.classList.add('is-workspace');

    bindShellEvents(supabase, loadWorkspace);

    await Promise.all([
      refreshServices(),
      refreshAppointmentsWindow(workspaceState.selectedDate, true),
    ]);
    updateShellChrome();
    switchTab(workspaceState.activeTab || 'agenda');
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

  const { data } = await supabase.auth.getSession();
  await loadWorkspace(data.session);
}

bootstrap();
