'use strict';
// Panel del dueño: carga, paneles desplegables y arranque
let modo = 'resumen';
// Sede elegida (vacía = General)
let sede = '';

/* ===== Carga ===== */
const marcarCarga = (sel, on) => {
  const e = $(sel);
  e.classList.toggle('cargando', on);
  e.setAttribute('aria-busy', String(on));
};
const horaAct = () =>
  new Date().toLocaleTimeString('es-CO', { timeZone: TZ, hour: 'numeric', minute: '2-digit' });
function actualizado() {
  $('#a-act').textContent = 'Actualizado a las ' + horaAct();
  $('#a-error').classList.add('hidden');
}
function falloCarga() {
  if (pinA) $('#a-error').classList.remove('hidden');
}

let refrescando = false;
async function refrescar() {
  if (refrescando) return;
  refrescando = true;
  const b = $('#a-refrescar');
  b.disabled = true;
  b.classList.add('girando');
  try {
    await (modo === 'comparar' ? cargarComparar() : Promise.all([cargarResumen(), cargarLista()]));
  } finally {
    refrescando = false;
    b.disabled = false;
    b.classList.remove('girando');
  }
}
$('#a-refrescar').onclick = refrescar;
$('#a-reintentar').onclick = refrescar;

/* ===== Paneles desplegables ===== */
const ambito = b => (b.dataset.acc === '#a-resumen' && modo === 'comparar' ? '#a-comparar' : b.dataset.acc);
const paneles = b => [...document.querySelectorAll(ambito(b) + ' details.acc')];
function rotuloTodo() {
  document.querySelectorAll('.acc-all').forEach(b => {
    const p = paneles(b);
    b.textContent = p.length && p.every(d => d.open) ? 'Contraer todo' : 'Expandir todo';
  });
}
document.querySelectorAll('.acc-all').forEach(
  b =>
    (b.onclick = () => {
      const p = paneles(b);
      const abrir = !p.every(d => d.open);
      p.forEach(d => {
        d.open = abrir;
      });
      rotuloTodo();
    }),
);
// Una gráfica en un panel cerrado mide 0: se ajusta al abrirlo
document.addEventListener(
  'toggle',
  e => {
    if (!e.target.matches?.('details.acc')) return;
    if (e.target.open) e.target.querySelectorAll('canvas').forEach(cv => charts[cv.id]?.resize());
    rotuloTodo();
  },
  true,
);

/* ===== Vistas ===== */
function setModo(m) {
  modo = m;
  rotuloTodo();
  $('#a-resumen').classList.toggle('hidden', m !== 'resumen');
  $('#a-comparar').classList.toggle('hidden', m !== 'comparar');
  $('#a-rangos').classList.toggle('hidden', m !== 'resumen');
  if (m === 'resumen') {
    cargarResumen();
    cargarLista();
  } else if (!comparado) fijarAtajo(atajo);
  else cargarComparar();
}
// Marca la sede; las sedes de «Personalizado» solo se ofrecen en General
function fijarSede(s) {
  sede = s;
  $('#a-sedes')
    .querySelectorAll('button')
    .forEach(b => b.setAttribute('aria-pressed', String(b.dataset.sede === s)));
  pagL = 1;
  quitarSedes();
}
seg('#a-sedes', 'sede', s => {
  fijarSede(s);
  setModo(modo);
});
seg('#a-modos', 'modo', setModo);
seg('#a-rangos', 'rango', r => {
  rango = r;
  cargarResumen();
});

function entrar() {
  cargarLib('vendor/chart.umd.min.js').catch(() => {});
  if (!pinA) {
    vista(false);
    $('#a-pin').focus();
    return;
  }
  vista(true);
  $('#a-act').textContent = '';
  $('#a-error').classList.add('hidden');
  $('#a-cli').classList.add('hidden');
  $('#a-seg').classList.add('hidden');
  $('#a-home').classList.remove('hidden');
  setModo(modo);
}

const Admin = { enter: entrar, salir, activa: () => !!pinA };
