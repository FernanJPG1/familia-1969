import {
  computeAppointmentsRevenue,
  escapeHtml,
  formatBogotaDateLabel,
  formatCop,
  getDayAppointments,
  getServiceById,
  workspaceState,
} from './state.js';

export function renderCaja() {
  const container = document.getElementById('tab-caja-view');
  if (!container) return;

  const selectedDate = workspaceState.selectedDate;
  const dayApts = getDayAppointments(selectedDate);
  const windowApts = workspaceState.appointments || [];

  const dayRevenue = computeAppointmentsRevenue(dayApts);
  const windowRevenue = computeAppointmentsRevenue(windowApts);

  const dayCompleted = dayApts.filter((a) => a.status === 'COMPLETED');
  const dayConfirmed = dayApts.filter((a) => a.status === 'CONFIRMED');
  const dayCancelled = dayApts.filter((a) => a.status === 'CANCELLED');
  const avgTicket = dayCompleted.length > 0 ? Math.round(dayRevenue / dayCompleted.length) : 0;

  const rowsHtml =
    dayCompleted.length === 0
      ? `<p style="color:var(--text-secondary);font-size:13px;">Aún no hay citas completadas en ${escapeHtml(formatBogotaDateLabel(selectedDate))}.</p>`
      : dayCompleted
          .map((a) => {
            const svc = getServiceById(a.service_id);
            const timeStr = new Date(a.starts_at).toLocaleTimeString('es-CO', {
              timeZone: 'America/Bogota',
              hour: '2-digit',
              minute: '2-digit',
              hour12: true,
            });
            return `
              <div style="display:flex;justify-content:space-between;align-items:center;padding:10px 0;border-bottom:1px solid var(--border-subtle);gap:10px;">
                <div>
                  <div style="font-weight:700;color:var(--text-primary);font-size:13.5px;">${escapeHtml(a.client_name)}</div>
                  <div style="font-size:12px;color:var(--text-secondary);">
                    ${timeStr} · ${svc ? escapeHtml(svc.name) : 'Servicio no especificado'}
                  </div>
                </div>
                <div style="font-weight:900;color:var(--ws-emerald);font-variant-numeric:tabular-nums;">
                  ${svc ? formatCop(svc.price_cop) : '$0'}
                </div>
              </div>`;
          })
          .join('');

  container.innerHTML = `
    <div class="ws-kpi-grid">
      <div class="ws-stat-card">
        <div class="ws-stat-label">Caja del Día (${escapeHtml(formatBogotaDateLabel(selectedDate))})</div>
        <div class="ws-stat-val" style="color:var(--ws-accent-cyan);">${formatCop(dayRevenue)}</div>
        <div style="font-size:11.5px;color:var(--text-secondary);margin-top:4px;">${dayCompleted.length} citas completadas</div>
      </div>

      <div class="ws-stat-card">
        <div class="ws-stat-label">Ticket Promedio Hoy</div>
        <div class="ws-stat-val">${formatCop(avgTicket)}</div>
        <div style="font-size:11.5px;color:var(--text-secondary);margin-top:4px;">Basado en servicios completados</div>
      </div>

      <div class="ws-stat-card">
        <div class="ws-stat-label">Citas Pendientes / Canceladas</div>
        <div class="ws-stat-val">${dayConfirmed.length} / ${dayCancelled.length}</div>
        <div style="font-size:11.5px;color:var(--text-secondary);margin-top:4px;">Confirmadas vs Canceladas hoy</div>
      </div>

      <div class="ws-stat-card">
        <div class="ws-stat-label">Ventana 7 Días (${escapeHtml(workspaceState.rangeStart || '')} → ${escapeHtml(workspaceState.rangeEnd || '')})</div>
        <div class="ws-stat-val" style="color:var(--ws-emerald);">${formatCop(windowRevenue)}</div>
        <div style="font-size:11.5px;color:var(--text-secondary);margin-top:4px;">Total facturado en la semana visible</div>
      </div>
    </div>

    <div class="ws-panel">
      <div class="ws-panel-header">
        <h3 class="ws-panel-title">Detalle de Ingresos · ${escapeHtml(formatBogotaDateLabel(selectedDate))}</h3>
        <span style="font-size:12px;color:var(--text-secondary);">Calculado desde citas completadas</span>
      </div>
      <div>${rowsHtml}</div>
    </div>
  `;
}
