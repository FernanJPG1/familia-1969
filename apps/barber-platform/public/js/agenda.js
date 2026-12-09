export async function initAgenda(token, selectedDateIso) {
  const card = document.getElementById('agendaCard');
  const todayStr = selectedDateIso || new Date().toLocaleDateString('en-CA', { timeZone: 'America/Bogota' });
  const dayStart = new Date(`${todayStr}T00:00:00-05:00`).toISOString();
  const dayEnd = new Date(`${todayStr}T23:59:59-05:00`).toISOString();

  const res = await fetch(
    `/api/barber/appointments?from=${encodeURIComponent(dayStart)}&to=${encodeURIComponent(dayEnd)}`,
    { headers: { Authorization: `Bearer ${token}` } }
  );
  const { appointments = [] } = await res.json();

  const hours = [];
  for (let h = 8; h <= 20; h++) {
    hours.push(`${String(h).padStart(2, '0')}:00`);
  }

  const slotsHtml = hours
    .map((hhmm) => {
      const hourNum = Number(hhmm.slice(0, 2));
      const matching = appointments.filter((a) => {
        const localHour = Number(
          new Date(a.starts_at).toLocaleTimeString('en-GB', {
            timeZone: 'America/Bogota',
            hour: '2-digit',
            hour12: false,
          })
        );
        return localHour === hourNum;
      });

      const items = matching
        .map(
          (a) => `
          <div style="background:var(--bg-elevated);border-left:4px solid ${a.status === 'CANCELLED' ? '#991B1B' : a.status === 'COMPLETED' ? '#10B981' : '#F59E0B'};padding:8px 10px;border-radius:6px;margin-top:4px;display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
            <div>
              <strong>${a.client_name}</strong> · ${new Date(a.starts_at).toLocaleTimeString('es-CO', { timeZone: 'America/Bogota', hour: '2-digit', minute: '2-digit', hour12: true })}
              <span style="font-size:0.78rem;color:var(--text-secondary);">(${a.status} · ${a.booking_origin})</span>
            </div>
            <div style="display:flex;gap:6px;">
              ${a.status === 'CONFIRMED' ? `<button class="btn btn-ghost apt-action" data-id="${a.id}" data-status="COMPLETED" style="padding:4px 8px;font-size:0.78rem;">Completar</button><button class="btn btn-ghost apt-action" data-id="${a.id}" data-status="CANCELLED" style="padding:4px 8px;font-size:0.78rem;">Cancelar</button>` : ''}
            </div>
          </div>`
        )
        .join('');

      return `
        <div style="display:grid;grid-template-columns:68px 1fr;gap:10px;padding:8px 0;border-bottom:1px solid var(--border-subtle);align-items:start;">
          <span style="font-size:0.85rem;font-weight:700;color:var(--text-secondary);padding-top:4px;">${hhmm}</span>
          <div>${items || '<span style="font-size:0.82rem;color:var(--text-secondary);opacity:0.55;">Disponible</span>'}</div>
        </div>`;
    })
    .join('');

  card.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:12px;">
      <h3>Calendario del Barbero</h3>
      <input id="agendaDatePicker" class="input" type="date" value="${todayStr}" style="width:auto;margin:0;padding:6px 10px;" />
    </div>
    <form id="manualAptForm" style="display:grid;grid-template-columns:1fr 1fr auto;gap:8px;margin-bottom:14px;">
      <input class="input" name="client_name" placeholder="Cliente" required style="margin:0;" />
      <input class="input" name="starts_at" type="datetime-local" required style="margin:0;" />
      <button class="btn btn-gold" type="submit" style="width:auto;">+ Cita</button>
    </form>
    <div style="max-height:420px;overflow-y:auto;">${slotsHtml}</div>
  `;

  document.getElementById('agendaDatePicker')?.addEventListener('change', (e) => {
    initAgenda(token, e.target.value);
  });

  document.querySelectorAll('.apt-action').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await fetch(`/api/barber/appointments/${btn.dataset.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ status: btn.dataset.status }),
      });
      await initAgenda(token, todayStr);
    });
  });

  document.getElementById('manualAptForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = new FormData(e.target);
    await fetch('/api/barber/appointments', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        client_name: form.get('client_name'),
        starts_at: new Date(String(form.get('starts_at'))).toISOString(),
        duration_minutes: 30,
      }),
    });
    await initAgenda(token, todayStr);
  });
}
