'use strict';
// Fechas y periodos en hora de Bogotá (UTC-5 todo el año)

const OFFSET_LOCAL = 5 * 3600000;
const local = d => new Date(new Date(d).getTime() - OFFSET_LOCAL);

// Día "2026-11-17"
const ymdDe = d => local(d).toISOString().slice(0, 10);

// Día de la semana: 0 = lunes … 6 = domingo
const diaSemanaDe = f => (new Date(ymdDe(f) + 'T00:00:00Z').getUTCDay() + 6) % 7;

// Hora de 0 a 23
const horaDe = d => local(d).getUTCHours();

// Medianoche con que empieza el día
const inicioDia = ymd => new Date(ymd + 'T00:00:00-05:00');

const sumarDias = (ymd, n) => {
  const d = new Date(ymd + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

const ymdValido = s => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(s || ''))) return false;
  const d = new Date(s + 'T00:00:00Z');
  return !isNaN(d) && d.toISOString().slice(0, 10) === s;
};

// Días que abarca un rango, contando ambos extremos
const diasEntre = (ini, fin) =>
  Math.round((new Date(fin + 'T00:00:00Z') - new Date(ini + 'T00:00:00Z')) / 86400000) + 1;

// Días transcurridos desde una fecha: 0 = hoy, 1 = ayer…
function diasDesde(fecha, ahora = Date.now()) {
  return Math.round(
    (new Date(ymdDe(ahora) + 'T00:00:00Z') - new Date(ymdDe(fecha) + 'T00:00:00Z')) / 86400000,
  );
}

// Una última visita anterior a este instante lleva N días o más
const limiteInactividad = (hoy, dias) => inicioDia(sumarDias(hoy, -(dias - 1)));

// Día, semana (lunes a domingo), mes o año que contiene la fecha
function periodo(g, ymd) {
  const d = new Date(ymd + 'T00:00:00Z');
  if (g === 'dia') return { ini: ymd, fin: ymd };
  if (g === 'semana') {
    const ini = sumarDias(ymd, -((d.getUTCDay() + 6) % 7));
    return { ini, fin: sumarDias(ini, 6) };
  }
  if (g === 'mes')
    return {
      ini: ymd.slice(0, 8) + '01',
      fin: new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).toISOString().slice(0, 10),
    };
  return { ini: ymd.slice(0, 4) + '-01-01', fin: ymd.slice(0, 4) + '-12-31' };
}

// Todos los días o meses entre dos fechas
function claves(ini, fin, bucket) {
  const out = [];
  if (bucket === 'dia') {
    for (let d = ini; d <= fin; d = sumarDias(d, 1)) out.push(d);
    return out;
  }
  let y = +ini.slice(0, 4);
  let m = +ini.slice(5, 7);
  const ultimo = fin.slice(0, 7);
  for (;;) {
    const k = `${y}-${String(m).padStart(2, '0')}`;
    out.push(k);
    if (k >= ultimo) return out;
    if (++m > 12) {
      m = 1;
      y++;
    }
  }
}

// Periodo anterior con la misma duración
function periodoAnterior(ini, fin) {
  const dias = diasEntre(ini, fin);
  const finAnt = sumarDias(ini, -1);
  return { ini: sumarDias(finAnt, -(dias - 1)), fin: finAnt };
}

// Los dos periodos de cada atajo: semana, mes o mes-anio (mismo mes del año pasado)
function rangosAtajo(atajo, hoy) {
  if (atajo === 'semana') return { a: periodo('semana', hoy), b: periodo('semana', sumarDias(hoy, -7)) };
  if (atajo === 'mes') {
    const a = periodo('mes', hoy);
    return { a, b: periodo('mes', sumarDias(a.ini, -1)) };
  }
  if (atajo === 'mes-anio')
    return { a: periodo('mes', hoy), b: periodo('mes', `${+hoy.slice(0, 4) - 1}-${hoy.slice(5, 7)}-01`) };
  return null;
}

// Ajusta varios rangos para compararlos: ninguno pasa de hoy y, con «igualar», si uno está en curso los demás se cortan a los mismos días
function emparejar(rangos, hoy, igualar = true) {
  const transcurridos = p => diasEntre(p.ini, p.fin < hoy ? p.fin : hoy);
  const enCurso = p => p.fin >= hoy;
  const vivos = rangos.filter(enCurso).map(transcurridos);
  const tope = igualar && vivos.length ? Math.min(...vivos) : Infinity;
  let recortado = false;
  const periodos = rangos.map(p => {
    const hasta = p.fin < hoy ? p.fin : hoy;
    const corte = isFinite(tope) ? sumarDias(p.ini, tope - 1) : hasta;
    const fin = corte < hasta ? corte : hasta;
    if (fin < hasta) recortado = true;
    return {
      ini: p.ini,
      fin,
      fin_pedido: p.fin,
      en_curso: enCurso(p),
      dias: diasEntre(p.ini, fin),
    };
  });
  return { periodos, dias: Math.max(...periodos.map(p => p.dias)), recortado };
}

module.exports = {
  ymdDe,
  diaSemanaDe,
  horaDe,
  inicioDia,
  sumarDias,
  ymdValido,
  diasEntre,
  diasDesde,
  limiteInactividad,
  periodo,
  claves,
  periodoAnterior,
  rangosAtajo,
  emparejar,
};
