'use strict';
// Sedes: un PIN por sede, dónde quedó cada visita y cifras del panel por sede
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { MongoClientFalso, compartida } = require('./mongo-falso');

const PORT = 38947;
const BASE = 'http://127.0.0.1:' + PORT;
const CLAVE = 'Brasa#Lenta-7731';
const PINES = { toberin: '482917', 'san-felipe': '730194' };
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
// Campestre arranca sin PIN
Object.assign(process.env, {
  MONGODB_URI: 'mongodb://falso',
  DATA_KEY: Buffer.alloc(32, 9).toString('base64'),
  PORT: String(PORT),
  ADMIN_PASSWORD: CLAVE,
  PIN_TOBERIN: PINES.toberin,
  PIN_SAN_FELIPE: PINES['san-felipe'],
  PIN_CAMPESTRE: '',
  BI_TOKEN: 'token-de-prueba-para-bi-123456',
  SIMULACION: 'true',
  MINUTOS_ENTRE_VISITAS: '0',
  DASH_CACHE_SEG: '30',
});

let ipN = 0;
async function llamar(ruta, { body, pin } = {}) {
  const r = await fetch(BASE + ruta, {
    method: body ? 'POST' : 'GET',
    headers: {
      ...(body && { 'Content-Type': 'application/json' }),
      ...(pin && { 'x-pin': encodeURIComponent(pin) }),
      'x-forwarded-for': `203.0.113.${++ipN % 250}`,
    },
    body: body && JSON.stringify(body),
  });
  return { status: r.status, ...(await r.json().catch(() => ({}))) };
}
const desdeIp = (ip, pin) =>
  fetch(BASE + '/api/verificar-pin', { method: 'POST', headers: { 'x-pin': pin, 'x-forwarded-for': ip } }).then(
    r => r.status,
  );
const admin = ruta => llamar(ruta, { pin: CLAVE });
const sumar = (id, sede) => llamar('/api/sumar-punto', { body: { id }, pin: PINES[sede] });
const col = n => compartida.collection(n);
const DIA = 86400000;
const hoy = new Date(Date.now() - 5 * 3600000).toISOString().slice(0, 10);

const crear = (id, extra = {}) =>
  col('clientes').insertOne({
    _id: id,
    nombre: id,
    nombre_norm: id.toLowerCase(),
    correo_h: id,
    puntos: 0,
    premio_listo: false,
    canjes: 0,
    ultima_visita: null,
    fecha_registro: new Date(),
    ...extra,
  });

test.before(async () => {
  require('../server.js');
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(BASE + '/api/health')).ok) break;
    } catch {}
    await new Promise(r => setTimeout(r, 50));
  }
  // Ana empieza con 4 visitas de regalo: ninguna de sus 3 visitas da premio
  await crear('PD-ANA', { puntos: 4 });
  for (const id of ['PD-BETO', 'PD-NADIE']) await crear(id);
});
test.after(() => {
  srv?.closeAllConnections?.();
  srv?.close();
});

test('cada PIN dice su sede; el dueño entra sin sede', async () => {
  const entrar = pin => llamar('/api/verificar-pin', { body: {}, pin });
  assert.equal((await entrar(PINES.toberin)).sede, 'Sede Toberín');
  assert.equal((await entrar(PINES['san-felipe'])).sede, 'Sede San Felipe');
  assert.equal((await entrar(CLAVE)).sede, null);
  assert.equal((await entrar('905173')).status, 401);
});

test('adivinar PIN: ni muchos a la vez ni alternando con uno bueno se pasa de 10 intentos', async () => {
  const malos = Array.from({ length: 40 }, (_, i) => String(910000 + i));
  const juntos = await Promise.all(malos.map(p => desdeIp('198.51.100.1', p)));
  assert.equal(juntos.filter(s => s === 401).length, 10);
  assert.equal(juntos.filter(s => s === 429).length, 30);

  let probados = 0;
  for (const p of malos.slice(0, 15)) {
    if ((await desdeIp('198.51.100.2', p)) === 401) probados++;
    await desdeIp('198.51.100.2', PINES.toberin);
  }
  assert.equal(probados, 10);
  // Varias peticiones buenas a la vez no se bloquean
  const buenas = await Promise.all(malos.slice(0, 15).map(() => desdeIp('198.51.100.3', PINES.toberin)));
  assert.ok(buenas.every(s => s === 200));
});

