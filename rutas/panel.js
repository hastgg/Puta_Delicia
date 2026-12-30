'use strict';
// Panel del dueño: resumen, lista de clientes, ficha y comparativa
const rutas = require('express').Router();
const E = require('../lib/estadisticas');
const P = require('../lib/premios');
const PM = require('../lib/promedios');
const { conCache } = require('../lib/cachePanel');
const { clientes, movimientos, calificaciones } = require('../lib/db');
const { ah, fallo, idDe, POR_PAG, paginar } = require('../lib/http');
const { soloAdmin } = require('../lib/acceso');
const { filtroBusqueda, completo } = require('../lib/clientes');
const { esSede, nombreSede } = require('../lib/sedes');

const { META } = P;
const DIA = 86400000;
// Movimientos que muestra la ficha de un cliente
const HISTORIAL_MAX = 200;
// Días sin venir para contar como inactivo
const DIAS_INACTIVO = 30;
// Nombres por lista en el resumen
const LISTA_DASH = 8;
const MAX_DIAS_COMPARAR = 800;
const RANGOS = ['7d', '30d', '12m', 'todo'];

const ORDENES = ['nombre', 'calif', 'visita'];

// Datos de un periodo ya resumidos, de una sede o de todas (null); con «hoy» agrega el resumen del día
async function cargarPeriodo({ ini, fin, bucket = 'dia', hoy = null, sede = null }) {
  const rango = { $gte: E.inicioDia(ini), $lt: E.inicioDia(E.sumarDias(fin, 1)) };
  const enSede = sede ? { sede } : {};
  // El cliente nuevo cuenta en la sede de su primera visita
  const nuevos = sede ? { primera_sede: sede } : {};
  const [registros, visitas, canjes, cals] = await Promise.all([
    clientes.find({ ...nuevos, fecha_registro: rango }, { projection: { fecha_registro: 1 } }).toArray(),
    movimientos
      .find({ ...enSede, tipo: 'VISITA', fecha: rango }, { projection: { fecha: 1, id: 1 } })
      .toArray(),
    movimientos.countDocuments({ ...enSede, tipo: 'CANJE', fecha: rango }),
    calificaciones
      .find(
        { ...enSede, fecha: rango },
        { projection: { estado: 1, vence: 1, general: 1, servicio: 1, comida: 1, lugar: 1, comio: 1 } },
      )
      .toArray(),
  ]);
  const r = E.calcular({ ini, fin, bucket, registros, visitas, canjes, cals });
  if (hoy)
    r.hoy = E.calcular({
      ini: hoy,
      fin: hoy,
      registros: registros.filter(x => E.ymdDe(x.fecha_registro) === hoy),
      visitas: visitas.filter(x => E.ymdDe(x.fecha) === hoy),
    });
  return r;
}

// Primer día del rango pedido; «todo» en una sede empieza con su primer dato
async function inicioRango(rango, hoy, sede) {
  if (rango === '7d') return E.sumarDias(hoy, -6);
  if (rango === '30d') return E.sumarDias(hoy, -29);
  if (rango === '12m') {
    const d = new Date(hoy + 'T00:00:00Z');
    d.setUTCDate(1);
    d.setUTCMonth(d.getUTCMonth() - 11);
    return d.toISOString().slice(0, 10);
  }

  const primero = async (coleccion, filtro, campo) => {
    const [x] = await coleccion
      .find(filtro, { projection: { [campo]: 1 } })
      .sort({ [campo]: 1 })
      .limit(1)
      .toArray();
    return x ? E.ymdDe(x[campo]) : hoy;
  };
  if (!sede) return primero(clientes, {}, 'fecha_registro');
  const inicios = await Promise.all([
    primero(clientes, { primera_sede: sede }, 'fecha_registro'),
    primero(movimientos, { sede, tipo: 'VISITA' }, 'fecha'),
    primero(movimientos, { sede, tipo: 'CANJE' }, 'fecha'),
  ]);
  return inicios.sort()[0];
}

