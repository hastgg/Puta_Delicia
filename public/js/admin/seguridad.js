'use strict';
// Panel del dueño: cambio de claves y bitácora
let pagS = 1;

const ACCIONES = {
  CAMBIO_CLAVE_ADMIN: 'Cambio de contraseña del dueño',
  CAMBIO_PIN_CAJA: 'Cambio de PIN de caja',
  CODIGO_RECUPERACION_NUEVO: 'Código de recuperación generado',
  RECUPERACION_USADA: 'Contraseña restablecida con el código',
  RECUPERACION_FALLIDA: 'Intento fallido con el código de recuperación',
  RESET_ADMIN_PC: 'Reinicio desde el computador (reset-admin)',
  CREDENCIALES_INICIALES: 'Claves iniciales creadas',
};

const msg = (sel, texto, bien = false) => {
  const e = $(sel);
  e.textContent = texto || '';
  e.className = 'text-sm min-h-[1.25rem] mt-2 ' + (bien ? 'text-green-400' : 'text-fire');
};

async function cargarSeguridad(pag = pagS) {
  const r = await pedir('/api/admin/seguridad?pag=' + pag);
  if (!r) return;
  pagS = r.pag;
  $('#as-estado').textContent = [
    r.clave_actualizada
      ? 'Contraseña cambiada el ' + fFechaHora(r.clave_actualizada)
      : 'Contraseña sin cambios desde su creación',
    r.tiene_codigo ? 'Código de recuperación creado el ' + fFechaHora(r.codigo_creado) : null,
  ]
    .filter(Boolean)
    .join(' · ');
  $('#sp-pines').innerHTML = r.pines
    .map(
      p =>
        `<li>${esc(p.nombre)}: ${p.actualizado ? 'cambiado el ' + fFechaHora(p.actualizado) : '<b class="text-fire">sin PIN, su caja no puede entrar</b>'}</li>`,
    )
    .join('');
  $('#as-bit').innerHTML = r.bitacora.length
    ? r.bitacora
        .map(
          b =>
            `<li class="bg-card border border-[#2a2a2a] rounded-xl px-3 py-2 flex flex-wrap justify-between gap-x-4"><span>${esc(ACCIONES[b.accion] || b.accion)}${b.detalle ? ` <span class="text-[#6b6b6b]">(${esc(b.detalle)})</span>` : ''}</span><span class="text-xs text-[#A3A3A3]">${esc(fFechaHora(b.fecha))} · IP ${esc(b.ip)}</span></li>`,
        )
        .join('')
    : '<li class="text-[#A3A3A3]">Todavía no hay eventos.</li>';
  pintarPager($('#as-pag'), r, cargarSeguridad);
  $('#as-sub').textContent =
    'Cada cambio y cada uso del código, con fecha e IP' +
    (r.paginas > 1 ? ` · ${rangoPag(r)} de ${r.total}` : '');
}

function verSeguridad(on) {
  $('#a-seg').classList.toggle('hidden', !on);
  $('#a-home').classList.toggle('hidden', on);
  $('#a-cli').classList.add('hidden');
  if (on) {
    pagS = 1;
    ['#sc-actual', '#sc-nueva', '#sc-nueva2', '#sp-actual', '#sp-nuevo', '#sp-nuevo2'].forEach(i => {
      $(i).value = '';
    });
    ['#sc-msg', '#sp-msg'].forEach(i => msg(i, ''));
    cargarSeguridad();
  }
}
$('#a-seg-btn').onclick = () => verSeguridad(true);
$('#as-back').onclick = () => verSeguridad(false);

// Un error aquí no cierra la sesión: puede ser la contraseña actual mal escrita
async function enviarSeg(ruta, body, sel) {
  const r = await api(ruta, { method: 'POST', body });
  if (!r.ok) {
    msg(sel, r.error || 'No se pudo completar');
    return null;
  }
  return r;
}

// Cambiar contraseña
$('#sc-form').onsubmit = async e => {
  e.preventDefault();
  const actual = $('#sc-actual').value;
  const nueva = $('#sc-nueva').value;
  if (!actual) return msg('#sc-msg', 'Escribe tu contraseña actual.');
  if (nueva !== $('#sc-nueva2').value) return msg('#sc-msg', 'Las dos contraseñas nuevas no coinciden.');
  if (!(await enviarSeg('/api/admin/cambiar-clave', { actual, nueva }, '#sc-msg'))) return;
  pinA = nueva;
  sessionStorage.setItem('pd_admin', nueva);
  ['#sc-actual', '#sc-nueva', '#sc-nueva2'].forEach(i => {
    $(i).value = '';
  });
  msg('#sc-msg', '✔ Contraseña cambiada.', true);
  cargarSeguridad();
};

// Cambiar PIN de caja
$('#sp-form').onsubmit = async e => {
  e.preventDefault();
  const actual = $('#sp-actual').value;
  const nuevo = $('#sp-nuevo').value.trim();
  const sel = $('#sp-sede');
  if (!sel.value) return msg('#sp-msg', 'Elige la sede.');
  if (!actual) return msg('#sp-msg', 'Escribe tu contraseña de dueño.');
  if (nuevo !== $('#sp-nuevo2').value.trim()) return msg('#sp-msg', 'Los dos PIN nuevos no coinciden.');
  if (!(await enviarSeg('/api/admin/cambiar-pin-caja', { actual, nuevo, sede: sel.value }, '#sp-msg'))) return;
  ['#sp-actual', '#sp-nuevo', '#sp-nuevo2'].forEach(i => {
    $(i).value = '';
  });
  msg('#sp-msg', `✔ PIN de ${sel.selectedOptions[0].text} cambiado. Avísale al personal: el anterior ya no sirve.`, true);
  cargarSeguridad();
};
