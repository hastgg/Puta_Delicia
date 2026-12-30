'use strict';
// Panel del dueño: formatos y piezas comunes
const TZ = 'America/Bogota';
const FIRE = '#E62E2D';
const EMBER = '#F59E0B';
const GRIS = '#A3A3A3';
// De 1 a 5 estrellas
const ESTRELLAS = ['#7F1D1D', '#E62E2D', '#F59E0B', '#FCD34D', '#FFFFFF'];
const CAMPOS = [
  ['servicio', 'Servicio', FIRE],
  ['comida', 'Comida', EMBER],
  ['lugar', 'Lugar', GRIS],
];
const SEDES = { toberin: 'Toberín', 'san-felipe': 'San Felipe', campestre: 'Campestre Calera' };
const DIAS_CORTO = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
const DIAS_LARGO = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];

/* ===== Textos y números ===== */
const esc = t =>
  String(t ?? '').replace(
    /[&<>"']/g,
    c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const num = (n, d = 1) => (n == null ? '–' : Number(n).toFixed(d));
const plural = (n, s, p) => `${n} ${n === 1 ? s : p}`;
const cap = t => t[0].toUpperCase() + t.slice(1);
// «hoy», «ayer», «hace 5 días»
const hace = d => (d == null ? 'sin visitas' : d === 0 ? 'hoy' : d === 1 ? 'ayer' : `hace ${d} días`);

/* ===== Fechas ===== */
const hoyBogota = () => new Date().toLocaleDateString('sv-SE', { timeZone: TZ });
const hora12 = h => `${h % 12 || 12}${h < 12 ? 'am' : 'pm'}`;
const fFecha = iso =>
  new Date(iso).toLocaleDateString('es-CO', {
    timeZone: TZ,
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
const fFechaHora = iso =>
  new Date(iso).toLocaleString('es-CO', {
    timeZone: TZ,
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
const fCorta = iso =>
  corto(new Date(iso).toLocaleDateString('es-CO', { timeZone: TZ, day: 'numeric', month: 'short' }));
// Formatea AAAA-MM-DD
const ymd = (s, o) => new Date(s + 'T00:00:00Z').toLocaleDateString('es-CO', { timeZone: 'UTC', ...o });
// "16 de nov" → "16 nov"
const corto = t => t.replace(/ de /g, ' ').replace('.', '');
const etqBarra = (k, bucket) =>
  corto(
    bucket === 'mes'
      ? ymd(k + '-01', { month: 'short', year: '2-digit' })
      : ymd(k, { day: 'numeric', month: 'short' }),
  );
const diasEnt = (ini, fin) =>
  Math.round((new Date(fin + 'T00:00:00Z') - new Date(ini + 'T00:00:00Z')) / 86400000) + 1;
const esFinDeMes = f => {
  const d = new Date(f + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + 1);
  return d.getUTCDate() === 1;
};

// Rango en palabras: un día, un mes completo o «16 nov – 22 nov 2026»
const etqRango = (ini, fin) =>
  ini === fin
    ? ymd(ini, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
    : ini.endsWith('-01') && ini.slice(0, 7) === fin.slice(0, 7) && esFinDeMes(fin)
      ? ymd(ini, { month: 'long', year: 'numeric' })
      : corto(
          `${ymd(ini, { day: 'numeric', month: 'short' })} – ${ymd(fin, { day: 'numeric', month: 'short', year: 'numeric' })}`,
        );

// Rango corto para las leyendas, con año
function etqCorto(ini, fin) {
  const f = (s, o) => corto(ymd(s, o));
  const conAnio = { day: 'numeric', month: 'short', year: '2-digit' };
  if (ini === fin) return f(ini, conAnio);
  if (ini.slice(0, 4) !== fin.slice(0, 4)) return `${f(ini, conAnio)}–${f(fin, conAnio)}`;
  return `${f(ini, ini.slice(0, 7) === fin.slice(0, 7) ? { day: 'numeric' } : { day: 'numeric', month: 'short' })}–${f(fin, conAnio)}`;
}

/* ===== Horas ===== */
// Hora con más visitas, o null
const pico = horas => {
  const m = Math.max(...horas);
  return m ? { h: horas.indexOf(m), n: m } : null;
};

// Horas que vale la pena dibujar (sin los extremos vacíos)
function rangoHoras(...arrs) {
  let ini = 24;
  let fin = -1;
  for (const a of arrs)
    a.forEach((v, h) => {
      if (v > 0) {
        ini = Math.min(ini, h);
        fin = Math.max(fin, h);
      }
    });
  if (fin < 0) return null;
  ini = Math.max(0, ini - 1);
  fin = Math.min(23, fin + 1);
  while (fin - ini < 5) {
    if (ini > 0) ini--;
    if (fin - ini < 5 && fin < 23) fin++;
  }
  return [ini, fin];
}

/* ===== Piezas de pantalla ===== */
// Paginador; se oculta si solo hay una página
function pintarPager(el, r, ir) {
  const hay = r.paginas > 1;
  el.classList.toggle('hidden', !hay);
  el.innerHTML = hay
    ? `<button type="button" data-p="${r.pag - 1}"${r.pag <= 1 ? ' disabled' : ''}>← Anterior</button><span>Página ${r.pag} de ${r.paginas}</span><button type="button" data-p="${r.pag + 1}"${r.pag >= r.paginas ? ' disabled' : ''}>Siguiente →</button>`
    : '';
  el.onclick = e => {
    const b = e.target.closest('button[data-p]');
    if (b && !b.disabled) ir(+b.dataset.p);
  };
}
const rangoPag = r => `${(r.pag - 1) * 10 + 1}–${Math.min(r.pag * 10, r.total)}`;

// Grupo de botones donde solo uno queda activo
function seg(sel, attr, fn) {
  $(sel).addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    $(sel)
      .querySelectorAll('button')
      .forEach(x => x.setAttribute('aria-pressed', String(x === b)));
    fn(b.dataset[attr]);
  });
}

// Barra por plato con las veces que se marcó
function barrasPlatos(cuenta = {}) {
  const veces = k => cuenta[k] || 0;
  const max = Math.max(1, ...PLATOS.map(([k]) => veces(k)));
  return PLATOS.map(
    ([k, n]) =>
      `<div class="plato-fila"><span>${n}</span><i style="--w:${(veces(k) / max) * 100}%"></i><b>${veces(k)}</b></div>`,
  ).join('');
}
const totalPlatos = (cuenta = {}) => PLATOS.reduce((t, [k]) => t + (cuenta[k] || 0), 0);
const nombresPlatos = claves => claves.map(x => (PLATOS.find(p => p[0] === x) || [0, x])[1]).join(', ');
