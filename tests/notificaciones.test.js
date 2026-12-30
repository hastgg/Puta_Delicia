'use strict';
// Envío masivo de notificaciones
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { MongoClientFalso, compartida } = require('./mongo-falso');

const PORT = 38940;
const BASE = 'http://127.0.0.1:' + PORT;
const CLAVE = 'Brasa#Lenta-7731';
const PIN = '482917';
const DATA_KEY = Buffer.alloc(32, 9).toString('base64');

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
  DATA_KEY,
  PORT: String(PORT),
  TRUST_PROXY: '1',
  ADMIN_PASSWORD: CLAVE,
  PIN_TOBERIN: PIN,
  SIMULACION: 'true',
});
delete process.env.ADMIN_PIN;
const K = require('../lib/cripto');

async function llamar(ruta, { metodo = 'GET', body, pin } = {}) {
  const r = await fetch(BASE + ruta, {
    method: metodo,
    headers: {
      ...(body && { 'Content-Type': 'application/json' }),
      ...(pin && { 'x-pin': encodeURIComponent(pin) }),
      'x-forwarded-for': '198.51.100.77',
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: r.status, ...(await r.json().catch(() => ({}))) };
}
const espera = ms => new Promise(ok => setTimeout(ok, ms));
async function hastaTerminar() {
  for (let i = 0; i < 200; i++) {
    const r = await llamar('/api/enviar-notificacion/estado', { pin: CLAVE });
    if (r.envio && r.envio.estado !== 'en_curso') return r.envio;
    await espera(25);
  }
  throw new Error('El envío no terminó');
}

test.before(async () => {
  require('../server.js');
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(BASE + '/api/health')).ok) break;
    } catch {}
    await espera(50);
  }
  K.iniciar(DATA_KEY);
  // 12 clientes que aceptan notificaciones y 3 que no
  for (let i = 0; i < 15; i++)
    compartida.collection('clientes').docs.push({
      _id: 'PD-' + String(i).padStart(6, '0'),
      nombre: `Cliente${i} Apellido`,
      acepta_notificaciones: i < 12,
      whatsapp: K.cifrar('573001112' + String(i).padStart(3, '0'), 'whatsapp'),
      correo: K.cifrar(`c${i}@correo.com`, 'correo'),
      puntos: i,
    });
});
test.after(() => {
  srv?.closeAllConnections?.();
  srv?.close();
});

test('el estado y el envío exigen la contraseña del dueño', async () => {
  assert.equal((await llamar('/api/enviar-notificacion/estado')).status, 401);
  // la caja no puede
  assert.equal(
    (await llamar('/api/enviar-notificacion', { metodo: 'POST', body: { mensaje: 'Hola' }, pin: PIN }))
      .status,
    401,
  );
  assert.equal(
    (
      await llamar('/api/enviar-notificacion', {
        metodo: 'POST',
        body: { mensaje: 'Hola', canal: 'sms' },
        pin: CLAVE,
      })
    ).status,
    400,
  );
});

test('responde 202 al instante, envía en segundo plano solo a quienes aceptaron y bloquea un segundo envío simultáneo', async () => {
  const col = compartida.collection('clientes');
  // recorrido lento: el envío sigue en curso cuando llega la segunda petición
  col.retardo = 100;
  const lineas = [];
  const logOrig = console.log;
  console.log = (...a) => {
    String(a[0]).startsWith('[SIMULADO]') ? lineas.push(a.join(' ')) : logOrig(...a);
  };
  try {
    const r = await llamar('/api/enviar-notificacion', {
      metodo: 'POST',
      body: { mensaje: 'Hola {nombre}, hay promo' },
      pin: CLAVE,
    });
    assert.equal(r.status, 202);
    // los 3 que no aceptaron quedan fuera
    assert.equal(r.destinatarios, 12);
    assert.equal(r.estado, 'en_curso');

    const otro = await llamar('/api/enviar-notificacion', {
      metodo: 'POST',
      body: { mensaje: 'Otro' },
      pin: CLAVE,
    });
    assert.equal(otro.status, 409);

    const fin = await hastaTerminar();
    assert.equal(fin.estado, 'terminado');
    assert.deepEqual([fin.procesados, fin.enviados, fin.fallidos], [12, 12, 0]);
    assert.equal(lineas.length, 12);
    assert.ok(
      lineas.every(l => l.includes('WhatsApp') && l.includes('+573')),
      'solo salen mensajes por WhatsApp',
    );
    assert.ok(!lineas.some(l => l.includes('573001112000')), 'el número nunca va completo en los logs');

    const bit = compartida.collection('auditoria').docs.map(b => b.accion);
    assert.ok(bit.includes('ENVIAR_NOTIFICACION') && bit.includes('ENVIO_TERMINADO'));
    assert.match(
      compartida.collection('auditoria').docs.find(b => b.accion === 'ENVIO_TERMINADO').detalle,
      /12 enviados, 0 fallidos de 12/,
    );
  } finally {
    console.log = logOrig;
    col.retardo = 0;
  }
});

test('pide a Mongo solo el nombre y el dato del canal (no descifra ni trae el resto del cliente)', async () => {
  await llamar('/api/enviar-notificacion', {
    metodo: 'POST',
    body: { mensaje: 'Hola', canal: 'correo', filtros: { min_puntos: 5 } },
    pin: CLAVE,
  });
  const fin = await hastaTerminar();
  assert.equal(fin.canal, 'correo');
  // puntos 5..11 y que aceptan
  assert.equal(fin.destinatarios, 7);
  assert.deepEqual(compartida.collection('clientes').ultimaProyeccion, { nombre: 1, correo: 1 });
});

test('un envío sin destinatarios termina de inmediato y un fallo suelto no frena a los demás', async () => {
  const r0 = await llamar('/api/enviar-notificacion', {
    metodo: 'POST',
    body: { mensaje: 'Hola', filtros: { min_puntos: 999 } },
    pin: CLAVE,
  });
  assert.equal(r0.status, 202);
  assert.equal(r0.destinatarios, 0);
  assert.equal((await hastaTerminar()).estado, 'terminado');

  // un cliente sin WhatsApp
  compartida.collection('clientes').docs[0].whatsapp = null;
  const errOrig = console.error;
  console.error = () => {};
  try {
    await llamar('/api/enviar-notificacion', { metodo: 'POST', body: { mensaje: 'Hola' }, pin: CLAVE });
    const fin = await hastaTerminar();
    assert.deepEqual([fin.enviados, fin.fallidos, fin.procesados], [11, 1, 12]);
  } finally {
    console.error = errOrig;
  }
});
