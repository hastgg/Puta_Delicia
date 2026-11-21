'use strict';
/**
 * Tarjeta de 10 visitas con premios en la 1, 4, 7 y 10: postre, entrada, 25% y 50%.
 * Levanta el servidor real con la base de datos SIMULADA (no toca tu MongoDB).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { BaseFalsa, MongoClientFalso, compartida } = require('./mongo-falso');
const P = require('../lib/premios');

const PORT = 38931, BASE = 'http://127.0.0.1:' + PORT;
const CLAVE = 'Brasa#Lenta-7731', PIN = '482917';

// El simulador no trae findOneAndUpdate (el servidor lo usa para sumar y canjear): le añadimos uno que entiende
// lo que usan esas dos rutas: $set / $inc y la actualización con pipeline ($add, $in, $gte).
const evaluar = (e, doc) => {
  if (typeof e === 'string' && e.startsWith('$')) return doc[e.slice(1)];
  if (Array.isArray(e)) return e.map(x => evaluar(x, doc));
  if (e && typeof e === 'object' && !(e instanceof Date)) {
    const [op, arg] = Object.entries(e)[0];
    if (op === '$add') return arg.map(x => evaluar(x, doc)).reduce((a, b) => a + b, 0);
    if (op === '$gte') { const [a, b] = arg.map(x => evaluar(x, doc)); return a >= b; }
    if (op === '$in') { const [a, lista] = arg.map(x => evaluar(x, doc)); return lista.includes(a); }
    throw new Error('Operador no soportado en el simulador: ' + op);
  }
  return e;
};
Object.getPrototypeOf(new BaseFalsa().collection('x')).findOneAndUpdate = async function (filtro, u, { returnDocument = 'before' } = {}) {
  const hallado = await this.findOne(filtro);
  if (!hallado) return null;
  const d = this.docs.find(x => x._id === hallado._id), antes = structuredClone(d);
  if (Array.isArray(u)) {
    for (const etapa of u) { const nuevo = {}; for (const [k, v] of Object.entries(etapa.$set)) nuevo[k] = evaluar(v, antes); Object.assign(d, nuevo); }
  } else {
    Object.assign(d, u.$set || {});
    for (const [k, v] of Object.entries(u.$inc || {})) d[k] = (d[k] || 0) + v;
  }
  return structuredClone(returnDocument === 'after' ? d : antes);
};

Object.getPrototypeOf(new BaseFalsa().collection('x')).updateMany = async function (filtro, u) {
  const ids = (await this.find(filtro).toArray()).map(d => d._id);
  for (const d of this.docs) if (ids.includes(d._id)) Object.assign(d, u.$set || {});
  return { matchedCount: ids.length, modifiedCount: ids.length };
};

const rutaMongo = require.resolve('mongodb');
require.cache[rutaMongo] = { id: rutaMongo, filename: rutaMongo, loaded: true, exports: { MongoClient: MongoClientFalso } };
let srv; const listenOrig = http.Server.prototype.listen;
http.Server.prototype.listen = function (...a) { srv = this; return listenOrig.apply(this, a); };
Object.assign(process.env, {
  MONGODB_URI: 'mongodb://falso', DATA_KEY: Buffer.alloc(32, 9).toString('base64'), PORT: String(PORT), TRUST_PROXY: '1',
  ADMIN_PASSWORD: CLAVE, STAFF_PIN: PIN, SIMULACION: 'true', MINUTOS_ENTRE_VISITAS: '0',
});
delete process.env.ADMIN_PIN;

async function llamar(ruta, { metodo = 'GET', body, pin } = {}) {
  const r = await fetch(BASE + ruta, {
    method: metodo,
    headers: { ...(body && { 'Content-Type': 'application/json' }), ...(pin && { 'x-pin': encodeURIComponent(pin) }), 'x-forwarded-for': '203.0.113.77' },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: r.status, ...(await r.json().catch(() => ({}))) };
}
const sumar = id => llamar('/api/sumar-punto', { metodo: 'POST', body: { id }, pin: PIN });
const canjear = id => llamar('/api/canjear-premio', { metodo: 'POST', body: { id }, pin: PIN });
const espera = ms => new Promise(r => setTimeout(r, ms));

test.before(async () => {
  require('../server.js');
  for (let i = 0; i < 100; i++) { try { if ((await fetch(BASE + '/api/health')).ok) return; } catch {} await espera(50); }
  throw new Error('El servidor no arrancó');
});
test.after(() => { srv?.closeAllConnections?.(); srv?.close(); });

test('la tarjeta es de 10 visitas y los premios están en la 1, 4, 7 y 10', () => {
  assert.equal(P.META, 10);
  assert.deepEqual(P.HITOS, [1, 4, 7, 10]);
  assert.deepEqual(P.PREMIOS.map(p => p.nombre), ['Postre', 'Entrada', '25% de descuento en la cuenta', '50% de descuento en la cuenta']);
  assert.deepEqual(P.CERCA, [3, 6, 9]);                                   // a una visita de su siguiente premio (la 0 no cuenta)
  assert.equal(P.premioPendiente({ puntos: 4, premio_listo: false }), null);
  assert.equal(P.premioPendiente({ puntos: 4, premio_listo: true }).nombre, 'Entrada');
  assert.equal(P.premioPendiente({ puntos: 8, premio_listo: true }).nombre, 'Cortesía');   // una cortesía de la tarjeta de 8 se respeta
});

let id;
test('recorrido completo: postre, entrada, 25%, 50% y el cliente pasa a VIP Gold', async () => {
  const reg = await llamar('/api/registro', { metodo: 'POST', body: { nombre: 'Harold Garcia', correo: 'harold@example.com', whatsapp: '3001234567', acepta_terminos: true } });
  assert.equal(reg.status, 201); id = reg.cliente.id;

  assert.equal((await llamar('/api/sumar-punto', { metodo: 'POST', body: { id } })).status, 401);   // sin PIN no se suma
  const nuevo = await llamar('/api/cliente/' + id);
  assert.equal(nuevo.cliente.meta, 10); assert.equal(nuevo.cliente.premios.length, 4); assert.equal(nuevo.cliente.premio, null);
  // Premio «incógnito»: el cliente sabe en qué visitas hay premio, pero no cuál (ni al registrarse ni al consultar su tarjeta)
  assert.deepEqual(nuevo.cliente.premios, [{ visita: 1 }, { visita: 4 }, { visita: 7 }, { visita: 10 }]);
  for (const respuesta of [reg, nuevo]) assert.ok(!/postre|entrada|descuento/i.test(JSON.stringify(respuesta)), 'no debe revelar los premios por adelantado');

  const premios = { 1: ['Postre', '¡Tu postre está listo! Muéstralo en caja.'], 4: ['Entrada', '¡Tu entrada está lista! Muéstrala en caja.'],
    7: ['25% de descuento en la cuenta', '¡Tienes 25% de descuento en tu cuenta! Muéstralo en caja.'], 10: ['50% de descuento en la cuenta', '¡Tienes 50% de descuento en tu cuenta! Muéstralo en caja.'] };

  for (let visita = 1; visita <= 10; visita++) {
    const r = await sumar(id);
    assert.equal(r.status, 200, `visita ${visita}`);
    assert.equal(r.cliente.puntos, visita);
    if (!premios[visita]) { assert.equal(r.premio_listo, false, `la visita ${visita} no da premio`); continue; }

    const [nombre, aviso] = premios[visita];
    assert.equal(r.premio_listo, true, `la visita ${visita} sí da premio`);
    assert.equal(r.cliente.premio.nombre, nombre);
    assert.equal((await llamar('/api/cliente/' + id)).cliente.premio.aviso, aviso);              // lo que ve el cliente en su tarjeta

    const bloqueo = await sumar(id);                                                              // con el premio sin entregar no se sigue sumando
    assert.equal(bloqueo.status, 409); assert.match(bloqueo.error, /c[aá]njealo/i);

    const c = await canjear(id);
    assert.equal(c.status, 200); assert.equal(c.premio, nombre);
    assert.equal(c.cliente.premio_listo, false);
    assert.equal(!!c.vip_nuevo, visita === 10);
    assert.equal(!!c.cliente.vip, visita === 10, 'solo el canje de la visita 10 vuelve al cliente VIP Gold');
    assert.equal(c.cliente.puntos, visita, 'el contador de sellos ya no se reinicia');
    assert.equal((await canjear(id)).status, 409);                                                // no se entrega dos veces
    if (visita === 10) await espera(10);                                                          // la visita siguiente cae en milisegundos distintos al canje
  }

  // VIP Gold: ya no hay premios ni canjes; cada visita suma al torito (que crece) y se le aplica el 15%
  assert.equal((await canjear(id)).status, 409);
  let antes = 0;
  for (let n = 1; n <= 30; n++) {
    const v = await sumar(id);
    assert.equal(v.status, 200); assert.equal(v.premio_listo, false);
    assert.equal(v.cliente.puntos, 10, 'los sellos no se mueven'); assert.equal(v.cliente.vip.visitas, n); assert.equal(v.cliente.vip.descuento, 15);
    assert.ok(v.cliente.vip.escala > antes || v.cliente.vip.escala === 1, 'el torito crece con cada visita'); antes = v.cliente.vip.escala;
    assert.equal((await canjear(id)).status, 409, 'el VIP no tiene canjes');
  }
  assert.equal((await llamar('/api/cliente/' + id)).cliente.vip.sombrero, true);
  assert.equal(antes, 1); assert.equal((await llamar('/api/cliente/' + id)).cliente.vip.etapa, 'El Putas de Putas');

  const cliente = (await llamar('/api/cliente/' + id, { pin: PIN })).cliente;
  assert.equal(cliente.canjes, 4);
  const canjes = compartida.collection('movimientos').docs.filter(m => m.id === id && m.tipo === 'CANJE');
  assert.deepEqual(canjes.map(m => m.puntos), [1, 4, 7, 10]);                                     // el de la visita 10 cerró la tarjeta
  assert.deepEqual(canjes.map(m => m.detalle), ['Postre', 'Entrada', '25% de descuento en la cuenta', '50% de descuento en la cuenta · Pasa a VIP Gold'].map(n => 'Premio entregado: ' + n));
});

test('la ficha del dueño: solo el canje de la visita 10 cierra la tarjeta (los otros no la parten)', async () => {
  const f = await llamar('/api/admin/cliente/' + id, { pin: CLAVE });
  assert.equal(f.status, 200);
  assert.equal(f.tarjeta.meta, 10);
  assert.equal(f.tarjeta.tarjetas_completas, 1);          // la de las 10 visitas
  assert.equal(f.tarjeta.actual, 0);                      // y como es VIP Gold, sus visitas nuevas ya no llenan otra tarjeta
  assert.equal(f.cliente.vip.visitas, 30);
  assert.equal(f.canjes.length, 4);                       // los 4 premios entregados aparecen en su historial
});

test('«a una visita de su siguiente premio»: solo quien lleva 3, 6 o 9 y no tiene un premio sin entregar', async () => {
  const cl = compartida.collection('clientes'), base = { canjes: 0, ultima_visita: new Date(), fecha_registro: new Date() };
  for (const [pid, puntos, listo] of [['PD-CERCA3', 3, false], ['PD-CERCA6', 6, false], ['PD-CERCA9', 9, false],
    ['PD-NADA00', 0, false], ['PD-NADA04', 4, true], ['PD-NADA07', 7, true], ['PD-NADA08', 8, false], ['PD-NADA10', 10, true], ['PD-NADA05', 5, false]])
    await cl.insertOne({ _id: pid, nombre: pid, puntos, premio_listo: listo, ...base });
  const r = await llamar('/api/admin/dashboard?rango=7d', { pin: CLAVE });
  assert.equal(r.accion.meta, 10);
  assert.deepEqual(r.accion.cerca.lista.map(c => c.id).sort(), ['PD-CERCA3', 'PD-CERCA6', 'PD-CERCA9']);
  assert.equal(r.accion.cerca.total, 3);
});

test('calificar: «¿qué comiste?» guarda solo platos válidos, sin repetir, y el dueño ve el conteo', async () => {
  const r = await llamar('/api/calificar', { metodo: 'POST', body: { id, servicio: 5, comida: 4, lugar: 5, comio: ['brisket', 'pork_ribs', 'pizza', 'brisket'], comentario: 'Rico' } });
  assert.equal(r.status, 200);
  const k = compartida.collection('calificaciones').docs.find(x => x.id === id && x.estado === 'CALIFICADA');
  assert.deepEqual(k.comio, ['brisket', 'pork_ribs']);
  const f = await llamar('/api/admin/cliente/' + id, { pin: CLAVE });
  assert.deepEqual(f.calif.platos, { brisket: 1, pork_ribs: 1 });
  assert.deepEqual(f.calif.comentarios[0].comio, ['brisket', 'pork_ribs']);
  assert.deepEqual(f.comidas.map(m => m.comio), [['brisket', 'pork_ribs']]);       // lo que ve el dueño en la ficha del cliente
});

test('referidos: código propio, registro por enlace, código manual, reglas y Excel', async () => {
  const reg = (nombre, correo, tel, extra = {}) => llamar('/api/registro', { metodo: 'POST', body: { nombre, correo, whatsapp: tel, acepta_terminos: true, ...extra } });
  const a = (await reg('Ana Torres', 'ana@example.com', '3011111111')).cliente.id;
  const cardA = (await llamar('/api/cliente/' + a)).cliente;
  const codA = cardA.ref.codigo;
  assert.match(codA, /^REF-[A-Z2-9]{6}$/); assert.notEqual(codA, a, 'el código de referido no es el de la tarjeta');
  assert.equal(cardA.ref.referido_por, null); assert.equal(cardA.ref.referidos, 0);

  // B llega por el enlace: queda guardado quién lo refirió
  const b = (await reg('Beto Ruiz', 'beto@example.com', '3022222222', { ref: codA.toLowerCase() })).cliente.id;
  const cardB = (await llamar('/api/cliente/' + b)).cliente;
  assert.equal(cardB.ref.referido_por.nombre, 'Ana');
  assert.ok(!JSON.stringify(cardB).includes(a), 'el cliente no ve el código de tarjeta de quien lo refirió');
  // Un código que no existe no impide registrarse
  const x = await reg('Xiomara Paz', 'xio@example.com', '3055555555', { ref: 'REF-ZZZZZZ' });
  assert.equal(x.status, 201); assert.equal((await llamar('/api/cliente/' + x.cliente.id)).cliente.ref.referido_por, null);

  // C pone el código a mano; solo una vez
  const c = (await reg('Carla Mejia', 'carla@example.com', '3033333333')).cliente.id;
  assert.equal((await llamar('/api/referido', { metodo: 'POST', body: { id: c, codigo: 'REF-ZZZZZZ' } })).status, 404);
  assert.equal((await llamar('/api/referido', { metodo: 'POST', body: { id: c, codigo: (await llamar('/api/cliente/' + c)).cliente.ref.codigo } })).status, 400, 'no vale el propio');
  const ok = await llamar('/api/referido', { metodo: 'POST', body: { id: c, codigo: codA } });
  assert.equal(ok.status, 200); assert.equal(ok.ref.referido_por.nombre, 'Ana');
  assert.equal((await llamar('/api/referido', { metodo: 'POST', body: { id: c, codigo: codA } })).status, 409, 'solo una vez');
  // Ana no puede ser referida por quien ella misma refirió
  const codB = cardB.ref.codigo;
  assert.equal((await llamar('/api/referido', { metodo: 'POST', body: { id: a, codigo: codB } })).status, 409);

  // Compartir: cada toque se cuenta
  assert.equal((await llamar('/api/compartir', { metodo: 'POST', body: { id: a } })).compartidos, 1);
  assert.equal((await llamar('/api/compartir', { metodo: 'POST', body: { id: a } })).compartidos, 2);
  assert.equal((await llamar('/api/compartir', { metodo: 'POST', body: { id: 'PD-NOEXISTE' } })).status, 404);
  const cardA2 = (await llamar('/api/cliente/' + a)).cliente;
  assert.equal(cardA2.ref.compartidos, 2); assert.equal(cardA2.ref.referidos, 2);

  // El dueño ve quién refirió a quién
  const f = await llamar('/api/admin/cliente/' + a, { pin: CLAVE });
  assert.deepEqual(f.referidos.lista.map(m => m.nombre).sort(), ['Beto Ruiz', 'Carla Mejia']);
  assert.deepEqual(f.referidos.lista.map(m => m.via).sort(), ['codigo', 'link']);
  assert.equal(f.referidos.compartidos, 2);
  const fb = await llamar('/api/admin/cliente/' + b, { pin: CLAVE });
  assert.equal(fb.referidos.por.nombre, 'Ana Torres');

  // Excel (enmascarado y completo): hoja «Referidos» y columnas nuevas en «Clientes»
  const ExcelJS = require('exceljs');
  const r = await fetch(BASE + '/api/descargar-excel', { headers: { 'x-pin': encodeURIComponent(CLAVE), 'x-forwarded-for': '203.0.113.77' } });
  assert.equal(r.status, 200);
  const wb = new ExcelJS.Workbook(); await wb.xlsx.load(Buffer.from(await r.arrayBuffer()));
  const hojaR = wb.getWorksheet('Referidos');
  assert.ok(hojaR, 'existe la hoja Referidos');
  assert.equal(hojaR.rowCount - 1, 2);                                                    // dos personas referidas
  const clientesXl = wb.getWorksheet('Clientes'), cab = clientesXl.getRow(1).values;
  for (const t of ['Código de referido', 'Veces que compartió', 'Referido por (ID)', 'Referido por (nombre)', 'Personas que refirió']) assert.ok(cab.includes(t), t);
  const colComp = cab.indexOf('Veces que compartió'), colRef = cab.indexOf('Personas que refirió');
  const filaAna = clientesXl.getRows(2, clientesXl.rowCount - 1).find(fila => fila.getCell(colRef).value === 2);
  assert.equal(filaAna.getCell(colComp).value, 2);
  const mov = compartida.collection('movimientos').docs;
  assert.equal(mov.filter(m => m.id === a && m.tipo === 'COMPARTIR').length, 2);
  assert.equal(mov.filter(m => m.tipo === 'REFERIDO').length, 2);
});
