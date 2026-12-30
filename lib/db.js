'use strict';
// Conexión a MongoDB, colecciones e índices
const { MongoClient } = require('mongodb');
const { MONGODB_URI, MONGODB_DB } = require('./config');

const mongo = new MongoClient(MONGODB_URI);
const db = mongo.db(MONGODB_DB);
const clientes = db.collection('clientes');
const movimientos = db.collection('movimientos');
const calificaciones = db.collection('calificaciones');
const auditoria = db.collection('auditoria');
const credenciales = db.collection('credenciales');

async function crearIndices() {
  // Únicos: evitan correo, WhatsApp y código de referido repetidos
  await clientes.createIndex(
    { correo_h: 1 },
    { unique: true, partialFilterExpression: { correo_h: { $type: 'string' } } },
  );
  await clientes.createIndex(
    { whatsapp_h: 1 },
    { unique: true, partialFilterExpression: { whatsapp_h: { $type: 'string' } } },
  );
  await clientes.createIndex(
    { codigo_ref: 1 },
    { unique: true, partialFilterExpression: { codigo_ref: { $type: 'string' } } },
  );

  // Búsquedas y listas de clientes
  await clientes.createIndex({ rec_h: 1 });
  await clientes.createIndex({ referido_por: 1 });
  await clientes.createIndex({ nombre_norm: 1 });
  await clientes.createIndex({ fecha_registro: 1 });
  await clientes.createIndex({ ultima_visita: 1 });
  await clientes.createIndex({ ultima_visita: 1, nombre_norm: 1, _id: 1 });
  await clientes.createIndex({ calif_prom: -1, calif_n: -1, nombre_norm: 1, _id: 1 });
  await clientes.createIndex({ sedes: 1, nombre_norm: 1, _id: 1 });
  await clientes.createIndex({ primera_sede: 1, fecha_registro: 1 });
  await clientes.createIndex({ ultima_sede: 1, ultima_visita: 1 });

  // Historial, calificaciones y bitácora
  await auditoria.createIndex({ fecha: -1 });
  await movimientos.createIndex({ fecha: -1 });
  await movimientos.createIndex({ tipo: 1, fecha: -1 });
  await movimientos.createIndex({ id: 1, fecha: 1 });
  await movimientos.createIndex({ sede: 1, tipo: 1, fecha: -1 });
  await calificaciones.createIndex({ fecha: -1 });
  await calificaciones.createIndex({ sede: 1, fecha: -1 });
  await calificaciones.createIndex({ id: 1, estado: 1 });
}

module.exports = { mongo, clientes, movimientos, calificaciones, auditoria, credenciales, crearIndices };
