'use strict';
// Panel del dueño: descarga del Excel

// El completo pide el código de recuperación
async function bajarExcel(completo, codigo = '') {
  try {
    const r = await fetch(API + '/api/descargar-excel' + (completo ? '?completo=1' : ''), {
      headers: {
        'x-pin': encodeURIComponent(pinA),
        ...(completo && { 'x-codigo': encodeURIComponent(codigo) }),
      },
    });
    if (r.status === 401) {
      salir();
      toast('Ingresa de nuevo la contraseña del dueño');
      return 'sesion';
    }
    if (r.status === 403) return 'codigo';
    if (r.status === 429) {
      toast('Demasiados intentos. Intenta más tarde.');
      return 'limite';
    }
    if (!r.ok) {
      toast('No se pudo descargar');
      return 'error';
    }
    const url = URL.createObjectURL(await r.blob());
    const a = Object.assign(document.createElement('a'), {
      href: url,
      download: completo ? 'clientes_putadelicia_COMPLETO.xlsx' : 'clientes_putadelicia.xlsx',
    });
    document.body.append(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    return 'ok';
  } catch {
    toast('No hay conexión con el servidor.');
    return 'error';
  }
}

const xlModal = on => {
  const m = $('#xl-modal');
  m.classList.toggle('hidden', !on);
  m.classList.toggle('flex', on);
  $('#xl-codigo').value = '';
  $('#xl-error').textContent = '';
  if (on) $('#xl-codigo').focus();
};
$('#a-excel').onclick = () => bajarExcel(false);
$('#a-excel-full').onclick = () => {
  if (
    confirm(
      'Este Excel incluye nombre, WhatsApp, correo y fecha de nacimiento completos de tus clientes. Guárdalo en un lugar seguro y no lo envíes por chat. ¿Continuar?',
    )
  )
    xlModal(true);
};
$('#xl-cancelar').onclick = () => xlModal(false);
$('#xl-form').onsubmit = async e => {
  e.preventDefault();
  const codigo = $('#xl-codigo').value.trim();
  if (!codigo) return ($('#xl-error').textContent = 'Escribe tu código de recuperación.');
  const r = await bajarExcel(true, codigo);
  if (r === 'codigo') $('#xl-error').textContent = 'Código incorrecto.';
  else xlModal(false);
};
