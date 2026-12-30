'use strict';
// Lista de clientes: orden, páginas y promedios
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { MongoClientFalso, compartida } = require('./mongo-falso');
const PM = require('../lib/promedios');

const PORT = 38942;
const BASE = 'http://127.0.0.1:' + PORT;
const CLAVE = 'Brasa#Lenta-7731';
const PIN = '482917';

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
  PIN_TOBERIN: PIN,
  SIMULACION: 'true',
  MINUTOS_ENTRE_VISITAS: '0',
});
delete process.env.ADMIN_PIN;

async function llamar(ruta, { metodo = 'GET', body, pin } = {}) {
  const r = await fetch(BASE + ruta, {
    method: metodo,
    headers: {
      ...(body && { 'Content-Type': 'application/json' }),
      ...(pin && { 'x-pin': encodeURIComponent(pin) }),
      'x-forwarded-for': '198.51.100.99',
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: r.status, ...(await r.json().catch(() => ({}))) };
}
const espera = ms => new Promise(r => setTimeout(r, ms));
const lista = (orden, pag = 1) => llamar(`/api/admin/clientes?orden=${orden}&pag=${pag}`, { pin: CLAVE });
const nombres = r => r.clientes.map(c => c.nombre);
const clientesDb = () => compartida.collection('clientes');

test.before(async () => {
  require('../server.js');
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(BASE + '/api/health')).ok) return;
    } catch {}
    await espera(50);
  }
  throw new Error('El servidor no arrancó');
});
test.after(() => {
  srv?.closeAllConnections?.();
  srv?.close();
});

test('al calificar se mantiene el promedio del cliente y la lista se ordena por nombre, calificación y última visita', async () => {
  const ids = {};
  for (const [n, correo, tel] of [
    ['Ana Torres', 'ana@x.com', '3001110001'],
    ['Beto Ruiz', 'beto@x.com', '3001110002'],
    ['Carla Mejia', 'carla@x.com', '3001110003'],
    ['Dani Lopez', 'dani@x.com', '3001110004'],
  ]) {
    const r = await llamar('/api/registro', {
      metodo: 'POST',
      body: { nombre: n, correo, whatsapp: tel, acepta_terminos: true },
    });
    assert.equal(r.status, 201);
    ids[n.split(' ')[0]] = r.cliente.id;
  }
  const visitaYCalifica = async (nombre, estrellas) => {
    assert.equal(
      (await llamar('/api/sumar-punto', { metodo: 'POST', body: { id: ids[nombre] }, pin: PIN })).status,
      200,
    );
    assert.equal(
      (
        await llamar('/api/calificar', {
          metodo: 'POST',
          body: { id: ids[nombre], servicio: estrellas, comida: estrellas, lugar: estrellas },
        })
      ).status,
      200,
    );
    // que cada visita tenga una fecha distinta
    await espera(8);
  };
  // visita más antigua
  await visitaYCalifica('Carla', 4);
  await visitaYCalifica('Ana', 5);
  // visita más reciente; Dani nunca viene
  await visitaYCalifica('Beto', 3);

  const ana = () => clientesDb().docs.find(c => c._id === ids.Ana);
  assert.deepEqual([ana().calif_n, ana().calif_suma10, ana().calif_prom], [1, 50, 5]);
  // la 1.ª visita da premio: se entrega para poder sumar otra
  assert.equal(
    (await llamar('/api/canjear-premio', { metodo: 'POST', body: { id: ids.Ana }, pin: PIN })).status,
    200,
  );
  // segunda calificación de Ana: promedio 4.5
  await visitaYCalifica('Ana', 4);
  assert.deepEqual([ana().calif_n, ana().calif_suma10, ana().calif_prom], [2, 90, 4.5]);
  // sin calificaciones: sin dato
  assert.equal(clientesDb().docs.find(c => c._id === ids.Dani).calif_n, undefined);

  assert.deepEqual(nombres(await lista('nombre')), ['Ana Torres', 'Beto Ruiz', 'Carla Mejia', 'Dani Lopez']);
  const calif = await lista('calif');
  // 4.5, 4, 3 y sin calificar al final
  assert.deepEqual(nombres(calif), ['Ana Torres', 'Carla Mejia', 'Beto Ruiz', 'Dani Lopez']);
  assert.deepEqual(
    calif.clientes.map(c => [c.general, c.n]),
    [
      [4.5, 2],
      [4, 1],
      [3, 1],
      [null, 0],
    ],
  );
  // quien lleva más sin venir primero; Dani nunca vino
  assert.deepEqual(nombres(await lista('visita')), ['Carla Mejia', 'Beto Ruiz', 'Ana Torres', 'Dani Lopez']);
  assert.equal((await lista('visita')).clientes.at(-1).dias, null);
  // orden desconocido = por nombre
  assert.deepEqual(nombres(await lista('cualquier-cosa')), [
    'Ana Torres',
    'Beto Ruiz',
    'Carla Mejia',
    'Dani Lopez',
  ]);
  // solo el dueño
  assert.equal((await llamar('/api/admin/clientes?orden=calif')).status, 401);
});

