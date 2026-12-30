'use strict';
// Tarjeta del cliente y calificación de sus visitas
const rutas = require('express').Router();
const L = require('../lib/limite');
const PL = require('../lib/platos');
const PM = require('../lib/promedios');
const { PESOS } = require('../lib/config');
const { clientes, calificaciones } = require('../lib/db');
const { ah, fallo, idDe } = require('../lib/http');
const { comprobar, claveDeCabecera } = require('../lib/acceso');
const { completo, publico } = require('../lib/clientes');
const { pendienteDe } = require('../lib/calificaciones');
const { referenciaDe } = require('../lib/referidos');
const { registrar } = require('../lib/registros');

const M15 = 15 * 60000;

const limTarjeta = L.limitar('tarjeta', { max: 300, ventanaMs: 60000 });
const limTarjetaFallos = L.limitar('tarjetaF', { max: 15, ventanaMs: M15, soloFallos: true });
const limCalificar = L.limitar('calificar', { max: 30, ventanaMs: M15, soloFallos: true });

// Datos de la tarjeta; con PIN de caja devuelve el perfil completo
rutas.get(
  '/api/cliente/:id',
  limTarjeta,
  limTarjetaFallos,
  ah(async (req, res) => {
    const c = await clientes.findOne({ _id: idDe(req) });
    if (!c) return fallo(res, 404, 'Cliente no encontrado.');

    const pin = claveDeCabecera(req);
    let esStaff = false;
    if (pin) {
      if (!(await comprobar(req, res, pin, ['caja', 'admin']))) return;
      esStaff = true;
    }
    const pend = await pendienteDe(c._id);
    res.json({
      ok: true,
      cliente: {
        ...(esStaff ? completo(c) : publico(c)),
        calificacion_pendiente: !!pend,
        calificacion_vence: pend?.vence ?? null,
        ref: await referenciaDe(c),
      },
    });
  }),
);

// Estrellas de 1 a 5; NaN si no son válidas
const estrellas = v => {
  const n = Number(v);
  return Number.isInteger(n) && n >= 1 && n <= 5 ? n : NaN;
};

// Guarda la calificación de la visita pendiente
rutas.post(
  '/api/calificar',
  limCalificar,
  ah(async (req, res) => {
    const b = req.body || {};
    const id = idDe(req);
    const servicio = estrellas(b.servicio);
    const comida = estrellas(b.comida);
    const lugar = estrellas(b.lugar);
    const comentario = String(b.comentario || '')
      .trim()
      .replace(/\r\n/g, '\n')
      .slice(0, 500);
    const comio = PL.limpiar(b.comio);
    if ([servicio, comida, lugar].some(Number.isNaN))
      return fallo(res, 400, 'Califica servicio, comida y lugar de 1 a 5 estrellas.');
    // Promedio ponderado con un decimal
    const pesoTotal = PESOS.servicio + PESOS.comida + PESOS.lugar;
    const general =
      Math.round(
        ((servicio * PESOS.servicio + comida * PESOS.comida + lugar * PESOS.lugar) / pesoTotal) * 10,
      ) / 10;

    // Solo una visita pendiente, sin vencer y una sola vez
    const k = await calificaciones.findOneAndUpdate(
      { id, estado: 'PENDIENTE', vence: { $gt: new Date() } },
      {
        $set: {
          estado: 'CALIFICADA',
          fecha_calificacion: new Date(),
          general,
          servicio,
          comida,
          lugar,
          comentario,
          comio,
        },
      },
      { returnDocument: 'after' },
    );
    if (!k) {
      const ex = await clientes.findOne({ _id: id }, { projection: { _id: 1 } });
      if (!ex) return fallo(res, 404, 'Cliente no encontrado.');
      const venc = await calificaciones.findOne({ id, estado: 'PENDIENTE' });
      return fallo(
        res,
        409,
        venc ? 'Se acabó el tiempo para calificar esta visita.' : 'No tienes una visita por calificar.',
      );
    }
    await PM.sumar(clientes, id, general);
    const c = await clientes.findOne({ _id: id });
    if (c)
      await registrar(
        c,
        'CALIFICACION',
        `${general.toFixed(1)}★` +
          (comentario ? ' con comentario' : '') +
          (comio.length ? ' · Comió: ' + comio.map(PL.nombreDe).join(', ') : ''),
      );
    res.json({ ok: true });
  }),
);

module.exports = rutas;