test('recuperar tarjeta o contraseña: muchos intentos a la vez no evitan el límite', async () => {
  const lote = async (ruta, n, body) => {
    const r = await Promise.all(
      Array.from({ length: n }, (_, i) =>
        fetch(BASE + ruta, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-forwarded-for': '198.51.100.4' },
          body: JSON.stringify(body(i)),
        }).then(x => x.status),
      ),
    );
    return r.filter(s => s !== 429).length;
  };
  assert.equal(await lote('/api/recuperar', 30, i => ({ nombre: 'Nadie Existe', ultimos4: String(1000 + i) })), 10);
  assert.equal(
    await lote('/api/admin/recuperar', 15, i => ({ codigo: 'MALO-' + i, nueva: 'Otra#Clave-9921' })),
    5,
  );
});

test('con la contraseña del dueño no se suma ni se canjea', async () => {
  for (const ruta of ['/api/sumar-punto', '/api/canjear-premio']) {
    const r = await llamar(ruta, { body: { id: 'PD-ANA' }, pin: CLAVE });
    assert.equal(r.status, 403);
    assert.match(r.error, /PIN de la sede/);
  }
  assert.equal(col('movimientos').docs.length, 0);
});

test('PIN por sede: no se repiten, la sede es obligatoria y cambiar uno no toca los demás', async () => {
  const cambiar = (sede, nuevo) =>
    llamar('/api/admin/cambiar-pin-caja', { body: { actual: CLAVE, nuevo, sede } });
  assert.equal((await cambiar(undefined, '905173')).status, 400);
  assert.equal((await cambiar('inventada', '905173')).status, 400);
  assert.match((await cambiar('campestre', PINES.toberin)).error, /Otra sede ya usa ese PIN/);
  const sinPin = (await admin('/api/admin/seguridad')).pines;
  assert.deepEqual(
    sinPin.map(p => !!p.actualizado),
    [true, true, false],
  );
  assert.equal((await cambiar('campestre', '905173')).status, 200);
  PINES.campestre = '905173';
  for (const [i, sede] of ['toberin', 'san-felipe', 'campestre'].entries())
    assert.equal(
      (await llamar('/api/verificar-pin', { body: {}, pin: PINES[sede] })).sede,
      ['Sede Toberín', 'Sede San Felipe', 'Sede Campestre Calera'][i],
    );
});

test('la visita, la calificación y el canje quedan con la sede del PIN', async () => {
  // Ana: 1 en Toberín y 2 en San Felipe; Beto: 1 en San Felipe
  assert.equal((await sumar('PD-ANA', 'toberin')).sede, 'Sede Toberín');
  await sumar('PD-ANA', 'san-felipe');
  await sumar('PD-ANA', 'san-felipe');
  await sumar('PD-BETO', 'san-felipe');
  assert.deepEqual(
    col('movimientos').docs.map(m => m.sede),
    ['toberin', 'san-felipe', 'san-felipe', 'san-felipe'],
  );
  assert.deepEqual(
    col('calificaciones').docs.map(k => k.sede),
    ['toberin', 'san-felipe', 'san-felipe', 'san-felipe'],
  );
  const ana = await col('clientes').findOne({ _id: 'PD-ANA' });
  assert.deepEqual(
    [ana.primera_sede, ana.ultima_sede, ana.sedes],
    ['toberin', 'san-felipe', ['toberin', 'san-felipe']],
  );
  // El canje cuenta donde se entrega, no donde se ganó
  await crear('PD-PREMIO', { puntos: 3, premio_listo: true, fecha_registro: new Date(Date.now() - 90 * DIA) });
  await llamar('/api/canjear-premio', { body: { id: 'PD-PREMIO' }, pin: PINES.campestre });
  assert.equal(col('movimientos').docs.at(-1).sede, 'campestre');
});

test('VIP: su visita también queda con sede y no repite la sede en la lista', async () => {
  const vip = { vip: true, vip_visitas: 0, ultima_visita: new Date(), primera_sede: 'toberin', sedes: ['toberin'] };
  await crear('PD-VIP', { ...vip, fecha_registro: new Date(Date.now() - 90 * DIA) });
  await sumar('PD-VIP', 'campestre');
  await sumar('PD-VIP', 'campestre');
  const v = await col('clientes').findOne({ _id: 'PD-VIP' });
  assert.deepEqual([v.primera_sede, v.ultima_sede, v.sedes], ['toberin', 'campestre', ['toberin', 'campestre']]);
  assert.equal(col('movimientos').docs.filter(m => m.id === 'PD-VIP' && m.sede === 'campestre').length, 2);
});

test('un cliente de antes de las sedes no se cuenta como nuevo en la primera que visite ahora', async () => {
  await crear('PD-VIEJO', { ultima_visita: new Date(Date.now() - DIA), fecha_registro: new Date(Date.now() - 90 * DIA) });
  await sumar('PD-VIEJO', 'toberin');
  assert.equal((await col('clientes').findOne({ _id: 'PD-VIEJO' })).primera_sede, null);
});

