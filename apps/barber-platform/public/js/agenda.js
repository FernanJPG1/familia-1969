export async function initAgenda(token) {
  const card = document.getElementById('agendaCard');
  const res = await fetch('/api/barber/appointments', {
    headers: { Authorization: `Bearer ${token}` },
  });
  const { appointments = [] } = await res.json();

  card.innerHTML = `
    <h3 style="margin-bottom:10px;">Agenda de Citas (CRUD manual ilimitado)</h3>
    <form id="manualAptForm" style="display:grid;gap:8px;margin-bottom:14px;">
      <input class="input" name="client_name" placeholder="Nombre del cliente" required style="margin:0;" />
      <input class="input" name="starts_at" type="datetime-local" required style="margin:0;" />
      <button class="btn btn-gold" type="submit">Agregar cita manual</button>
    </form>
    <div id="aptList">${
      appointments.length === 0
        ? '<p style="color:var(--text-secondary);">Sin citas registradas.</p>'
        : appointments
            .map(
              (a) =>
                `<div style="padding:8px 0;border-bottom:1px solid var(--border-subtle);font-size:0.9rem;">
                  <strong>${a.client_name}</strong> · ${new Date(a.starts_at).toLocaleString('es-CO')} · <em>${a.status}</em> (${a.booking_origin})
                </div>`
            )
            .join('')
    }</div>
  `;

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
    await initAgenda(token);
  });
}
