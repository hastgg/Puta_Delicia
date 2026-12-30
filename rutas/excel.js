'use strict';
// Descarga del Excel del dueño: clientes, referidos, movimientos y calificaciones
const rutas = require('express').Router();
const ExcelJS = require('exceljs');
const C = require('../lib/credenciales');
const K = require('../lib/cripto');
const L = require('../lib/limite');
const PL = require('../lib/platos');
const { clientes, movimientos, calificaciones, credenciales } = require('../lib/db');
const { ah, fallo } = require('../lib/http');
const { soloAdmin, recuperacion } = require('../lib/acceso');
const { abrir } = require('../lib/clientes');
const { estadoDe } = require('../lib/calificaciones');
const { auditar } = require('../lib/registros');
const { fmt, maskWhats, maskCorreo, maskNombre, maskNac } = require('../lib/texto');

const ROJO = 'FFE62E2D';
const BLANCO = 'FFFFFFFF';
const COLOR_ESTADO = { 'No calificó': 'FFB91C1C', Pendiente: 'FFB45309' };

const limExcel = L.limitar('excel', { max: 10, ventanaMs: 3600000 });
const siNo = v => (v ? 'SÍ' : 'NO');
const col = (header, key, width) => ({ header, key, width });

// Cómo se escribe cada dato personal: tal cual u oculto
const DATOS_COMPLETOS = {
  id: id => id,
  nombre: n => n,
  whatsapp: w => w,
  correo: c => c,
  nacimiento: n => n || '',
};
const DATOS_OCULTOS = {
  id: id => 'C-' + K.hash('excel-id', id).slice(0, 10).toUpperCase(),
  nombre: maskNombre,
  whatsapp: maskWhats,
  correo: maskCorreo,
  nacimiento: maskNac,
};
const nombreReferido = (datos, n) => (n == null ? '(cliente eliminado)' : datos.nombre(n));

// Hoja con encabezado rojo, fijo y con filtros
function hoja(wb, nombre, columnas) {
  const ws = wb.addWorksheet(nombre, { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.columns = columnas;
  const h = ws.getRow(1);
  h.font = { bold: true, color: { argb: BLANCO } };
  h.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: ROJO } };
  ws.autoFilter = { from: 'A1', to: { row: 1, column: columnas.length } };
  h.commit();
  return ws;
}

// Clientes referidos, cuántos trajo cada quien y los nombres de quienes refirieron
async function leerReferidos() {
  const campos = { nombre: 1, referido_por: 1, fecha_referido: 1, fecha_registro: 1, referido_via: 1 };
  const lista = await clientes.find({ referido_por: { $exists: true } }, { projection: campos }).toArray();
  const referidos = lista.filter(x => x.referido_por);

  const cuantos = new Map();
  for (const x of referidos) cuantos.set(x.referido_por, (cuantos.get(x.referido_por) || 0) + 1);

  const quienes = await clientes
    .find({ _id: { $in: [...cuantos.keys()] } }, { projection: { nombre: 1 } })
    .toArray();
  return { referidos, cuantos, nombres: new Map(quienes.map(x => [x._id, x.nombre])) };
}

