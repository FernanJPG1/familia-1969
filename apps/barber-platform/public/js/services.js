import {
  apiFetch,
  escapeHtml,
  formatCop,
  openModal,
  refreshServices,
  workspaceState,
} from './state.js';

export function openServiceModal(existingService = null) {
  const isEdit = Boolean(existingService);

  openModal(
    `
    <div class="ws-panel-header" style="margin-bottom:14px;">
      <h3 class="ws-panel-title">${isEdit ? 'Editar Servicio' : 'Nuevo Tipo de Corte'}</h3>
      <button type="button" class="ws-icon-btn" id="modalCloseBtn" aria-label="Cerrar">✕</button>
    </div>
    <form id="modalServiceForm">
      <label class="ws-field-label">Nombre del servicio *</label>
      <input class="ws-input" name="name" value="${escapeHtml(existingService?.name || '')}" placeholder="Ej. Corte clásico + Barba" required />

      <label class="ws-field-label">Precio (COP) *</label>
      <input class="ws-input" name="price_cop" type="number" min="1000" step="500" value="${existingService?.price_cop ?? ''}" placeholder="30000" required />

      <label class="ws-field-label">Duración (minutos) *</label>
      <input class="ws-input" name="duration_minutes" type="number" min="10" max="240" step="5" value="${existingService?.duration_minutes ?? 40}" required />

      <p id="modalServiceFeedback" class="ws-feedback"></p>
      <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:8px;">
        <button type="button" class="ws-btn" id="modalCancelBtn">Cancelar</button>
        <button type="submit" class="ws-btn ws-btn-primary">${isEdit ? 'Guardar Cambios' : 'Crear Servicio'}</button>
      </div>
    </form>
    `,
    (host, close) => {
      host.querySelector('#modalCloseBtn')?.addEventListener('click', close);
      host.querySelector('#modalCancelBtn')?.addEventListener('click', close);
      host.querySelector('#modalServiceForm')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const fb = host.querySelector('#modalServiceFeedback');
        const form = new FormData(e.target);
        const payload = {
          name: String(form.get('name') || '').trim(),
          price_cop: Number(form.get('price_cop')),
          duration_minutes: Number(form.get('duration_minutes')),
        };

        const url = isEdit ? `/api/barber/services/${existingService.id}` : '/api/barber/services';
        const method = isEdit ? 'PATCH' : 'POST';
        const res = await apiFetch(url, { method, body: JSON.stringify(payload) });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          fb.className = 'ws-feedback error';
          fb.textContent = data.error || 'No se pudo guardar el servicio.';
          return;
        }
        close();
        await refreshServices();
        renderServices();
      });
    }
  );
}

export function renderServices() {
  const container = document.getElementById('tab-services-view');
  if (!container) return;

  const services = workspaceState.services || [];

  const cardsHtml =
    services.length === 0
      ? `<div class="ws-panel" style="grid-column:1/-1;text-align:center;padding:32px;">
           <p style="color:var(--text-secondary);margin-bottom:12px;">Aún no tienes servicios registrados en tu catálogo.</p>
           <button type="button" class="ws-btn ws-btn-primary" id="emptyNewServiceBtn">+ Crear mi primer corte</button>
         </div>`
      : services
          .map((s) => {
            const isActive = s.is_active !== false;
            return `
              <div class="ws-service-card ${isActive ? '' : 'paused'}">
                <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;">
                  <div>
                    <div style="font-weight:800;font-size:15px;color:var(--text-primary);">${escapeHtml(s.name)}</div>
                    <div style="font-size:12px;color:var(--text-secondary);margin-top:3px;">Duración: ${Number(s.duration_minutes)} min</div>
                  </div>
                  <span class="ws-status-pill ${isActive ? 'completed' : 'cancelled'}">${isActive ? 'Activo' : 'Pausado'}</span>
                </div>
                <div style="font-size:22px;font-weight:900;color:var(--ws-accent-cyan);font-variant-numeric:tabular-nums;">
                  ${formatCop(s.price_cop)} <span style="font-size:11px;font-weight:700;color:var(--text-secondary);">COP</span>
                </div>
                <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:auto;">
                  <button type="button" class="ws-btn ws-btn-sm svc-edit-btn" data-id="${s.id}">Editar</button>
                  <button type="button" class="ws-btn ws-btn-sm svc-toggle-btn" data-id="${s.id}" data-active="${isActive ? '1' : '0'}">
                    ${isActive ? 'Pausar' : 'Activar'}
                  </button>
                  <button type="button" class="ws-btn ws-btn-sm ws-btn-danger svc-delete-btn" data-id="${s.id}">Eliminar</button>
                </div>
              </div>`;
          })
          .join('');

  container.innerHTML = `
    <div class="ws-panel" style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px;">
      <div>
        <h2 style="font-size:18px;font-weight:800;color:var(--text-primary);">Catálogo de Tipos de Corte & Precios</h2>
        <p style="font-size:12.5px;color:var(--text-secondary);margin-top:2px;">
          Administra los servicios que aparecen en tu agenda manual y en tu enlace de WhatsApp.
        </p>
      </div>
      <button type="button" class="ws-btn ws-btn-primary" id="servicesTabNewBtn">+ Nuevo Corte</button>
    </div>

    <div class="ws-services-grid">${cardsHtml}</div>
  `;

  container.querySelector('#servicesTabNewBtn')?.addEventListener('click', () => openServiceModal());
  container.querySelector('#emptyNewServiceBtn')?.addEventListener('click', () => openServiceModal());

  container.querySelectorAll('.svc-edit-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const svc = workspaceState.services.find((s) => s.id === btn.dataset.id);
      if (svc) openServiceModal(svc);
    });
  });

  container.querySelectorAll('.svc-toggle-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const nextActive = btn.dataset.active !== '1';
      const res = await apiFetch(`/api/barber/services/${btn.dataset.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ is_active: nextActive }),
      });
      if (res.ok) {
        await refreshServices();
        renderServices();
      }
    });
  });

  container.querySelectorAll('.svc-delete-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (!confirm('¿Eliminar este servicio del catálogo?')) return;
      const res = await apiFetch(`/api/barber/services/${btn.dataset.id}`, {
        method: 'DELETE',
      });
      if (res.ok) {
        await refreshServices();
        renderServices();
      }
    });
  });
}