// Cifras del resumen, de una sede o de todas (null)
async function calcularDashboard(rango, hoy, sede) {
  const ini = await inicioRango(rango, hoy, sede);
  const bucket = E.diasEntre(ini, hoy) > 62 ? 'mes' : 'dia';

  const ant = rango === 'todo' ? null : E.periodoAnterior(ini, hoy);
  // Quien va a varias sedes aparece en la última que visitó
  const deSede = sede ? { ultima_sede: sede } : {};
  const filtroInactivos = { ...deSede, ultima_visita: { $lt: E.limiteInactividad(hoy, DIAS_INACTIVO) } };
  const filtroCerca = { ...deSede, puntos: { $in: P.CERCA }, premio_listo: { $ne: true } };
  const marcas = { projection: { nombre: 1, ultima_visita: 1, puntos: 1 } };

  const [p, totalClientes, previo, nInactivos, inactivos, nCerca, cerca] = await Promise.all([
    cargarPeriodo({ ini, fin: hoy, bucket, hoy, sede }),
    clientes.countDocuments(sede ? { sedes: sede } : {}),
    ant ? cargarPeriodo({ ...ant, bucket, sede }) : null,
    clientes.countDocuments(filtroInactivos),
    clientes.find(filtroInactivos, marcas).sort({ ultima_visita: -1 }).limit(LISTA_DASH).toArray(),
    clientes.countDocuments(filtroCerca),
    clientes.find(filtroCerca, marcas).sort({ ultima_visita: 1 }).limit(LISTA_DASH).toArray(),
  ]);
  const h = p.hoy;
  const fila = c => ({
    id: c._id,
    nombre: c.nombre,
    dias: c.ultima_visita ? E.diasDesde(c.ultima_visita) : null,
    puntos: c.puntos,
  });
  return {
    ok: true,
    sede,
    rango: { ini, fin: hoy, bucket },
    total_clientes: totalClientes,
    hoy: { visitas: h.visitas, unicos: h.unicos, registros: h.registros },
    periodo: { registros: p.registros, visitas: p.visitas, unicos: p.unicos, canjes: p.canjes },
    anterior: previo && { ini: ant.ini, fin: ant.fin },
    cambio: previo && {
      registros: E.variacion(p.registros, previo.registros),
      visitas: E.variacion(p.visitas, previo.visitas),
      canjes: E.variacion(p.canjes, previo.canjes),
      general: E.variacion(p.calif.general, previo.calif.general),
    },
    accion: {
      dias_inactivo: DIAS_INACTIVO,
      meta: META,
      inactivos: { total: nInactivos, lista: inactivos.map(fila) },
      cerca: { total: nCerca, lista: cerca.map(fila) },
    },
    serie: p.serie,
    horas: p.horas,
    mapa: p.mapa,
    calif: p.calif,
  };
}

// Sede pedida en ?sede= (null = todas); si no existe responde el error y devuelve undefined
function sedePedida(req, res) {
  const { sede } = req.query;
  if (!sede) return null;
  if (esSede(sede)) return sede;
  fallo(res, 400, 'Esa sede no existe.');
}

// Resumen: ?rango=7d | 30d | 12m | todo, ?sede=
rutas.get(
  '/api/admin/dashboard',
  soloAdmin,
  ah(async (req, res) => {
    const sede = sedePedida(req, res);
    if (sede === undefined) return;
    const hoy = E.ymdDe(new Date());
    const rango = RANGOS.includes(req.query.rango) ? req.query.rango : '7d';
    res.json(await conCache([rango, hoy, sede].join('|'), () => calcularDashboard(rango, hoy, sede)));
  }),
);

// Clientes con más tiempo sin venir primero; los que nunca han venido, al final
async function paginaPorVisita(filtro, proy, desde) {
  const conVisita = { ...filtro, ultima_visita: { $gte: new Date(0) } };
  const nCon = await clientes.countDocuments(conVisita);
  const pagina =
    desde < nCon
      ? await clientes
          .find(conVisita, proy)
          .sort({ ultima_visita: 1, nombre_norm: 1, _id: 1 })
          .skip(desde)
          .limit(POR_PAG)
          .toArray()
      : [];
  if (pagina.length === POR_PAG) return pagina;
  const nunca = await clientes
    .find({ ...filtro, ultima_visita: null }, proy)
    .sort({ nombre_norm: 1, _id: 1 })
    .skip(Math.max(0, desde - nCon))
    .limit(POR_PAG - pagina.length)
    .toArray();
  return pagina.concat(nunca);
}

// Clientes que han ido a una sede, con el promedio de lo que calificaron en ella
async function clientesDeSede(filtro, orden, sede) {
  const [lista, por] = await Promise.all([
    clientes.find(filtro, { projection: { nombre: 1, nombre_norm: 1, ultima_visita: 1 } }).toArray(),
    PM.porCliente(calificaciones, { sede }),
  ]);
  const filas = lista.map(c => {
    const { suma10 = 0, n = 0 } = por.get(c._id) ?? {};
    return { ...c, id: c._id, general: PM.promedio(suma10, n), n };
  });
  return E.ordenarClientes(filas, orden).map(c => ({ ...c, calif_prom: c.general, calif_n: c.n }));
}