async function hojaClientes(wb, res, datos, { cuantos, nombres }) {
  const ws = hoja(wb, 'Clientes', [
    col('ID', 'id', 15),
    col('Nombre', 'nombre', 28),
    col('WhatsApp', 'whatsapp', 16),
    col('Correo', 'correo', 30),
    col('Fecha de nacimiento', 'nacimiento', 18),
    col('Acepta notificaciones', 'acepta', 22),
    col('Puntos', 'puntos', 9),
    col('Premio listo', 'premio', 13),
    col('Canjes', 'canjes', 9),
    col('VIP Gold', 'vip', 10),
    col('Visitas VIP', 'visitasVip', 11),
    col('Código de referido', 'codigoRef', 17),
    col('Veces que compartió', 'compartidos', 19),
    col('Referido por (ID)', 'referidoPorId', 17),
    col('Referido por (nombre)', 'referidoPorNombre', 26),
    col('Personas que refirió', 'refirio', 19),
    col('Fecha registro', 'registro', 20),
    col('Última visita', 'visita', 20),
  ]);
  const campos = {
    nombre: 1,
    whatsapp: 1,
    correo: 1,
    fecha_nacimiento: 1,
    acepta_notificaciones: 1,
    puntos: 1,
    premio_listo: 1,
    canjes: 1,
    vip: 1,
    vip_visitas: 1,
    codigo_ref: 1,
    compartidos: 1,
    referido_por: 1,
    fecha_registro: 1,
    ultima_visita: 1,
  };
  for await (const cifrado of clientes.find({}, { projection: campos }).sort({ fecha_registro: 1 })) {
    if (res.destroyed) return;
    const c = abrir(cifrado);
    ws.addRow({
      id: datos.id(c._id),
      nombre: datos.nombre(c.nombre),
      whatsapp: datos.whatsapp(c.whatsapp),
      correo: datos.correo(c.correo),
      nacimiento: datos.nacimiento(c.fecha_nacimiento),
      acepta: siNo(c.acepta_notificaciones),
      puntos: c.puntos,
      premio: siNo(c.premio_listo),
      canjes: c.canjes,
      vip: siNo(c.vip),
      visitasVip: c.vip ? c.vip_visitas || 0 : '',
      codigoRef: c.codigo_ref || '',
      compartidos: c.compartidos || 0,
      referidoPorId: c.referido_por ? datos.id(c.referido_por) : '',
      referidoPorNombre: c.referido_por ? nombreReferido(datos, nombres.get(c.referido_por)) : '',
      refirio: cuantos.get(c._id) || 0,
      registro: fmt(c.fecha_registro),
      visita: fmt(c.ultima_visita),
    }).commit();
  }
  ws.commit();
}

function hojaReferidos(wb, datos, { referidos, nombres }) {
  const ws = hoja(wb, 'Referidos', [
    col('Fecha', 'fecha', 20),
    col('Quién refirió (ID)', 'quienId', 18),
    col('Quién refirió (nombre)', 'quienNombre', 28),
    col('Referido (ID)', 'referidoId', 16),
    col('Referido (nombre)', 'referidoNombre', 28),
    col('Cómo', 'via', 12),
  ]);
  const fechaDe = x => x.fecha_referido || x.fecha_registro;
  referidos.sort((a, b) => new Date(fechaDe(a)) - new Date(fechaDe(b)));
  for (const x of referidos) {
    ws.addRow({
      fecha: fmt(fechaDe(x)),
      quienId: datos.id(x.referido_por),
      quienNombre: nombreReferido(datos, nombres.get(x.referido_por)),
      referidoId: datos.id(x._id),
      referidoNombre: nombreReferido(datos, x.nombre),
      via: x.referido_via === 'link' ? 'Enlace' : 'Código',
    }).commit();
  }
  ws.commit();
}

async function hojaMovimientos(wb, res, datos) {
  const ws = hoja(wb, 'Movimientos', [
    col('Fecha', 'fecha', 20),
    col('ID', 'id', 15),
    col('Nombre', 'nombre', 28),
    col('Movimiento', 'tipo', 14),
    col('Puntos', 'puntos', 9),
    col('Detalle', 'detalle', 40),
  ]);
  const campos = { fecha: 1, id: 1, nombre: 1, tipo: 1, puntos: 1, detalle: 1 };
  for await (const m of movimientos.find({}, { projection: campos }).sort({ fecha: 1 })) {
    if (res.destroyed) return;
    ws.addRow({ ...m, id: datos.id(m.id), nombre: datos.nombre(m.nombre), fecha: fmt(m.fecha) }).commit();
  }
  ws.commit();
}

