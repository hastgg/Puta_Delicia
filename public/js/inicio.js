'use strict';
// Botones de navegación y pantalla de entrada
document
  .querySelectorAll('[data-tab],[data-go]')
  .forEach(b => (b.onclick = () => tab(b.dataset.tab || b.dataset.go)));

// La animación empieza con el logo listo y la página cargada (espera máxima de 3 s por fuentes y demás)
async function iniciarIntro() {
  const cargada = new Promise(ok => {
    if (document.readyState === 'complete') ok();
    else window.addEventListener('load', ok, { once: true });
  });
  const limite = new Promise(ok => setTimeout(ok, 3000));
  await Promise.all([
    $('#splash img').decode().catch(() => {}),
    Promise.race([Promise.all([cargada, document.fonts.ready]), limite]),
  ]);
  // Si la pestaña está oculta, espera a que se vea
  requestAnimationFrame(() => requestAnimationFrame(() => $('#splash').classList.add('con-intro')));
}
iniciarIntro();

// Un toque salta la animación de entrada
$('#splash').onclick = e => e.currentTarget.classList.add('sin-intro');

$('#btn-enter').onclick = () => {
  const s = $('#splash');
  s.classList.add('opacity-0', 'pointer-events-none');
  setTimeout(() => s.classList.add('hidden'), 700);
  tab(Me.get() ? 'tarjeta' : 'registro');
};
tab('registro');