// Lista de clientes: ?q= busca, ?orden=nombre | calif | visita, ?sede= solo quienes han ido a esa sede
rutas.get(
  '/api/admin/clientes',
  soloAdmin,
  ah(async (req, res) => {
    const sede = sedePedida(req, res);
    if (sede === undefined) return;
    const q = String(req.query.q || '').trim();
    const filtro = { ...(q && filtroBusqueda(q)), ...(sede && { sedes: sede }) };
    const orden = ORDENES.includes(req.query.orden) ? req.query.orden : 'nombre';
    const total = await clientes.countDocuments(filtro);
    const { pag, paginas } = paginar(req, total);
    const desde = (pag - 1) * POR_PAG;
    const proy = { projection: { nombre: 1, ultima_visita: 1, calif_prom: 1, calif_n: 1 } };

    const ordenes = {
      nombre: { nombre_norm: 1, _id: 1 },
      calif: { calif_prom: -1, calif_n: -1, nombre_norm: 1, _id: 1 },
    };
    const pagina = sede
      ? (await clientesDeSede(filtro, orden, sede)).slice(desde, desde + POR_PAG)
      : orden === 'visita'
        ? await paginaPorVisita(filtro, proy, desde)
        : await clientes.find(filtro, proy).sort(ordenes[orden]).skip(desde).limit(POR_PAG).toArray();

    res.json({
      ok: true,
      total,
      pag,
      paginas,
      orden,
      clientes: pagina.map(c => ({
        id: c._id,
        nombre: c.nombre,
        general: E.redondear(c.calif_prom),
        n: c.calif_n || 0,
        dias: c.ultima_visita ? E.diasDesde(c.ultima_visita) : null,
      })),
    });
  }),
);

// Quién lo refirió, a quiénes refirió y cuántas veces compartió
async function referidosDe(c) {
  const lista = await clientes.find({ referido_por: c._id }).sort({ fecha_referido: 1 }).toArray();
  const por = c.referido_por ? await clientes.findOne({ _id: c.referido_por }) : null;
  return {
    codigo: c.codigo_ref ?? null,
    compartidos: c.compartidos || 0,
    por: c.referido_por
      ? {
          id: c.referido_por,
          nombre: por?.nombre ?? '(cliente eliminado)',
          fecha: c.fecha_referido ?? null,
          via: c.referido_via ?? null,
        }
      : null,
    lista: lista.map(x => ({
      id: x._id,
      nombre: x.nombre,
      fecha: x.fecha_referido ?? null,
      via: x.referido_via ?? null,
    })),
  };
}

// Ficha de un cliente
rutas.get(
  '/api/admin/cliente/:id',
  soloAdmin,
  ah(async (req, res) => {
    const id = idDe(req);
    const c = await clientes.findOne({ _id: id });
    if (!c) return fallo(res, 404, 'Cliente no encontrado.');
    const [movs, cals, todas] = await Promise.all([
      movimientos
        .find(
          { id, tipo: { $in: ['VISITA', 'CANJE'] } },
          { projection: { fecha: 1, tipo: 1, puntos: 1, vip: 1, sede: 1 } },
        )
        .sort({ fecha: 1 })
        .toArray(),
      calificaciones.find({ id }).sort({ fecha: -1 }).toArray(),
      calificaciones
        .find(
          { estado: 'CALIFICADA', fecha: { $gte: new Date(Date.now() - 365 * DIA) } },
          { projection: { general: 1, servicio: 1, comida: 1, lugar: 1 } },
        )
        .toArray(),
    ]);
    const visitas = movs.filter(x => x.tipo === 'VISITA');
    const canjes = movs.filter(x => x.tipo === 'CANJE');
    const ahora = new Date();
    const sinCalificar = cals.filter(
      k => k.estado === 'NO_CALIFICO' || (k.estado === 'PENDIENTE' && k.vence <= ahora),
    ).length;
    const cli = completo(c);
    const fv = visitas.map(x => x.fecha);
    const fc = canjes.map(x => x.fecha);
    // Las visitas VIP no llenan tarjeta; la cierra el canje de la última visita
    const fvTarjeta = visitas.filter(x => !x.vip).map(x => x.fecha);
    const fcTarjeta = canjes.filter(x => !x.puntos || x.puntos >= META).map(x => x.fecha);
    const g = E.resumenCalificaciones(todas);
    res.json({
      ok: true,
      cliente: { ...cli, visitas_totales: visitas.length, primera_visita: visitas[0]?.fecha ?? null },
      canjes: canjes.map(x => x.fecha).reverse(),
      calif: {
        ...E.resumenCalificaciones(cals),
        sin_calificar: sinCalificar,
        serie: cals
          .filter(k => typeof k.general === 'number')
          .map(k => ({ fecha: k.fecha, general: k.general }))
          .reverse()
          .slice(-30),
      },
      referidos: await referidosDe(c),
      comidas: cals
        .filter(k => k.estado === 'CALIFICADA' && Array.isArray(k.comio) && k.comio.length)
        .map(k => ({ fecha: k.fecha, comio: k.comio })),
      global: { general: g.general, servicio: g.servicio, comida: g.comida, lugar: g.lugar, n: g.n },
      habitos: E.habitosCliente(fv, fc),
      tarjeta: E.progresoTarjeta(fvTarjeta, fcTarjeta, META),
      cumple: E.proximoCumple(cli.fecha_nacimiento, E.ymdDe(ahora)),
      historial: [...movs]
        .reverse()
        .slice(0, HISTORIAL_MAX)
        .map(x => ({ fecha: x.fecha, tipo: x.tipo, sede: nombreSede(x.sede) })),
      historial_total: movs.length,
    });
  }),
);