test('resumen: General suma todo y cada sede solo lo suyo, también con caché', async () => {
  const ver = async sede => {
    const r = await admin(`/api/admin/dashboard?rango=7d&sede=${sede}`);
    return [r.total_clientes, r.periodo.registros, r.periodo.visitas, r.periodo.unicos, r.periodo.canjes];
  };
  for (let vuelta = 0; vuelta < 2; vuelta++) {
    assert.deepEqual(await ver(''), [6, 3, 7, 4, 1]);
    assert.deepEqual(await ver('toberin'), [3, 1, 2, 2, 0]); // Ana, VIP y Viejo han ido
    assert.deepEqual(await ver('san-felipe'), [2, 1, 3, 2, 0]);
    assert.deepEqual(await ver('campestre'), [1, 0, 2, 1, 1]);
  }
  assert.equal((await admin('/api/admin/dashboard?sede=inventada')).status, 400);
});

test('sin venir: aparece solo en la última sede que visitó', async () => {
  const hace40 = new Date(Date.now() - 40 * DIA);
  await crear('PD-LEJOS', { ultima_visita: hace40, ultima_sede: 'toberin', sedes: ['toberin', 'campestre'] });
  const lista = async sede =>
    (await admin(`/api/admin/dashboard?rango=todo&sede=${sede}`)).accion.inactivos.lista.map(c => c.id);
  await llamar('/api/admin/cambiar-pin-caja', { body: { actual: 'mala', nuevo: '1' } }); // cualquier POST vacía la caché
  assert.deepEqual(await lista(''), ['PD-LEJOS']);
  assert.deepEqual(await lista('toberin'), ['PD-LEJOS']);
  assert.deepEqual(await lista('campestre'), []);
  await col('clientes').deleteOne({ _id: 'PD-LEJOS' });
});

test('lista: solo quienes han ido a la sede, en los tres órdenes; el buscador mira a todos', async () => {
  const ids = async q => (await admin('/api/admin/clientes?' + q)).clientes.map(c => c.id);
  assert.deepEqual((await ids('sede=san-felipe')).sort(), ['PD-ANA', 'PD-BETO']);
  assert.deepEqual((await ids('sede=san-felipe&orden=visita')).sort(), ['PD-ANA', 'PD-BETO']);
  assert.deepEqual((await ids('sede=toberin&orden=calif')).sort(), ['PD-ANA', 'PD-VIEJO', 'PD-VIP']);
  assert.ok((await ids('')).includes('PD-NADIE'));
  assert.deepEqual(await ids('q=nadie'), ['PD-NADIE']);
});

test('lo que no tiene sede solo cuenta en General: no mueve ni una cifra de las sedes', async () => {
  await col('calificaciones').insertOne({ id: 'PD-ANA', sede: 'toberin', fecha: new Date(), estado: 'CALIFICADA', vence: new Date(), general: 5, servicio: 5, comida: 5, lugar: 5, comio: ['alitas'] });
  const RANGOS = ['7d', '30d', '12m', 'todo'];
  const fechas = ['a', 'b', 'c'].map(x => `${x}_ini=${hoy}&${x}_fin=${hoy}`).join('&');
  const foto = async sede => ({
    resumen: await Promise.all(RANGOS.map(r => admin(`/api/admin/dashboard?rango=${r}&sede=${sede}`))),
    listas: await Promise.all(
      ['nombre', 'calif', 'visita'].map(o => admin(`/api/admin/clientes?orden=${o}&sede=${sede}`)),
    ),
    comparar: await admin(`/api/admin/comparar?atajo=mes&sede=${sede}`),
  });
  const todas = async () => ({
    sedes: await Promise.all(Object.keys(PINES).map(foto)),
    entre: await admin(`/api/admin/comparar?${fechas}&sedes=${Object.keys(PINES).join(',')}`),
  });
  const vaciarCache = () => llamar('/api/no-existe', { body: {} });
  await vaciarCache();
  const antes = await todas();
  const general = await foto('');
  assert.equal(antes.sedes[0].listas[0].clientes.find(c => c.id === 'PD-ANA').general, 5);

  // Datos de antes de las sedes: hoy y hace más de un año, de clientes conocidos y de uno que nunca ha ido a una sede
  await crear('PD-ANTES', { ultima_visita: new Date(Date.now() - 45 * DIA), fecha_registro: new Date(Date.now() - 500 * DIA), puntos: 3 });
  for (const id of ['PD-ANA', 'PD-BETO', 'PD-ANTES'])
    for (const fecha of [new Date(), new Date(Date.now() - 400 * DIA)]) {
      await col('movimientos').insertOne({ _id: `sin-${id}-${+fecha}`, id, tipo: 'VISITA', fecha });
      await col('movimientos').insertOne({ _id: `sinc-${id}-${+fecha}`, id, tipo: 'CANJE', fecha });
      await col('calificaciones').insertOne({ _id: `sin-${id}-${+fecha}`, id, fecha, estado: 'CALIFICADA', vence: fecha, general: 1, servicio: 1, comida: 1, lugar: 1, comio: ['costillas'] });
    }
  await vaciarCache();
  assert.deepEqual(await todas(), antes);
  const despues = await foto('');
  assert.equal(despues.resumen[0].periodo.visitas, general.resumen[0].periodo.visitas + 3);
  assert.equal(despues.resumen[0].periodo.canjes, general.resumen[0].periodo.canjes + 3);

  for (const n of ['movimientos', 'calificaciones'])
    col(n).docs = col(n).docs.filter(d => !String(d._id).startsWith('sin'));
  await col('clientes').deleteOne({ _id: 'PD-ANTES' });
  await vaciarCache();
});

