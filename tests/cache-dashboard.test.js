'use strict';
// Caché del dashboard
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { MongoClientFalso, compartida } = require('./mongo-falso');

const PORT = 38950;
const BASE = 'http://127.0.0.1:' + PORT;
const CLAVE = 'Brasa#Lenta-7731';
const PIN_CAJA = '482917';

const rutaMongo = require.resolve('mongodb');
require.cache[rutaMongo] = {
  id: rutaMongo,
  filename: rutaMongo,
  loaded: true,
  exports: { MongoClient: MongoClientFalso },
};
let srv;
const listenOrig = http.Server.prototype.listen;
http.Server.prototype.listen = function (...a) {
  srv = this;
  return listenOrig.apply(this, a);
};
Object.assign(process.env, {
  MONGODB_URI: 'mongodb://falso',
  DATA_KEY: Buffer.alloc(32, 9).toString('base64'),
  PORT: String(PORT),
  TRUST_PROXY: '1',
  ADMIN_PASSWORD: CLAVE,
  PIN_TOBERIN: PIN_CAJA,
  SIMULACION: 'true',
  DASH_CACHE_SEG: '30',
});
delete process.env.ADMIN_PIN;

let ipN = 0;
const ip = () => `203.0.113.${++ipN}`;
async function dashboard(rango = '7d') {
  const r = await fetch(`${BASE}/api/admin/dashboard?rango=${rango}`, {
    headers: { 'x-pin': encodeURIComponent(CLAVE), 'x-forwarded-for': ip() },
  });
  return { status: r.status, ...(await r.json()) };
}
const visita = id =>
  compartida.collection('movimientos').insertOne({ tipo: 'VISITA', id, fecha: new Date() });

test.before(async () => {
  require('../server.js');
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(BASE + '/api/health')).ok) return;
    } catch {}
    await new Promise(r => setTimeout(r, 50));
  }
  throw new Error('El servidor no arrancó');
});
test.after(() => {
  srv?.closeAllConnections?.();
  srv?.close();
});

test('la caché sirve el resultado guardado y se vacía al llegar un POST', async () => {
  await visita('PD-AAAAAA');
  assert.equal((await dashboard()).periodo.visitas, 1);

  // cambio directo en la base: la caché no se entera
  await visita('PD-BBBBBB');
  assert.equal((await dashboard()).periodo.visitas, 1, 'debe responder desde la caché');

  const post = await fetch(BASE + '/api/verificar-pin', {
    method: 'POST',
    headers: { 'x-pin': encodeURIComponent(PIN_CAJA), 'x-forwarded-for': ip() },
  });
  // cualquier POST descarta la caché
  assert.equal(post.status, 200);
  assert.equal((await dashboard()).periodo.visitas, 2, 'tras un POST debe recalcular');
});

test('la caché es por rango y no mezcla resultados', async () => {
  const a = await dashboard('7d');
  const b = await dashboard('30d');
  assert.equal(a.rango.ini !== b.rango.ini, true);
  assert.equal(b.rango.bucket, 'dia');
});

test('sin clave no se sirve nada, ni siquiera desde la caché', async () => {
  const r = await fetch(`${BASE}/api/admin/dashboard?rango=7d`, { headers: { 'x-forwarded-for': ip() } });
  assert.equal(r.status, 401);
});
