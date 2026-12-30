'use strict';
// Cálculos del panel del dueño (funciones puras, sin base de datos)
const fechas = require('./fechas');

const { ymdDe, diaSemanaDe, horaDe, ymdValido, diasEntre, diasDesde, claves } = fechas;

const CAMPOS = ['servicio', 'comida', 'lugar'];

const redondear = (n, dec = 2) => (n == null ? null : Math.round(n * 10 ** dec) / 10 ** dec);
const promedio = a => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
const esNum = v => typeof v === 'number' && Number.isFinite(v);

// Totales, serie por día o mes, horas, mapa de calor y calificaciones de un periodo
function calcular({
  ini,
  fin,
  bucket = 'dia',
  registros = [],
  visitas = [],
  canjes = 0,
  cals = [],
  ahora = Date.now(),
}) {
  const clave = bucket === 'mes' ? f => ymdDe(f).slice(0, 7) : ymdDe;
  const serie = new Map(
    claves(ini, fin, bucket).map(k => [k, { k, registros: 0, visitas: 0, ids: new Set() }]),
  );
  const horas = Array(24).fill(0);
  const unicos = new Set();
  const mapa = Array.from({ length: 7 }, () => Array(24).fill(0));

  for (const r of registros) {
    const s = serie.get(clave(r.fecha_registro));
    if (s) s.registros++;
  }
  for (const v of visitas) {
    horas[horaDe(v.fecha)]++;
    mapa[diaSemanaDe(v.fecha)][horaDe(v.fecha)]++;
    unicos.add(v.id);
    const s = serie.get(clave(v.fecha));
    if (s) {
      s.visitas++;
      s.ids.add(v.id);
    }
  }

  // Calificaciones enviadas y cuántas hay de cada estrella
  const hechas = cals.filter(k => esNum(k.general));
  const dist = { general: [0, 0, 0, 0, 0] };
  for (const c of CAMPOS) dist[c] = [0, 0, 0, 0, 0];
  for (const k of hechas)
    for (const c of ['general', ...CAMPOS])
      if (esNum(k[c])) dist[c][Math.min(5, Math.max(1, Math.round(k[c]))) - 1]++;
  const media = c => redondear(promedio(hechas.map(k => k[c]).filter(esNum)));

  // Veces que se marcó cada plato
  const platos = {};
  for (const k of hechas)
    for (const p of Array.isArray(k.comio) ? k.comio : []) platos[p] = (platos[p] || 0) + 1;
  // Las pendientes aún pueden calificar: no cuentan como sin respuesta
  const pendientes = cals.filter(k => k.estado === 'PENDIENTE' && new Date(k.vence) > ahora).length;
  const vencidas = cals.length - pendientes;

  return {
    registros: registros.length,
    visitas: visitas.length,
    unicos: unicos.size,
    canjes,
    horas,
    mapa,
    serie: [...serie.values()].map(s => ({
      k: s.k,
      registros: s.registros,
      visitas: s.visitas,
      unicos: s.ids.size,
    })),
    calif: {
      n: hechas.length,
      general: media('general'),
      servicio: media('servicio'),
      comida: media('comida'),
      lugar: media('lugar'),
      tasa_respuesta: vencidas > 0 ? redondear(hechas.length / vencidas, 3) : null,
      dist,
      platos,
    },
  };
}

// Promedios, distribución y comentarios de un cliente
function resumenCalificaciones(cals) {
  const hechas = cals.filter(k => esNum(k.general));
  const r = calcular({ ini: '2000-01-01', fin: '2000-01-01', cals });
  return {
    ...r.calif,
    comentarios: hechas
      .filter(k => k.comentario && String(k.comentario).trim())
      .map(k => ({
        fecha: k.fecha,
        general: k.general,
        servicio: k.servicio,
        comida: k.comida,
        lugar: k.lugar,
        comentario: k.comentario,
        comio: Array.isArray(k.comio) ? k.comio : [],
      })),
  };
}

// Cambio entre dos cifras; pct es null si antes era 0
function variacion(actual, previo) {
  if (!esNum(actual) || !esNum(previo)) return null;
  return {
    previo,
    dif: redondear(actual - previo),
    pct: previo > 0 ? redondear((actual - previo) / previo, 3) : null,
  };
}

// Día de la semana con más visitas, o null
function diaFuerte(mapa) {
  let mejor = null;
  mapa.forEach((fila, d) => {
    const n = fila.reduce((x, y) => x + y, 0);
    if (n > 0 && (!mejor || n > mejor.n)) mejor = { d, n };
  });
  return mejor;
}

