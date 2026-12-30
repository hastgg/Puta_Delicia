'use strict';
// Cierra las sesiones tras 10 minutos sin actividad, con 2 minutos de aviso; se comparte entre pestañas
const Inactividad = (() => {
  const LIMITE_MS = 10 * 60 * 1000;
  const AVISO_MS = 2 * 60 * 1000;
  const CLAVE = 'pd_activo';
  let ultimo = Date.now();
  let escrito = 0;
  let avisando = false;

  const haySesion = () => !!(Me.get() || pin || Admin.activa());
  const leer = () => {
    try {
      return Math.max(ultimo, +localStorage.getItem(CLAVE) || 0);
    } catch {
      return ultimo;
    }
  };
  function marcar(forzar) {
    const ahora = Date.now();
    ultimo = ahora;
    if (forzar || ahora - escrito > 2000) {
      escrito = ahora;
      try {
        localStorage.setItem(CLAVE, String(ahora));
      } catch {}
    }
  }
  function aviso(on) {
    const m = $('#idle-modal');
    avisando = on;
    m.classList.toggle('hidden', !on);
    m.classList.toggle('flex', on);
    if (on) $('#idle-extender').focus();
  }
  function cerrarTodo(conAviso) {
    const habia = haySesion();

    Me.clear();
    qrFor = null;
    Rate.close();
    Rate.id = null;
    $('#qr').innerHTML = '';

    cerrarCaja();
    Admin.salir();
    aviso(false);
    if ($('#view-tarjeta').classList.contains('active')) tab('registro');
    else renderCard();
    if (habia && conAviso) toast('Sesión cerrada por inactividad');
  }
  function fmt(ms) {
    const t = Math.max(0, Math.ceil(ms / 1000));
    return Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0');
  }
  function revisar() {
    if (!haySesion()) {
      if (avisando) aviso(false);
      return;
    }
    const inactivo = Date.now() - leer();
    if (inactivo >= LIMITE_MS + AVISO_MS) return cerrarTodo(true);
    if (inactivo >= LIMITE_MS) {
      if (!avisando) aviso(true);
      $('#idle-tiempo').textContent = fmt(LIMITE_MS + AVISO_MS - inactivo);
    } else if (avisando) aviso(false);
  }
  function extender() {
    marcar(true);
    aviso(false);
    toast('Sesión extendida');
  }

  // Con el aviso abierto solo cuenta el botón
  ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart', 'scroll'].forEach(ev =>
    document.addEventListener(
      ev,
      () => {
        if (!avisando) marcar();
      },
      { capture: true, passive: true },
    ),
  );
  $('#idle-extender').onclick = extender;
  $('#idle-salir').onclick = () => cerrarTodo(false);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) revisar();
  });
  window.addEventListener('storage', e => {
    if (e.key === CLAVE) revisar();
  });
  // Al abrir la página revisa si la sesión ya venció
  revisar();
  setInterval(revisar, 1000);
  return { extender };
})();
