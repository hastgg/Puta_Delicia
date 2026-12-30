'use strict';
// Tablas en CSV para Power BI, sin datos de contacto
const rutas = require('express').Router();
const crypto = require('crypto');
const BI = require('../lib/bi');
const L = require('../lib/limite');
const PL = require('../lib/platos');
const { BI_TOKEN } = require('../lib/config');
const { clientes, movimientos, calificaciones } = require('../lib/db');
const { ah, fallo } = require('../lib/http');
const { estadoDe } = require('../lib/calificaciones');
const { auditar } = require('../lib/registros');
const { fmt } = require('../lib/texto');
const { nombreSede } = require('../lib/sedes');

const limBI = L.limitar('bi', { max: 20, ventanaMs: 15 * 60000, soloFallos: true });

const sha256 = t => crypto.createHash('sha256').update(String(t)).digest();
const tokenValido = t => BI_TOKEN.length >= 24 && crypto.timingSafeEqual(sha256(t), sha256(BI_TOKEN));
const viaDe = c => (c.referido_via === 'link' ? 'Enlace' : 'Código');
// Los datos de antes de las sedes van como «Sin sede»
const sedeDe = id => nombreSede(id) ?? 'Sin sede';
const porFecha = coleccion => coleccion.find().sort({ fecha: 1 }).toArray();

// Cada tabla: sus columnas y cómo se obtienen sus filas
const TABLAS = {
  clientes: {
    columnas: [
      'id',
      'nombre',
      'puntos',
      'premio_listo',
      'canjes',
      'vip',
      'visitas_vip',
      'codigo_ref',
      'veces_compartio',
      'referido_por_id',
      'referido_via',
      'fecha_referido',
      'fecha_registro',
      'ultima_visita',
      'acepta_notificaciones',
      'primera_sede',
      'ultima_sede',
    ],
    filas: async () =>
      (await clientes.find().sort({ fecha_registro: 1 }).toArray()).map(c => ({
        id: c._id,
        nombre: c.nombre,
        puntos: c.puntos,
        premio_listo: !!c.premio_listo,
        canjes: c.canjes || 0,
        vip: !!c.vip,
        visitas_vip: c.vip ? c.vip_visitas || 0 : '',
        codigo_ref: c.codigo_ref,
        veces_compartio: c.compartidos || 0,
        referido_por_id: c.referido_por || '',
        referido_via: c.referido_por ? viaDe(c) : '',
        fecha_referido: fmt(c.fecha_referido),
        fecha_registro: fmt(c.fecha_registro),
        ultima_visita: fmt(c.ultima_visita),
        acepta_notificaciones: !!c.acepta_notificaciones,
        primera_sede: sedeDe(c.primera_sede),
        ultima_sede: sedeDe(c.ultima_sede),
      })),
  },
  movimientos: {
    columnas: ['fecha', 'id', 'tipo', 'puntos', 'vip', 'detalle', 'sede'],
    filas: async () =>
      (await porFecha(movimientos)).map(m => ({
        fecha: fmt(m.fecha),
        id: m.id,
        tipo: m.tipo,
        puntos: m.puntos,
        vip: !!m.vip,
        detalle: m.detalle || '',
        sede: sedeDe(m.sede),
      })),
  },
  calificaciones: {
    columnas: ['fecha', 'id', 'estado', 'general', 'servicio', 'comida', 'lugar', 'comentario', 'sede'],
    filas: async () => {
      const ahora = new Date();
      return (await porFecha(calificaciones)).map(k => {
        const estado = estadoDe(k, ahora);
        return {
          fecha: fmt(k.fecha),
          id: k.id,
          estado,
          general: estado === 'Calificó' ? k.general : '',
          servicio: k.servicio,
          comida: k.comida,
          lugar: k.lugar,
          comentario: k.comentario,
          sede: sedeDe(k.sede),
        };
      });
    },
  },
  platos: {
    columnas: ['fecha', 'id', 'plato', 'sede'],
    filas: async () =>
      (await porFecha(calificaciones)).flatMap(k =>
        (k.comio || []).map(p => ({
          fecha: fmt(k.fecha),
          id: k.id,
          plato: PL.nombreDe(p),
          sede: sedeDe(k.sede),
        })),
      ),
  },
  referidos: {
    columnas: ['fecha', 'quien_refirio_id', 'referido_id', 'via'],
    filas: async () =>
      (await clientes.find({ referido_por: { $exists: true } }).sort({ fecha_referido: 1 }).toArray()).map(x => ({
        fecha: fmt(x.fecha_referido || x.fecha_registro),
        quien_refirio_id: x.referido_por,
        referido_id: x._id,
        via: viaDe(x),
      })),
  },
};

// Descarga una tabla; el token va en la cabecera x-bi-token
rutas.get(
  '/api/bi/:tabla',
  limBI,
  ah(async (req, res) => {
    if (!tokenValido(req.get('x-bi-token') || '')) return fallo(res, 401, 'No autorizado.');
    const nombre = req.params.tabla;
    if (!Object.hasOwn(TABLAS, nombre)) return fallo(res, 404, 'Esa tabla no existe.');
    const { columnas, filas: obtenerFilas } = TABLAS[nombre];
    const filas = await obtenerFilas();
    auditar(req, 'BI_LECTURA', `${nombre} · ${filas.length} filas`);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.send(BI.csv(columnas, filas));
  }),
);

module.exports = rutas;
