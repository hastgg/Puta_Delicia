'use strict';
// Historial de clientes y bitácora de seguridad
const { movimientos, auditoria } = require('./db');

// Movimiento de un cliente (visita, canje, registro…)
const registrar = (c, tipo, detalle = '', extra = {}) =>
  movimientos.insertOne({
    fecha: new Date(),
    id: c._id,
    nombre: c.nombre,
    tipo,
    puntos: c.puntos,
    detalle,
    ...extra,
  });

// Acción delicada, con IP; si falla no interrumpe la petición
const auditar = (req, accion, detalle = '') =>
  auditoria
    .insertOne({ fecha: new Date(), accion, ip: req.ip, detalle })
    .catch(e => console.error('Auditoría:', e.message));

module.exports = { registrar, auditar };
