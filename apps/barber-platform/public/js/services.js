export async function initServices(token) {
  const card = document.getElementById('servicesCard');
  const res = await fetch('/api/barber/services', {
    headers: { Authorization: `Bearer ${token}` },
  });
  const { services = [] } = await res.json();

  card.innerHTML = `
    <h3 style="margin-bottom:10px;">Catálogo de Servicios</h3>
    <form id="svcForm" style="display:grid;gap:8px;margin-bottom:14px;">
      <input class="input" name="name" placeholder="Ej. Corte clásico + Barba" required style="margin:0;" />
      <input class="input" name="price_cop" type="number" placeholder="Precio COP (ej. 30000)" required style="margin:0;" />
      <input class="input" name="duration_minutes" type="number" value="40" required style="margin:0;" />
      <button class="btn btn-ghost" type="submit">Guardar servicio</button>
    </form>
    <div>${
      services.length === 0
        ? '<p style="color:var(--text-secondary);">Aún no tienes servicios.</p>'
        : services
            .map(
              (s) =>
                `<div style="padding:8px 0;border-bottom:1px solid var(--border-subtle);font-size:0.9rem;">
                  <strong>${s.name}</strong> · $${Number(s.price_cop).toLocaleString('es-CO')} COP · ${s.duration_minutes} min
                </div>`
            )
            .join('')
    }</div>
  `;

  document.getElementById('svcForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = new FormData(e.target);
    await fetch('/api/barber/services', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        name: form.get('name'),
        price_cop: Number(form.get('price_cop')),
        duration_minutes: Number(form.get('duration_minutes')),
      }),
    });
    await initServices(token);
  });
}