// Ritmo, estado, día y hora favoritos y visitas por mes de un cliente
function habitosCliente(visitas, canjes = [], ahora = Date.now(), meses = 12) {
  const n = visitas.length;
  const hoy = ymdDe(ahora);
  // Ritmo: mediana de días entre visitas (mínimo 3 días distintos)
  const dias = [...new Set(visitas.map(ymdDe))].sort();
  const huecos = dias.slice(1).map((d, i) => diasEntre(dias[i], d) - 1);
  const orden = [...huecos].sort((a, b) => a - b);
  const m = orden.length >> 1;
  const mediana = orden.length ? (orden.length % 2 ? orden[m] : (orden[m - 1] + orden[m]) / 2) : null;
  const ritmo = huecos.length >= 2 ? Math.max(1, Math.round(mediana)) : null;
  // Estado según su propio ritmo
  const dias_sin_venir = dias.length ? diasDesde(dias.at(-1) + 'T12:00:00-05:00', ahora) : null;
  const limite_enfriando = ritmo == null ? 30 : Math.max(Math.round(ritmo * 1.5), 7);
  const limite_inactivo = ritmo == null ? 30 : Math.max(ritmo * 3, 30);
  let estado;
  if (!n) estado = 'sin_visitas';
  else if (ritmo == null) estado = dias_sin_venir <= 30 ? 'nuevo' : 'inactivo';
  else
    estado =
      dias_sin_venir <= limite_enfriando
        ? 'activo'
        : dias_sin_venir <= limite_inactivo
          ? 'enfriando'
          : 'inactivo';

  // Favoritos: solo si se repiten lo suficiente
  const mayor = arr => arr.reduce((mejor, v, i) => (v > (mejor?.n ?? 0) ? { i, n: v } : mejor), null);
  const porDia = Array(7).fill(0);
  const porHora = Array(24).fill(0);
  if (n >= 3)
    visitas.forEach(f => {
      porDia[diaSemanaDe(f)]++;
      porHora[horaDe(f)]++;
    });

  const patron = (top, minimo) => (top && top.n >= 2 && top.n / n >= minimo ? top : null);
  const d = n >= 3 ? patron(mayor(porDia), 0.3) : null;
  const h = n >= 3 ? patron(mayor(porHora), 0.25) : null;

  // Últimos meses, aunque estén en cero
  const ini = hoy.slice(0, 8) + '01';
  const desde = new Date(Date.UTC(+ini.slice(0, 4), +ini.slice(5, 7) - 1 - (meses - 1), 1))
    .toISOString()
    .slice(0, 10);
  const por_mes = claves(desde, hoy, 'mes').map(k => ({ k, visitas: 0, canjes: 0 }));
  const casilla = new Map(por_mes.map(x => [x.k, x]));
  visitas.forEach(f => {
    const x = casilla.get(ymdDe(f).slice(0, 7));
    if (x) x.visitas++;
  });
  canjes.forEach(f => {
    const x = casilla.get(ymdDe(f).slice(0, 7));
    if (x) x.canjes++;
  });

  return {
    visitas: n,
    ritmo,
    dias_sin_venir,
    estado,
    limite_enfriando,
    limite_inactivo,
    dia_favorito: d && { d: d.i, n: d.n },
    hora_favorita: h && { h: h.i, n: h.n },
    por_mes,
  };
}

// Avance de la tarjeta actual y cuánto tarda en llenar una; cada canje cierra una tarjeta
function progresoTarjeta(visitas, canjes, meta, ahora = Date.now()) {
  const vs = visitas.map(f => new Date(f)).sort((a, b) => a - b);
  const cs = canjes.map(f => +new Date(f));
  const por = new Map();
  vs.forEach(f => {
    const i = cs.filter(c => c < +f).length;
    por.set(i, [...(por.get(i) || []), f]);
  });
  const llenas = [...por.values()].filter(t => t.length >= meta);
  const dias = llenas.map(t => diasEntre(ymdDe(t[0]), ymdDe(t[meta - 1])) - 1);
  const actual = por.get(cs.length) || [];
  const listo = actual.length >= meta;
  const listo_desde = listo ? actual[meta - 1] : null;
  return {
    meta,
    actual: Math.min(actual.length, meta),
    faltan: Math.max(0, meta - actual.length),
    listo,
    listo_desde,
    listo_dias: listo ? diasDesde(listo_desde, ahora) : null,
    tarjetas_completas: llenas.length,
    promedio_dias: dias.length ? Math.round(dias.reduce((a, b) => a + b, 0) / dias.length) : null,
  };
}

// Próximo cumpleaños: { dias, md }; el 29 de febrero pasa al 28 si el año no es bisiesto
function proximoCumple(nacimiento, hoy) {
  if (!ymdValido(nacimiento)) return null;
  const md = nacimiento.slice(5);
  const bisiesto = y => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  const fecha = y => `${y}-${md === '02-29' && !bisiesto(y) ? '02-28' : md}`;
  let y = +hoy.slice(0, 4);
  let f = fecha(y);
  if (f < hoy) f = fecha(++y);
  return { dias: diasEntre(hoy, f) - 1, md };
}

// Ordena clientes por nombre, 'calif' o 'visita'; los que no tienen dato van al final
function ordenarClientes(filas, orden) {
  const porNombre = (a, b) =>
    String(a.nombre_norm ?? '').localeCompare(String(b.nombre_norm ?? '')) ||
    String(a.id).localeCompare(String(b.id));
  const t = f => (f == null ? null : new Date(f).getTime());
  const sinDato = { calif: x => !esNum(x.general), visita: x => t(x.ultima_visita) == null };
  const cmp = {
    calif: (a, b) => b.general - a.general || (b.n || 0) - (a.n || 0),
    visita: (a, b) => t(a.ultima_visita) - t(b.ultima_visita),
  };
  if (!cmp[orden]) return [...filas].sort(porNombre);
  return [...filas].sort((a, b) => {
    const sa = sinDato[orden](a);
    const sb = sinDato[orden](b);
    if (sa !== sb) return sa ? 1 : -1;
    return (sa ? 0 : cmp[orden](a, b)) || porNombre(a, b);
  });
}

module.exports = {
  ...fechas,
  calcular,
  resumenCalificaciones,
  redondear,
  variacion,
  diaFuerte,
  habitosCliente,
  progresoTarjeta,
  proximoCumple,
  ordenarClientes,
};