async function hojaCalificaciones(wb, res, datos) {
  const ws = hoja(wb, 'Calificación y comentarios', [
    col('Fecha', 'fecha', 20),
    col('ID', 'id', 15),
    col('Nombre', 'nombre', 28),
    col('Estado', 'estado', 14),
    col('Calificación general', 'general', 20),
    col('Servicio', 'servicio', 11),
    col('Comida', 'comida', 11),
    col('Lugar (ambientación)', 'lugar', 21),
    col('Comentario', 'comentario', 60),
    col('Qué comió', 'comio', 34),
  ]);
  const ahora = new Date();
  const campos = {
    fecha: 1,
    id: 1,
    nombre: 1,
    estado: 1,
    vence: 1,
    general: 1,
    servicio: 1,
    comida: 1,
    lugar: 1,
    comentario: 1,
    comio: 1,
  };
  for await (const k of calificaciones.find({}, { projection: campos }).sort({ fecha: 1 })) {
    if (res.destroyed) return;
    const estado = estadoDe(k, ahora);
    const fila = ws.addRow({
      fecha: fmt(k.fecha),
      id: datos.id(k.id),
      nombre: datos.nombre(k.nombre),
      estado,
      general: estado === 'Calificó' ? k.general : '',
      servicio: k.servicio ?? '',
      comida: k.comida ?? '',
      lugar: k.lugar ?? '',
      comentario: k.comentario || '',
      comio: (k.comio || []).map(PL.nombreDe).join(', '),
    });
    fila.alignment = { vertical: 'top' };
    for (const c of ['estado', 'general', 'servicio', 'comida', 'lugar'])
      fila.getCell(c).alignment = { horizontal: 'center', vertical: 'top' };
    fila.getCell('comentario').alignment = { wrapText: true, vertical: 'top' };
    fila.getCell('general').numFmt = '0.0';
    if (COLOR_ESTADO[estado]) fila.getCell('estado').font = { bold: true, color: { argb: COLOR_ESTADO[estado] } };
    fila.commit();
  }
  ws.commit();
}

// El Excel completo pide además el código de recuperación (no lo gasta)
const codigoCorrecto = (req, res) => recuperacion.enTurno(req.ip, () => validarCodigo(req, res));

async function validarCodigo(req, res) {
  if (recuperacion.bloqueada(req.ip)) {
    fallo(res, 429, 'Demasiados intentos. Espera 15 minutos.');
    return false;
  }
  let codigo = req.get('x-codigo') || '';
  try {
    codigo = decodeURIComponent(codigo);
  } catch {}
  if (!(await C.verificarCodigo(credenciales, codigo))) {
    recuperacion.fallo(req.ip);
    await auditar(req, 'EXCEL_CODIGO_FALLIDO');
    fallo(res, 403, 'Código de recuperación incorrecto.');
    return false;
  }
  recuperacion.limpiar(req.ip);
  return true;
}

// Con ?completo=1 incluye los datos de contacto; se escribe fila a fila para no llenar la memoria
rutas.get(
  '/api/descargar-excel',
  limExcel,
  soloAdmin,
  ah(async (req, res) => {
    const completo = req.query.completo === '1';
    if (completo && !(await codigoCorrecto(req, res))) return;
    auditar(req, completo ? 'EXCEL_COMPLETO' : 'EXCEL_ENMASCARADO');

    const datos = completo ? DATOS_COMPLETOS : DATOS_OCULTOS;
    const ref = await leerReferidos();

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="clientes_putadelicia.xlsx"');
    const wb = new ExcelJS.stream.xlsx.WorkbookWriter({ stream: res, useStyles: true, useSharedStrings: false });
    wb.creator = 'Puta Delicia BBQ House';

    await hojaClientes(wb, res, datos, ref);
    if (res.destroyed) return;
    hojaReferidos(wb, datos, ref);
    await hojaMovimientos(wb, res, datos);
    if (res.destroyed) return;
    await hojaCalificaciones(wb, res, datos);
    if (res.destroyed) return;
    await wb.commit();
  }),
);

module.exports = rutas;