test('Power BI: cada tabla trae la sede y lo anterior va como «Sin sede»', async () => {
  await col('movimientos').insertOne({ _id: 'bi-1', id: 'PD-ANA', tipo: 'VISITA', fecha: new Date() });
  const tabla = async n => {
    const r = await fetch(`${BASE}/api/bi/${n}`, { headers: { 'x-bi-token': 'token-de-prueba-para-bi-123456' } });
    const [titulos, ...filas] = (await r.text()).replace('\uFEFF', '').trim().split('\r\n');
    return { titulos: titulos.split(','), filas };
  };
  for (const n of ['movimientos', 'calificaciones', 'platos']) assert.equal((await tabla(n)).titulos.at(-1), 'sede');
  const { filas } = await tabla('movimientos');
  assert.ok(filas.some(f => f.endsWith(',Sede Toberín')));
  assert.ok(filas.some(f => f.endsWith(',Sin sede')));
  const clientes = await tabla('clientes');
  assert.deepEqual(clientes.titulos.slice(-2), ['primera_sede', 'ultima_sede']);
  assert.ok(clientes.filas.find(f => f.startsWith('PD-NADIE')).endsWith(',Sin sede,Sin sede'));
  await col('movimientos').deleteOne({ _id: 'bi-1' });
});

test('ficha: el historial trae la sede; lo anterior a las sedes queda sin ella', async () => {
  await col('movimientos').insertOne({ id: 'PD-ANA', tipo: 'VISITA', fecha: new Date(Date.now() - 60 * DIA) });
  const r = await admin('/api/admin/cliente/PD-ANA');
  assert.deepEqual(
    r.historial.map(x => x.sede),
    ['Sede San Felipe', 'Sede San Felipe', 'Sede Toberín', null],
  );
});

test('comparar sedes: dos o tres, cada una con sus cifras', async () => {
  const f = l => l.map(x => `${x}_ini=${hoy}&${x}_fin=${hoy}`).join('&');
  const tres = await admin(`/api/admin/comparar?${f(['a', 'b', 'c'])}&sedes=toberin,san-felipe,campestre`);
  assert.deepEqual(
    [tres.a, tres.b, tres.c].map(p => [p.sede, p.visitas, p.registros, p.canjes]),
    [
      ['toberin', 2, 1, 0],
      ['san-felipe', 3, 1, 0],
      ['campestre', 2, 0, 1],
    ],
  );
  const dos = await admin(`/api/admin/comparar?${f(['a', 'b'])}&sedes=toberin,campestre`);
  assert.deepEqual([dos.a.sede, dos.b.sede, dos.c], ['toberin', 'campestre', undefined]);
  // Sin sedes marcadas sigue comparando dos fechas, en general o dentro de una sede
  const fechas = await admin(`/api/admin/comparar?${f(['a', 'b'])}`);
  assert.deepEqual([fechas.sedes, fechas.a.visitas, fechas.c], [null, 7, undefined]);
  assert.equal((await admin('/api/admin/comparar?atajo=semana&sede=san-felipe')).a.visitas, 3);
  for (const malo of ['toberin', 'toberin,toberin', 'toberin,otra', 'toberin,san-felipe,campestre,toberin'])
    assert.equal((await admin(`/api/admin/comparar?${f(['a', 'b', 'c'])}&sedes=${malo}`)).status, 400, malo);
  assert.equal(
    (await admin(`/api/admin/comparar?${f(['a', 'b'])}&sedes=toberin,san-felipe,campestre`)).status,
    400,
  );
});
