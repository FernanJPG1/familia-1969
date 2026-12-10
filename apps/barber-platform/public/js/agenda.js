import {
  addDaysIso,
  apiFetch,
  escapeHtml,
  formatBogotaDateLabel,
  formatCop,
  getDayAppointments,
  getNextClient,
  getServiceById,
  notifyState,
  openModal,
  refreshAppointmentsWindow,
  workspaceState,
} from './state.js';

const STATUS_LABELS = {
  CONFIRMED: 'Confirmada',
  COMPLETED: 'Completada',
  CANCELLED: 'Cancelada',
};

const ORIGIN_LABELS = {
  MANUAL: 'Manual',
  MANUAL_BARBER: 'Manual',
  WHATSAPP_BOT: 'WhatsApp',
  WHATSAPP: 'WhatsApp',
};

function formatTime12h(isoStr) {
  return new Date(isoStr).toLocaleTimeString('es-CO', {
    timeZone: 'America/Bogota',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

function toBogotaDatetimeLocal(isoStr) {
  const dt = new Date(isoStr);
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Bogota',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(dt);
  const get = (t) => parts.find((p) => p.type === t)?.value || '00';
  return `${get('year')}-${get('month')}-${get('day')}T${get('hour')}:${get('minute')}`;
}

function buildServiceOptions(selectedId = '') {
  const active = workspaceState.services.filter((s) => s.is_active !== false);
  if (active.length === 0) {
    return '<option value="">Crea primero un servicio en la pestaña Servicios</option>';
  }
  return active
    .map(
      (s) =>
        `<option value="${escapeHtml(s.id)}" data-duration="${s.duration_minutes}" ${
          s.id === selectedId ? 'selected' : ''
        }>${escapeHtml(s.name)} (${formatCop(s.price_cop)} · ${s.duration_minutes}m)</option>`
    )
    .join('');
}

export function openNewBookingModal(prefillHour = '09:00') {
  const activeServices = workspaceState.services.filter((s) => s.is_active !== false);
  const defaultLocal = `${workspaceState.selectedDate}T${prefillHour}`;

  openModal(
    `
    <div class="ws-panel-header" style="margin-bottom:14px;">
      <h3 class="ws-panel-title">Registrar Nueva Cita</h3>
      <button type="button" class="ws-icon-btn" id="modalCloseBtn" aria-label="Cerrar">✕</button>
    </div>
    <form id="modalBookingForm">
      <label class="ws-field-label">Nombre del cliente *</label>
      <input class="ws-input" name="client_name" placeholder="Ej. Andrés Gómez" required />

      <label class="ws-field-label">WhatsApp del cliente (opcional)</label>
      <input class="ws-input" name="client_phone" type="tel" placeholder="3001234567" />

      <label class="ws-field-label">Servicio / Tipo de corte *</label>
      <select class="ws-input" name="service_id" required ${activeServices.length === 0 ? 'disabled' : ''}>
        ${buildServiceOptions()}
      </select>

      <label class="ws-field-label">Fecha y hora *</label>
      <input class="ws-input" name="starts_at" type="datetime-local" value="${defaultLocal}" required />

      <label class="ws-field-label">Notas (opcional)</label>
      <input class="ws-input" name="notes" placeholder="Ej. Degradado medio, barba" />

      <p id="modalBookingFeedback" class="ws-feedback"></p>
      <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:8px;">
        <button type="button" class="ws-btn" id="modalCancelBtn">Cancelar</button>
        <button type="submit" class="ws-btn ws-btn-primary" ${activeServices.length === 0 ? 'disabled' : ''}>Guardar Cita</button>
      </div>
    </form>
    `,
    (host, close) => {
      host.querySelector('#modalCloseBtn')?.addEventListener('click', close);
      host.querySelector('#modalCancelBtn')?.addEventListener('click', close);
      host.querySelector('#modalBookingForm')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const fb = host.querySelector('#modalBookingFeedback');
        const form = new FormData(e.target);
        const serviceId = String(form.get('service_id') || '');
        const svc = getServiceById(serviceId);
        if (!svc) {
          fb.className = 'ws-feedback error';
          fb.textContent = 'Debes seleccionar un servicio activo.';
          return;
        }
        const startsAtIso = new Date(`${form.get('starts_at')}:00-05:00`).toISOString();
        const res = await apiFetch('/api/barber/appointments', {
          method: 'POST',
          body: JSON.stringify({
            client_name: String(form.get('client_name') || '').trim(),
            client_phone: String(form.get('client_phone') || '').trim() || undefined,
            service_id: serviceId,
            starts_at: startsAtIso,
            duration_minutes: Number(svc.duration_minutes || 30),
            notes: String(form.get('notes') || '').trim() || undefined,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          fb.className = 'ws-feedback error';
          fb.textContent = data.error || 'No se pudo guardar la cita.';
          return;
        }
        close();
        await refreshAppointmentsWindow(workspaceState.selectedDate, true);
        renderAgenda();
      });
    }
  );
}

function openEditBookingModal(apt) {
  openModal(
    `
    <div class="ws-panel-header" style="margin-bottom:14px;">
      <h3 class="ws-panel-title">Editar / Reprogramar Cita</h3>
      <button type="button" class="ws-icon-btn" id="modalCloseBtn" aria-label="Cerrar">✕</button>
    </div>
    <p style="font-size:13px;color:var(--text-secondary);margin-bottom:12px;">
      Cliente: <strong style="color:var(--text-primary);">${escapeHtml(apt.client_name)}</strong>
    </p>
    <form id="modalEditAptForm">
      <label class="ws-field-label">Nueva fecha y hora</label>
      <input class="ws-input" name="starts_at" type="datetime-local" value="${toBogotaDatetimeLocal(apt.starts_at)}" required />

      <label class="ws-field-label">Notas</label>
      <input class="ws-input" name="notes" value="${escapeHtml(apt.notes || '')}" placeholder="Notas de la cita" />

      <p id="modalEditFeedback" class="ws-feedback"></p>
      <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:8px;">
        <button type="button" class="ws-btn" id="modalCancelBtn">Cerrar</button>
        <button type="submit" class="ws-btn ws-btn-primary">Guardar Cambios</button>
      </div>
    </form>
    `,
    (host, close) => {
      host.querySelector('#modalCloseBtn')?.addEventListener('click', close);
      host.querySelector('#modalCancelBtn')?.addEventListener('click', close);
      host.querySelector('#modalEditAptForm')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const fb = host.querySelector('#modalEditFeedback');
        const form = new FormData(e.target);
        const oldDurMs = Math.max(
          15 * 60000,
          new Date(apt.ends_at || apt.starts_at).getTime() - new Date(apt.starts_at).getTime()
        );
        const newStart = new Date(`${form.get('starts_at')}:00-05:00`);
        const newEnd = new Date(newStart.getTime() + oldDurMs);

        const res = await apiFetch(`/api/barber/appointments/${apt.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            starts_at: newStart.toISOString(),
            ends_at: newEnd.toISOString(),
            notes: String(form.get('notes') || '').trim(),
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          fb.className = 'ws-feedback error';
          fb.textContent = data.error || 'No se pudo actualizar la cita.';
          return;
        }
        close();
        await refreshAppointmentsWindow(workspaceState.selectedDate, true);
        renderAgenda();
      });
    }
  );
}

export function renderAgenda() {
  const container = document.getElementById('tab-agenda-view');
  if (!container) return;

  const selectedDate = workspaceState.selectedDate;
  const dayApts = getDayAppointments(selectedDate);
  const nextClient = getNextClient();

  // 7-day carousel centered around selectedDate (-2 .. +4)
  const carouselDays = [];
  for (let offset = -2; offset <= 4; offset++) {
    const iso = addDaysIso(selectedDate, offset);
    const dt = new Date(`${iso}T12:00:00-05:00`);
    const dayName = dt.toLocaleDateString('es-CO', { timeZone: 'America/Bogota', weekday: 'short' });
    const dayNum = dt.toLocaleDateString('es-CO', { timeZone: 'America/Bogota', day: 'numeric' });
    const count = getDayAppointments(iso).filter((a) => a.status !== 'CANCELLED').length;
    carouselDays.push({ iso, dayName, dayNum, count });
  }

  const carouselHtml = carouselDays
    .map(
      (d) => `
      <button type="button" class="ws-day-chip ${d.iso === selectedDate ? 'active' : ''}" data-day="${d.iso}">
        <div class="ws-day-chip-name">${escapeHtml(d.dayName)}</div>
        <div class="ws-day-chip-num">${escapeHtml(d.dayNum)}</div>
        <div class="ws-day-chip-count">${d.count} ${d.count === 1 ? 'cita' : 'citas'}</div>
      </button>`
    )
    .join('');

  // Hourly slots 08:00 - 20:00
  const slotsHtml = [];
  for (let h = 8; h <= 20; h++) {
    const hhmm = `${String(h).padStart(2, '0')}:00`;
    const matching = dayApts.filter((a) => {
      const localHour = Number(
        new Date(a.starts_at).toLocaleTimeString('en-GB', {
          timeZone: 'America/Bogota',
          hour: '2-digit',
          hour12: false,
        })
      );
      return localHour === h;
    });

    const itemsHtml = matching
      .map((a) => {
        const svc = getServiceById(a.service_id);
        const statusClass = a.status === 'COMPLETED' ? 'completed' : a.status === 'CANCELLED' ? 'cancelled' : '';
        const statusText = STATUS_LABELS[a.status] || a.status;
        const originText = ORIGIN_LABELS[a.booking_origin] || a.booking_origin || 'Manual';
        const waDigits = String(a.client_phone || '').replace(/\D/g, '');
        const waLink = waDigits ? `https://wa.me/${waDigits.startsWith('57') ? waDigits : `57${waDigits}`}` : '';

        return `
          <div class="ws-apt-card ${statusClass}">
            <div class="ws-apt-top">
              <div>
                <div style="font-weight:800;font-size:14px;color:var(--text-primary);">
                  ${escapeHtml(a.client_name)}
                </div>
                <div style="font-size:12px;color:var(--text-secondary);margin-top:2px;">
                  ${formatTime12h(a.starts_at)} · ${svc ? `${escapeHtml(svc.name)} (${formatCop(svc.price_cop)})` : 'Sin servicio asignado'} · ${escapeHtml(originText)}
                </div>
                ${a.notes ? `<div style="font-size:11.5px;color:var(--text-secondary);margin-top:4px;">Nota: ${escapeHtml(a.notes)}</div>` : ''}
              </div>
              <span class="ws-status-pill ${statusClass}">${escapeHtml(statusText)}</span>
            </div>
            <div class="ws-apt-actions">
              ${
                a.status === 'CONFIRMED'
                  ? `<button type="button" class="ws-btn ws-btn-sm ws-btn-wa apt-status-btn" data-id="${a.id}" data-status="COMPLETED">Completar</button>
                     <button type="button" class="ws-btn ws-btn-sm apt-edit-btn" data-id="${a.id}">Reprogramar</button>
                     <button type="button" class="ws-btn ws-btn-sm ws-btn-danger apt-status-btn" data-id="${a.id}" data-status="CANCELLED">Cancelar</button>`
                  : ''
              }
              ${
                waLink
                  ? `<a class="ws-btn ws-btn-sm" href="${waLink}" target="_blank" rel="noopener" style="text-decoration:none;">WhatsApp</a>`
                  : ''
              }
            </div>
          </div>`;
      })
      .join('');

    slotsHtml.push(`
      <div class="ws-slot-row">
        <div class="ws-slot-hour">${hhmm}</div>
        <div style="display:flex;flex-direction:column;gap:8px;">
          ${
            itemsHtml ||
            `<div class="ws-slot-empty">
               <span>Disponible</span>
               <button type="button" class="ws-btn ws-btn-sm slot-quick-add" data-hour="${hhmm}">+ Agendar</button>
             </div>`
          }
        </div>
      </div>`);
  }

  // Next Up Hero Card
  const nextSvc = nextClient ? getServiceById(nextClient.service_id) : null;
  const nextUpHtml = nextClient
    ? `
      <div class="ws-next-label">Próximo Cliente Inmediato</div>
      <div style="font-size:18px;font-weight:900;color:var(--text-primary);">${escapeHtml(nextClient.client_name)}</div>
      <div style="font-size:13px;color:var(--text-secondary);margin-top:4px;">
        Hoy · <strong>${formatTime12h(nextClient.starts_at)}</strong>${nextSvc ? ` · ${escapeHtml(nextSvc.name)}` : ''}
      </div>
      <div style="display:flex;gap:8px;margin-top:12px;">
        <button type="button" class="ws-btn ws-btn-sm ws-btn-wa apt-status-btn" data-id="${nextClient.id}" data-status="COMPLETED">Marcar Completada</button>
      </div>`
    : `
      <div class="ws-next-label">Próximo Cliente Inmediato</div>
      <div style="font-size:14px;font-weight:700;color:var(--text-primary);">Sin citas pendientes para hoy</div>
      <div style="font-size:12px;color:var(--text-secondary);margin-top:4px;">Agenda un turno manual o comparte tu enlace de WhatsApp.</div>`;

  const activeServices = workspaceState.services.filter((s) => s.is_active !== false);

  container.innerHTML = `
    <div class="ws-day-carousel">${carouselHtml}</div>

    <div class="ws-agenda-grid">
      <div class="ws-panel">
        <div class="ws-panel-header">
          <h3 class="ws-panel-title">Turnos y Citas · ${escapeHtml(formatBogotaDateLabel(selectedDate))}</h3>
          <span style="font-size:12px;font-weight:800;color:var(--ws-accent-cyan);">${dayApts.length} registradas</span>
        </div>
        <div>${slotsHtml.join('')}</div>
      </div>

      <div style="display:flex;flex-direction:column;gap:16px;">
        <div class="ws-next-up">${nextUpHtml}</div>

        <div class="ws-panel">
          <div class="ws-panel-header">
            <h3 class="ws-panel-title">Agendamiento Rápido</h3>
          </div>
          <form id="quickAptForm">
            <label class="ws-field-label">Cliente *</label>
            <input class="ws-input" name="client_name" placeholder="Nombre completo" required />

            <label class="ws-field-label">WhatsApp (opcional)</label>
            <input class="ws-input" name="client_phone" type="tel" placeholder="3001234567" />

            <label class="ws-field-label">Servicio *</label>
            <select class="ws-input" name="service_id" required ${activeServices.length === 0 ? 'disabled' : ''}>
              ${buildServiceOptions()}
            </select>

            <label class="ws-field-label">Fecha y hora *</label>
            <input class="ws-input" name="starts_at" type="datetime-local" value="${selectedDate}T09:00" required />

            <p id="quickAptFeedback" class="ws-feedback"></p>
            <button class="ws-btn ws-btn-gold" type="submit" style="width:100%;" ${activeServices.length === 0 ? 'disabled' : ''}>
              Registrar Cita Manual
            </button>
          </form>
        </div>
      </div>
    </div>
  `;

  // Bind carousel
  container.querySelectorAll('.ws-day-chip').forEach((btn) => {
    btn.addEventListener('click', async () => {
      workspaceState.selectedDate = btn.dataset.day;
      await refreshAppointmentsWindow(workspaceState.selectedDate);
      notifyState();
    });
  });

  // Bind quick-add on empty slot
  container.querySelectorAll('.slot-quick-add').forEach((btn) => {
    btn.addEventListener('click', () => openNewBookingModal(btn.dataset.hour));
  });

  // Bind status changes
  container.querySelectorAll('.apt-status-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const res = await apiFetch(`/api/barber/appointments/${btn.dataset.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: btn.dataset.status }),
      });
      if (res.ok) {
        await refreshAppointmentsWindow(workspaceState.selectedDate, true);
        renderAgenda();
      }
    });
  });

  // Bind edit modal
  container.querySelectorAll('.apt-edit-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const apt = workspaceState.appointments.find((a) => a.id === btn.dataset.id);
      if (apt) openEditBookingModal(apt);
    });
  });

  // Bind inline quick form
  container.querySelector('#quickAptForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fb = container.querySelector('#quickAptFeedback');
    const form = new FormData(e.target);
    const serviceId = String(form.get('service_id') || '');
    const svc = getServiceById(serviceId);
    if (!svc) {
      fb.className = 'ws-feedback error';
      fb.textContent = 'Crea primero un servicio en la pestaña Servicios.';
      return;
    }
    const res = await apiFetch('/api/barber/appointments', {
      method: 'POST',
      body: JSON.stringify({
        client_name: String(form.get('client_name') || '').trim(),
        client_phone: String(form.get('client_phone') || '').trim() || undefined,
        service_id: serviceId,
        starts_at: new Date(`${form.get('starts_at')}:00-05:00`).toISOString(),
        duration_minutes: Number(svc.duration_minutes || 30),
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      fb.className = 'ws-feedback error';
      fb.textContent = data.error || 'No se pudo registrar la cita.';
      return;
    }
    fb.className = 'ws-feedback ok';
    fb.textContent = 'Cita registrada.';
    await refreshAppointmentsWindow(workspaceState.selectedDate, true);
    renderAgenda();
  });
}
