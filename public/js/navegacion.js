'use strict';
// Cambio de pestañas y acceso oculto a caja

// Lleva la línea roja a la pestaña activa
function moverLinea() {
  const tabs = [...document.querySelectorAll('.tab')].filter(t => !t.hidden);
  const nav = $('.tabs');
  nav.style.setProperty('--n', tabs.length);
  nav.style.setProperty('--i', Math.max(0, tabs.findIndex(t => t.hasAttribute('aria-current'))));
}

// Muestra una pestaña
function tab(name) {
  document.querySelectorAll('.view').forEach(v => v.classList.toggle('active', v.id === 'view-' + name));
  document.querySelectorAll('.tab').forEach(t => {
    const on =
      t.dataset.tab === name ||
      (['recuperar', 'terminos'].includes(name) && t.dataset.tab === 'registro') ||
      (name === 'admin' && t.dataset.tab === 'caja');
    t.className =
      'tab flex-1 py-4 border-b-2 border-transparent transition-colors font-display text-xl tracking-wider font-normal ' +
      (on ? 'text-white' : 'text-[#A3A3A3] hover:text-white');
    on ? t.setAttribute('aria-current', 'page') : t.removeAttribute('aria-current');
  });
  moverLinea();
  clearInterval(poll);
  // El panel del dueño usa más ancho
  document.body.classList.toggle('wide', name === 'admin');
  document.dispatchEvent(new Event('pd:tab'));
  // La tarjeta se refresca sola para reflejar las visitas
  if (name === 'tarjeta') {
    renderCard();
    poll = setInterval(renderCard, 8000);
  }
  if (name === 'caja') showStaff(!!pin);
  if (name === 'admin') Admin.enter();
}

// El torito del pie muestra u oculta la pestaña Caja
function mostrarCaja(on) {
  $('#tab-caja').hidden = !on;
  moverLinea();
  $('#toro-secreto').classList.toggle('text-fire', on);
  $('#toro-secreto').classList.toggle('text-[#2b2b2b]', !on);
  try {
    on ? sessionStorage.setItem('pd_caja', '1') : sessionStorage.removeItem('pd_caja');
  } catch {}
}
$('#toro-secreto').onclick = () => {
  const estabaVisible = !$('#tab-caja').hidden;
  mostrarCaja(!estabaVisible);
  if (
    estabaVisible &&
    ($('#view-caja').classList.contains('active') || $('#view-admin').classList.contains('active'))
  )
    tab('registro');
};
try {
  localStorage.removeItem('pd_caja');
} catch {}
try {
  mostrarCaja(sessionStorage.getItem('pd_caja') === '1');
} catch {}