test('paginación: por visita la página puede cruzar del grupo «con visita» al de «nunca han venido»', async () => {
  clientesDb().docs.length = 0;
  const base = Date.parse('2026-01-01T15:00:00Z');
  const n2 = i => String(i).padStart(2, '0');
  for (let i = 0; i < 25; i++)
    clientesDb().docs.push({
      _id: 'PD-S' + n2(i),
      nombre: 'Cliente ' + n2(i),
      nombre_norm: 'cliente ' + n2(i),
      // los «nunca»: unos con null y otros sin el campo
      ...(i < 12 ? { ultima_visita: new Date(base + i * 86400000) } : i % 2 ? { ultima_visita: null } : {}),
      ...({
        3: { calif_prom: 4, calif_n: 1 },
        7: { calif_prom: 5, calif_n: 1 },
        20: { calif_prom: 4, calif_n: 3 },
      }[i] || {}),
    });
  const ids = r => r.clientes.map(c => c.id);
  const S = (a, b) => Array.from({ length: b - a + 1 }, (_, k) => 'PD-S' + n2(a + k));

  const v1 = await lista('visita', 1);
  const v2 = await lista('visita', 2);
  const v3 = await lista('visita', 3);
  assert.deepEqual([v1.total, v1.paginas], [25, 3]);
  assert.deepEqual(ids(v1), S(0, 9));
  // 2 con visita + 8 que nunca han venido
  assert.deepEqual(ids(v2), [...S(10, 11), ...S(12, 19)]);
  assert.deepEqual(ids(v3), S(20, 24));

  const c1 = await lista('calif', 1);
  // 5; 4 con 3 calif.; 4 con 1; luego por nombre
  assert.deepEqual(ids(c1), [
    'PD-S07',
    'PD-S20',
    'PD-S03',
    'PD-S00',
    'PD-S01',
    'PD-S02',
    'PD-S04',
    'PD-S05',
    'PD-S06',
    'PD-S08',
  ]);
  assert.equal((await lista('nombre', 3)).clientes.at(-1).id, 'PD-S24');
});

test('recalcular repara los promedios y el arranque los rellena solo la primera vez', async () => {
  clientesDb().docs.length = 0;
  compartida.collection('calificaciones').docs.length = 0;
  for (const id of ['A', 'B', 'C'])
    clientesDb().docs.push({ _id: id, nombre: id, nombre_norm: id.toLowerCase() });
  const cal = compartida.collection('calificaciones').docs;
  cal.push(
    { id: 'A', estado: 'CALIFICADA', general: 4.3 },
    { id: 'A', estado: 'CALIFICADA', general: 3.7 },
    { id: 'B', estado: 'CALIFICADA', general: 2 },
    // pendientes/sin nota no cuentan; el cliente borrado se ignora
    { id: 'B', estado: 'PENDIENTE' },
    { id: 'C', estado: 'NO_CALIFICO' },
    { id: 'FANTASMA', estado: 'CALIFICADA', general: 5 },
  );
  const col = compartida.collection('clientes');
  const cc = compartida.collection('calificaciones');

  // primera vez: lo rellena (A, B y el fantasma sin cliente)
  assert.deepEqual(await PM.rellenarSiHaceFalta(col, cc), { clientes: 3 });
  const por = id => clientesDb().docs.find(c => c._id === id);
  // (4.3 + 3.7) / 2, sin errores de decimales
  assert.deepEqual([por('A').calif_n, por('A').calif_suma10, por('A').calif_prom], [2, 80, 4]);
  assert.deepEqual([por('B').calif_n, por('B').calif_prom], [1, 2]);
  assert.equal(por('C').calif_n, undefined);
  // segunda vez: ya está, no hace nada
  assert.equal(await PM.rellenarSiHaceFalta(col, cc), null);

  // descuadre a propósito
  por('A').calif_prom = 1;
  por('B').calif_n = 99;
  por('C').calif_n = 5;
  por('C').calif_prom = 5;
  await PM.recalcular(col, cc);
  assert.deepEqual(
    [por('A').calif_prom, por('B').calif_n, por('C').calif_n, por('C').calif_prom],
    [4, 1, 0, null],
  );
});