// Comparativa: ?atajo=semana | mes | mes-anio, o fechas a_ini, a_fin, b_ini, b_fin; ?igualar=0 no iguala los días
// ?sede= mira una sola sede; ?sedes=x,y[,z] compara sedes: x en el periodo A, y en el B, z en el C
rutas.get(
  '/api/admin/comparar',
  soloAdmin,
  ah(async (req, res) => {
    const sede = sedePedida(req, res);
    if (sede === undefined) return;
    const sedes = req.query.sedes ? String(req.query.sedes).split(',') : null;
    if (sedes && (sede || new Set(sedes).size !== sedes.length || !sedes.every(esSede)))
      return fallo(res, 400, 'Elige sedes distintas para comparar.');
    if (sedes && sedes.length < 2) return fallo(res, 400, 'Elige al menos dos sedes para comparar.');
    const hoy = E.ymdDe(new Date());
    const igualar = req.query.igualar !== '0';
    const atajo = String(req.query.atajo || '');
    let pedidos;
    if (atajo && !sedes) {
      const r = E.rangosAtajo(atajo, hoy);
      if (!r) return fallo(res, 400, 'Elige una de las comparaciones disponibles.');
      pedidos = [r.a, r.b];
    } else {
      const letras = ['a', 'b', 'c'].slice(0, sedes?.length ?? 2);
      pedidos = letras.map(x => ({ ini: req.query[x + '_ini'], fin: req.query[x + '_fin'] }));
      if (!pedidos.every(p => E.ymdValido(p.ini) && E.ymdValido(p.fin)))
        return fallo(
          res,
          400,
          `Elige las fechas «desde» y «hasta» de los ${letras.length === 3 ? 'tres' : 'dos'} periodos.`,
        );
      for (const p of pedidos) {
        if (p.ini > p.fin)
          return fallo(res, 400, 'En cada periodo, «desde» no puede ser posterior a «hasta».');
        if (p.ini > hoy) return fallo(res, 400, 'Un periodo no puede empezar en el futuro.');
        if (E.diasEntre(p.ini, p.fin) > MAX_DIAS_COMPARAR)
          return fallo(res, 400, 'Cada periodo puede abarcar como máximo unos dos años.');
      }
    }
    const c = E.emparejar(pedidos, hoy, igualar);
    const bucket = c.dias > 62 ? 'mes' : 'dia';
    const armar = async (p, i) => {
      const r = await cargarPeriodo({ ini: p.ini, fin: p.fin, bucket, sede: sedes ? sedes[i] : sede });
      return {
        sede: sedes ? sedes[i] : sede,
        ini: p.ini,
        fin: p.fin,
        fin_pedido: p.fin_pedido,
        en_curso: p.en_curso,
        dias: p.dias,
        registros: r.registros,
        visitas: r.visitas,
        unicos: r.unicos,
        canjes: r.canjes,
        horas: r.horas,
        calif: r.calif,
        dia_fuerte: E.diaFuerte(r.mapa),
        serie: r.serie,
      };
    };
    const [A, B, tercero] = await Promise.all(c.periodos.map(armar));
    res.json({
      ok: true,
      atajo: (!sedes && atajo) || null,
      sedes,
      igualar,
      recortado: c.recortado,
      dias: c.dias,
      bucket,
      a: A,
      b: B,
      ...(tercero && { c: tercero }),
    });
  }),
);

module.exports = rutas;
