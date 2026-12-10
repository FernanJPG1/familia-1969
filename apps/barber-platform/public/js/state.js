const BOGOTA_TZ = 'America/Bogota';

export const workspaceState = {
  supabase: null,
  publicConfig: null,
  profile: null,
  services: [],
  appointments: [],
  rangeStart: null,
  rangeEnd: null,
  selectedDate: getBogotaTodayIso(),
  activeTab: 'agenda',
  onUnauthorized: null,
  listeners: new Set(),
};

export function getBogotaTodayIso() {
  return new Date().toLocaleDateString('en-CA', { timeZone: BOGOTA_TZ });
}

export function addDaysIso(isoDate, deltaDays) {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

export function formatBogotaDateLabel(isoDate) {
  const dt = new Date(`${isoDate}T12:00:00-05:00`);
  return dt.toLocaleDateString('es-CO', {
    timeZone: BOGOTA_TZ,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });
}

export function toBogotaIsoDate(timestamp) {
  return new Date(timestamp).toLocaleDateString('en-CA', { timeZone: BOGOTA_TZ });
}

export function formatCop(amount) {
  return `$${Number(amount || 0).toLocaleString('es-CO')}`;
}

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function subscribeState(fn) {
  workspaceState.listeners.add(fn);
  return () => workspaceState.listeners.delete(fn);
}

export function notifyState() {
  for (const fn of workspaceState.listeners) {
    fn(workspaceState);
  }
}

export async function apiFetch(path, options = {}) {
  if (!workspaceState.supabase) {
    throw new Error('Supabase no inicializado');
  }
  const { data } = await workspaceState.supabase.auth.getSession();
  const token = data?.session?.access_token;
  if (!token) {
    if (workspaceState.onUnauthorized) await workspaceState.onUnauthorized();
    throw new Error('Sesión expirada');
  }

  const headers = {
    ...(options.headers || {}),
    Authorization: `Bearer ${token}`,
  };
  if (options.body && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }

  const res = await fetch(path, { ...options, headers });
  if (res.status === 401) {
    if (workspaceState.onUnauthorized) await workspaceState.onUnauthorized();
    throw new Error('Sesión expirada');
  }
  return res;
}

export async function refreshServices() {
  const res = await apiFetch('/api/barber/services');
  if (!res.ok) throw new Error('No se pudieron cargar los servicios');
  const data = await res.json();
  workspaceState.services = data.services || [];
  notifyState();
}

export async function refreshAppointmentsWindow(centerDateIso = workspaceState.selectedDate, force = false) {
  const neededStart = addDaysIso(centerDateIso, -3);
  const neededEnd = addDaysIso(centerDateIso, 3);

  if (
    !force &&
    workspaceState.rangeStart &&
    workspaceState.rangeEnd &&
    centerDateIso >= workspaceState.rangeStart &&
    centerDateIso <= workspaceState.rangeEnd
  ) {
    return;
  }

  const fromIso = new Date(`${neededStart}T00:00:00-05:00`).toISOString();
  const toIso = new Date(`${neededEnd}T23:59:59-05:00`).toISOString();

  const res = await apiFetch(
    `/api/barber/appointments?from=${encodeURIComponent(fromIso)}&to=${encodeURIComponent(toIso)}`
  );
  if (!res.ok) throw new Error('No se pudieron cargar las citas');
  const data = await res.json();
  workspaceState.appointments = data.appointments || [];
  workspaceState.rangeStart = neededStart;
  workspaceState.rangeEnd = neededEnd;
  notifyState();
}

export async function refreshProfile() {
  const res = await apiFetch('/api/barber/settings');
  if (!res.ok) throw new Error('No se pudo cargar el perfil');
  workspaceState.profile = await res.json();
  notifyState();
}

export function getServiceById(serviceId) {
  if (!serviceId) return null;
  return workspaceState.services.find((s) => s.id === serviceId) || null;
}

export function getDayAppointments(isoDate = workspaceState.selectedDate) {
  return workspaceState.appointments
    .filter((a) => toBogotaIsoDate(a.starts_at) === isoDate)
    .sort((a, b) => new Date(a.starts_at) - new Date(b.starts_at));
}

export function getNextClient(isoDate = getBogotaTodayIso()) {
  const now = Date.now();
  return (
    workspaceState.appointments
      .filter(
        (a) =>
          toBogotaIsoDate(a.starts_at) === isoDate &&
          a.status === 'CONFIRMED' &&
          new Date(a.ends_at || a.starts_at).getTime() >= now - 15 * 60 * 1000
      )
      .sort((a, b) => new Date(a.starts_at) - new Date(b.starts_at))[0] || null
  );
}

export function computeAppointmentsRevenue(appointmentsList) {
  return appointmentsList.reduce((sum, apt) => {
    if (apt.status !== 'COMPLETED') return sum;
    const svc = getServiceById(apt.service_id);
    return sum + Number(svc?.price_cop || 0);
  }, 0);
}

export function getSharedWhatsappDeepLink() {
  const slug = workspaceState.profile?.barber?.slug || '';
  const e164 = (workspaceState.publicConfig?.sharedWhatsappE164 || '').replace(/\D/g, '');
  if (!slug) return '';
  return e164 ? `https://wa.me/${e164}?text=${encodeURIComponent(`RESERVAR-${slug}`)}` : `RESERVAR-${slug}`;
}

export function openModal(html, onMount) {
  const host = document.getElementById('workspaceModalHost');
  if (!host) return;
  host.innerHTML = `<div class="ws-modal-sheet">${html}</div>`;
  host.classList.remove('hidden');

  host.onclick = (e) => {
    if (e.target === host) closeModal();
  };
  if (onMount) onMount(host, closeModal);
}

export function closeModal() {
  const host = document.getElementById('workspaceModalHost');
  if (!host) return;
  host.classList.add('hidden');
  host.innerHTML = '';
}
