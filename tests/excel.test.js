'use strict';
// Descarga del Excel
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const ExcelJS = require('exceljs');
const { MongoClientFalso, compartida } = require('./mongo-falso');

const PORT = 38941;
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
const WHATS = i => '57300111' + String(i).padStart(4, '0');

test.before(async () => {
  require('../server.js');
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(BASE + '/api/health')).ok) break;
    } catch {}
    await new Promise(r => setTimeout(r, 50));
  }
  K.iniciar(DATA_KEY);
  const base = Date.parse('2026-10-01T15:00:00Z');
  for (let i = 0; i < 12; i++)
    compartida.collection('clientes').docs.push({
      _id: 'PD-' + String(i).padStart(6, '0'),
      nombre: `Cliente${i} Apellido${i}`,
      acepta_notificaciones: true,
      puntos: i % 10,
      canjes: 0,
      whatsapp: K.cifrar(WHATS(i), 'whatsapp'),
      correo: K.cifrar(`c${i}@correo.com`, 'correo'),
      fecha_nacimiento: K.cifrar('1990-05-10', 'fecha_nacimiento'),
      fecha_registro: new Date(base + i * 86400000),
      ultima_visita: null,
      compartidos: i === 0 ? 3 : 0,
      ...(i === 5 || i === 6
        ? { referido_por: 'PD-000000', fecha_referido: new Date(base + i * 3600000), referido_via: 'link' }
        : {}),
      // quien lo refirió ya no existe
      ...(i === 7 ? { referido_por: 'PD-BORRADO', referido_via: 'codigo' } : {}),
    });
  for (let i = 0; i < 20; i++)
    compartida.collection('movimientos').docs.push({
      fecha: new Date(base + i * 3600000),
      id: 'PD-' + String(i % 12).padStart(6, '0'),
      nombre: 'Cliente' + (i % 12),
      tipo: 'VISITA',
      puntos: 1,
      detalle: '',
    });
  const est = ['CALIFICADA', 'NO_CALIFICO', 'PENDIENTE'];
  for (let i = 0; i < 6; i++)
    compartida.collection('calificaciones').docs.push({
      fecha: new Date(base + i * 3600000),
      id: 'PD-' + String(i).padStart(6, '0'),
      nombre: 'Cliente' + i,
      estado: est[i % 3],
      vence: new Date(Date.now() + 3600000),
      general: 4,
      servicio: 4,
      comida: 5,
      lugar: 3,
      comentario: 'Muy rico',
      comio: [],
    });
});
test.after(() => {
  srv?.closeAllConnections?.();
  srv?.close();
});

async function descargar() {
  const r = await fetch(BASE + '/api/descargar-excel', {
    headers: { 'x-pin': encodeURIComponent(CLAVE), 'x-forwarded-for': '198.51.100.88' },
  });
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(Buffer.from(await r.arrayBuffer()));
  return { r, wb };
}

test('el Excel sale en streaming con las 4 hojas, encabezado con estilo, filtro y fila congelada', async () => {
  const { r, wb } = await descargar();
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-type'), /spreadsheetml\.sheet/);
  assert.match(r.headers.get('content-disposition'), /clientes_putadelicia\.xlsx/);
  assert.deepEqual(
    wb.worksheets.map(w => w.name),
    ['Clientes', 'Referidos', 'Movimientos', 'Calificación y comentarios'],
  );
  assert.deepEqual(
    wb.worksheets.map(w => w.rowCount - 1),
    [12, 3, 20, 6],
  );
  for (const w of wb.worksheets) {
    assert.equal(w.views[0].ySplit, 1, w.name + ': fila congelada');
    assert.match(w.autoFilter, /^A1:[A-Z]1$/, w.name + ': filtro');
    assert.equal(w.getRow(1).getCell(1).font.bold, true, w.name + ': encabezado en negrita');
    assert.equal(w.getRow(1).getCell(1).fill.fgColor.argb, 'FFE62E2D');
  }
});

test('enmascarado: ningún WhatsApp ni correo completo; referidos y «cliente eliminado» correctos', async () => {
  const { wb } = await descargar();
  const todo = JSON.stringify(wb.worksheets.map(w => w.getSheetValues()));
  assert.ok(!todo.includes(WHATS(3)) && !todo.includes('c3@correo.com'), 'no debe salir contacto completo');
  const cl = wb.getWorksheet('Clientes');
  const cab = cl.getRow(1).values;
  const cRef = cab.indexOf('Personas que refirió');
  const cNom = cab.indexOf('Referido por (nombre)');
  const filas = cl.getRows(2, 12);
  // el cliente 0 refirió a 2 personas
  assert.equal(filas.find(f => f.getCell(cRef).value === 2) && 1, 1);
  // el referidor aparece enmascarado
  assert.ok(filas.some(f => f.getCell(cNom).value === 'C*** A***'));
  // el referidor borrado
  assert.ok(filas.some(f => f.getCell(cNom).value === '(cliente eliminado)'));
  const calif = wb.getWorksheet('Calificación y comentarios');
  assert.deepEqual(
    [2, 3, 4, 5, 6, 7].map(n => calif.getRow(n).getCell(4).value),
    ['Calificó', 'No calificó', 'Pendiente', 'Calificó', 'No calificó', 'Pendiente'],
  );
  // «No calificó» en rojo
  assert.equal(calif.getRow(3).getCell(4).font.color.argb, 'FFB91C1C');
});
