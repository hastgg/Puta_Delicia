'use strict';
// Caja: buscar clientes, sumar visitas y canjear premios

function showStaff(open) {
  $('#s-lock').classList.toggle('hidden', open);
  $('#s-main').classList.toggle('hidden', !open);
  $('#s-sede').textContent = sedeCaja || 'Dueño: solo consulta';
  if (open && staffId) cargarStaff(staffId);
}

// Entrar con el PIN
$('#s-unlock').onclick = async () => {
  const p = $('#s-pin').value.trim();
  if (!p) return;
  const r = await api('/api/verificar-pin', { method: 'POST', pin: p });
  if (!r.ok) return toast(r.error || 'PIN incorrecto');
  pin = p;
  sedeCaja = r.sede || '';
  sessionStorage.setItem('pd_pin', p);
  sessionStorage.setItem('pd_sede', sedeCaja);
  $('#s-pin').value = '';
  showStaff(true);
};

function cerrarCaja() {
  pin = '';
  staffId = null;
  sedeCaja = '';
  sessionStorage.removeItem('pd_pin');
  sessionStorage.removeItem('pd_sede');
  $('#s-code').value = '';
  pintarStaff(null);
  showStaff(false);
}
$('#s-close').onclick = cerrarCaja;
$('#s-pin').onkeydown = e => {
  if (e.key === 'Enter') $('#s-unlock').click();
};
$('#s-code').onkeydown = e => {
  if (e.key === 'Enter') $('#s-search').click();
};

// Cliente seleccionado
function pintarStaff(c) {
  $('#s-results').innerHTML = '';
  $('#s-panel').classList.toggle('hidden', !c);
  $('#s-empty').classList.toggle('hidden', !!c);
  if (!c) return;
  staffId = c.id;
  $('#s-name').textContent = c.nombre;
  $('#s-contact').textContent = `${c.id} · ${c.whatsapp} · ${c.correo}`;
  const vip = c.vip;
  $('#s-panel').classList.toggle('vip-gold', !!vip);
  $('#s-visits').textContent = vip ? vip.visitas : c.puntos;
  $('#s-count').classList.toggle('hidden', !!vip);
  $('#s-vip').classList.toggle('hidden', !vip);
  if (vip) $('#s-vip-desc').textContent = `Aplicar ${vip.descuento}% de descuento en la cuenta`;
  $('#s-stamps').classList.toggle('stamps', !vip);
  $('#s-stamps').classList.toggle('stamps-sm', !vip);
  pintarSellos($('#s-stamps'), c, true);
  // Con un premio sin entregar, primero se canjea; sin sede no se suma ni se canjea
  $('#s-add').disabled = !sedeCaja || (c.puntos >= GOAL && !vip) || !!c.premio_listo;
  $('#s-redeem').disabled = !sedeCaja || !c.premio_listo;
  $('#s-redeem').textContent = vip
    ? 'VIP GOLD · SIN CANJES'
    : c.premio_listo
      ? `CANJEAR ${(c.premio ? c.premio.corto : 'PREMIO').toUpperCase()}`
      : 'CANJEAR PREMIO';
}

async function cargarStaff(id) {
  const r = await api('/api/cliente/' + encodeURIComponent(id), { pin });
  r.ok ? pintarStaff(r.cliente) : toast(r.error);
}

// Buscar
$('#s-search').onclick = async () => {
  const q = $('#s-code').value.trim();
  if (!q) return;
  const r = await api('/api/buscar?q=' + encodeURIComponent(q), { pin });
  if (r.status === 401) {
    $('#s-close').click();
    return toast('El PIN ya no es válido. Ingrésalo de nuevo.');
  }
  if (!r.ok) return toast(r.error);
  if (!r.resultados.length) return toast('No se encontró ningún cliente');
  if (r.resultados.length === 1) return pintarStaff(r.resultados[0]);
  const lista = $('#s-results');
  lista.innerHTML = '';
  r.resultados.forEach(c => {
    const b = document.createElement('button');
    b.className = 'btn !text-left !font-semibold bg-ink border border-[#333] hover:border-fire !py-3 px-4';
    b.textContent = `${c.nombre} · ${c.id}`;
    b.onclick = () => pintarStaff(c);
    lista.append(b);
  });
};

// Suma o canjea y actualiza la pantalla
async function accion(ruta, mensaje) {
  if (!staffId) return;
  $('#s-add').disabled = $('#s-redeem').disabled = true;
  const r = await api(ruta, { method: 'POST', body: { id: staffId }, pin });
  if (!r.ok) {
    toast(r.error || 'No se pudo completar la acción');
    return cargarStaff(staffId);
  }
  pintarStaff(r.cliente);
  toast(mensaje(r));
}
$('#s-add').onclick = () =>
  accion('/api/sumar-punto', r =>
    r.cliente.vip
      ? `VIP Gold: aplica ${r.cliente.vip.descuento}% de descuento · ${r.cliente.vip.etapa}`
      : r.premio_listo
        ? `¡Premio desbloqueado: ${r.cliente.premio ? r.cliente.premio.nombre : 'cortesía'}!`
        : `Visita sumada en ${r.sede}`,
  );
$('#s-redeem').onclick = () =>
  accion('/api/canjear-premio', r =>
    r.vip_nuevo
      ? `Premio canjeado. ¡Ahora es VIP Gold! (${r.cliente.vip.descuento}% de por vida)`
      : 'Premio canjeado',
  );

// Eliminar cliente (dueño)
$('#s-delete').onclick = async () => {
  if (!staffId) return;
  if (!confirm('¿Eliminar a este cliente y todo su historial? No se puede deshacer.')) return;
  const p = prompt('Contraseña del dueño');
  if (!p) return;
  const r = await api('/api/eliminar-cliente', { method: 'POST', body: { id: staffId }, pin: p });
  if (!r.ok)
    return toast(r.status === 401 ? 'Contraseña del dueño incorrecta' : r.error || 'No se pudo eliminar');
  staffId = null;
  pintarStaff(null);
  toast('Cliente eliminado');
};

$('#s-admin').onclick = () => tab('admin');
