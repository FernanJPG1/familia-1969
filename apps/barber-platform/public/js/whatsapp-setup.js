export async function initWhatsappSetup(_token, profile, publicConfig) {
  const card = document.getElementById('whatsappCard');
  const slug = profile.barber.slug;
  const e164 = (publicConfig.sharedWhatsappE164 || '').replace(/\D/g, '');
  const deepLink = e164
    ? `https://wa.me/${e164}?text=${encodeURIComponent(`RESERVAR-${slug}`)}`
    : `RESERVAR-${slug}`;

  const channel = profile.channel ?? {
    mode: 'SHARED_PLATFORM',
    connection_status: 'SHARED_PLATFORM',
    monthly_utility_count: 0,
  };

  card.innerHTML = `
    <h3 style="margin-bottom:10px;">Canal de WhatsApp</h3>
    <p style="font-size:0.9rem;color:var(--text-secondary);margin-bottom:10px;">
      Estado: <strong>${channel.connection_status}</strong> · Recordatorios este mes: <strong>${channel.monthly_utility_count} / 1,500</strong>
    </p>
    <p style="font-size:0.88rem;margin-bottom:8px;">Enlace directo compartido para tus clientes:</p>
    <code style="display:block;padding:10px;background:var(--bg-elevated);border-radius:8px;word-break:break-all;font-size:0.82rem;">${deepLink}</code>
    ${
      publicConfig.metaCoexistenceEnabled
        ? '<button id="embeddedSignupBtn" class="btn btn-gold" style="margin-top:12px;" type="button">Conectar número propio (Meta Coexistence)</button>'
        : '<p style="margin-top:12px;font-size:0.82rem;color:var(--text-secondary);">Conexión de número propio (Coexistence) habilitada tras aprobación Meta Tech Provider.</p>'
    }
  `;
}
