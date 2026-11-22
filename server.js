'use strict';
/**
 * Puta Delicia BBQ House — Backend de fidelización
 * Express + MongoDB Atlas. Panel de administración (dashboard) y Excel generado al momento para el dueño.
 */
// dotenvx lee el .env normal o cifrado (la llave del cifrado está en .env.keys o en la variable DOTENV_PRIVATE_KEY)
try { require('@dotenvx/dotenvx').config({ quiet: true }); } catch { require('dotenv').config(); }
if (String(process.env.MONGODB_URI || '').startsWith('encrypted:')) {
  console.error('❌ Tu .env está cifrado pero falta dotenvx o su llave. Corre «npm install» y verifica que exista el archivo .env.keys (o la variable DOTENV_PRIVATE_KEY).');
  process.exit(1);
}
const express = require('express');
const cors = require('cors');
const compression = require('compression');
const ExcelJS = require('exceljs');
const { MongoClient } = require('mongodb');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const E = require('./lib/estadisticas');
const K = require('./lib/cripto');
const L = require('./lib/limite');
const C = require('./lib/credenciales');
const P = require('./lib/premios');
const PL = require('./lib/platos');
const BI = require('./lib/bi');

/* ================= Configuración ================= */
const PORT = process.env.PORT || 3000;
// Las claves (contraseña del dueño y PIN de caja) viven con hash en la base de datos (colección «credenciales»).
// Estas dos variables del .env solo se usan la PRIMERA vez para sembrarlas; después puedes borrarlas del .env.
const SEMILLA_ADMIN = process.env.ADMIN_PASSWORD || process.env.ADMIN_PIN || '';   // ADMIN_PIN = nombre antiguo
const SEMILLA_CAJA = process.env.STAFF_PIN || '';
const META = P.META;                                      // visitas de la tarjeta completa; los premios y en qué visita se ganan: lib/premios.js
const MIN_ENTRE_VISITAS = Number(process.env.MINUTOS_ENTRE_VISITAS || 0);
const SIMULACION = process.env.SIMULACION !== 'false';
const MONGODB_URI = process.env.MONGODB_URI;
const MONGODB_DB = process.env.MONGODB_DB || 'putadelicia';
const TZ = 'America/Bogota';
// Peso de cada aspecto en la calificación general (ponderación). Con pesos iguales es el promedio simple.
// Para dar más importancia a algo, cambia los números (ej.: comida: 3, servicio: 2, lugar: 1).
// Tiempo que tiene el cliente para calificar después de que caja suma su visita. Pasado ese tiempo
// la calificación ya no es válida y en el Excel aparece "No calificó". Cambia con CALIFICACION_MINUTOS en .env.
const MIN_PARA_CALIFICAR = Number(process.env.CALIFICACION_MINUTOS || 60);
const PESOS = { servicio: 1, comida: 1, lugar: 1 };

const PRODUCCION = process.env.NODE_ENV === 'production';

if (!MONGODB_URI) { console.error('❌ Falta MONGODB_URI en el archivo .env (o en las variables de entorno).'); process.exit(1); }
try { K.iniciar(process.env.DATA_KEY); }
catch (e) { console.error('❌ ' + e.message + '\n   (Esta clave cifra los datos personales de los clientes; guárdala en .env y en un lugar seguro.)'); process.exit(1); }
if (PRODUCCION && (!process.env.CORS_ORIGIN || process.env.CORS_ORIGIN === '*'))
  console.warn('⚠️  CORS_ORIGIN está abierto (*). En producción pon la URL de tu sitio.');

let clientes, movimientos, calificaciones, auditoria, credenciales;   // colecciones de MongoDB (se asignan al conectar)

/* ================= Utilidades ================= */
const fmt = d => (d ? new Date(d).toLocaleString('sv-SE', { timeZone: TZ }) : ''); // 2026-11-15 14:30:00
// Código de referido: es DISTINTO del código de la tarjeta (ese identifica al cliente en caja y no se comparte). Sin letras confusas (0/O, 1/I).
const ALFABETO_REF = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const nuevoCodigoRef = () => 'REF-' + Array.from(crypto.randomBytes(6), b => ALFABETO_REF[b % ALFABETO_REF.length]).join('');
const nuevoId = () => 'PD-' + crypto.randomBytes(3).toString('hex').toUpperCase();
const sinTildes = t => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
const escaparRegex = t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// Deja solo dígitos; un celular colombiano de 10 dígitos recibe el prefijo 57 (formato WhatsApp)
const normWhats = raw => {
  let d = String(raw || '').replace(/\D/g, '');
  if (d.length === 10 && d.startsWith('3')) d = '57' + d;
  return d.length >= 10 && d.length <= 15 ? d : null;
};
// Fecha de nacimiento "AAAA-MM-DD" (opcional). Devuelve { ok, valor }
function parseNacimiento(raw) {
  const s = String(raw || '').trim();
  if (!s) return { ok: true, valor: null };
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return { ok: false };
  const y = +m[1], mo = +m[2], d = +m[3];
  const f = new Date(Date.UTC(y, mo - 1, d)), hoy = new Date();
  const real = f.getUTCFullYear() === y && f.getUTCMonth() === mo - 1 && f.getUTCDate() === d;
  if (!real || f > hoy || y < hoy.getUTCFullYear() - 110) return { ok: false };
  return { ok: true, valor: s };
}
/* --- Datos personales cifrados: WhatsApp, correo y fecha de nacimiento nunca se guardan en claro --- */
// Campos que se guardan en la base: el dato cifrado + un hash (blind index) para buscar y evitar repetidos
const sensibles = ({ whatsapp, correo, nacimiento, nombre_norm }) => ({
  whatsapp: K.cifrar(whatsapp, 'whatsapp'), whatsapp_h: K.hash('whatsapp', whatsapp),
  correo: K.cifrar(correo, 'correo'), correo_h: K.hash('correo', correo),
  fecha_nacimiento: K.cifrar(nacimiento, 'fecha_nacimiento'),
  cumple_md: K.cifrar(nacimiento ? nacimiento.slice(5) : null, 'cumple_md'),
  rec_h: K.hash('rec', nombre_norm + '|' + whatsapp.slice(-4)),      // para «Recupera tu tarjeta»: nombre + últimos 4 dígitos
});
// Documento con los datos personales ya descifrados (solo para caja, dueño y envíos)
const abrir = c => ({
  ...c, whatsapp: K.descifrar(c.whatsapp, 'whatsapp'), correo: K.descifrar(c.correo, 'correo'),
  fecha_nacimiento: K.descifrar(c.fecha_nacimiento, 'fecha_nacimiento'),
});

// Filtro de búsqueda por código, correo, WhatsApp o nombre (el correo y el WhatsApp se buscan por su hash)
function filtroBusqueda(q) {
  const w = normWhats(q);
  const or = [{ _id: q.toUpperCase() }, { nombre_norm: { $regex: escaparRegex(sinTildes(q)) } }];
  if (/^\S+@\S+\.\S+$/.test(q)) or.push({ correo_h: K.hash('correo', q.toLowerCase()) });
  if (w) or.push({ whatsapp_h: K.hash('whatsapp', w) });
  return { $or: or };
}
const maskWhats = w => (w && w.length > 5 ? w.slice(0, 3) + '*'.repeat(w.length - 5) + w.slice(-2) : w || '');
const maskCorreo = c => { const [u, d] = String(c || '').split('@'); return d ? u[0] + '***@' + d : ''; };
const maskNombre = n => String(n || '').split(' ').filter(Boolean).map(p => p[0] + '***').join(' ');   // "J*** P***"
const maskNac = n => (n ? '****-**-**' : '');

// ocultarPremios = true cuando la respuesta va al cliente (no al personal ni al dueño): así no ve qué premio le espera en cada visita
const completo = (c, ocultarPremios = false) => {
  const a = abrir(c);
  return {
    id: a._id, nombre: a.nombre, whatsapp: a.whatsapp, correo: a.correo,
    acepta_notificaciones: a.acepta_notificaciones, puntos: a.puntos, premio_listo: a.premio_listo,
    canjes: a.canjes, fecha_nacimiento: a.fecha_nacimiento ?? null, fecha_registro: a.fecha_registro, ultima_visita: a.ultima_visita, meta: META,
    premio: P.premioPendiente(a), premios: ocultarPremios ? P.VISITAS_PREMIO : P.PREMIOS, vip: P.vipDe(a),
  };
};
const publico = c => ({ id: c._id, nombre: c.nombre, puntos: c.puntos, meta: META, premio_listo: c.premio_listo, premio: P.premioPendiente(c), premios: P.VISITAS_PREMIO, vip: P.vipDe(c) });
const registrar = (c, tipo, detalle = '', extra = {}) =>
  movimientos.insertOne({ fecha: new Date(), id: c._id, nombre: c.nombre, tipo, puntos: c.puntos, detalle, ...extra });
const idDe = req => String(req.body?.id || req.params?.id || '').trim().toUpperCase();
// Bitácora de acciones delicadas (quién, cuándo, desde qué IP). Nunca debe tumbar la petición.
const auditar = (req, accion, detalle = '') =>
  auditoria.insertOne({ fecha: new Date(), accion, ip: req.ip, detalle }).catch(e => console.error('Auditoría:', e.message));
const ah = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);   // captura errores async

/* ================= Seguridad: contraseña del dueño y PIN de caja ================= */
// Freno a fuerza bruta: 10 fallos / 15 min por IP, y un tope global de 300 fallos / 15 min entre todas las IPs
// (así rotar de IP tampoco sirve para probar los PIN).
const VENTANA_PIN = 15 * 60000, MAX_PIN_IP = 10, MAX_PIN_GLOBAL = 300;
// Quién es el que escribió esa clave: 'caja', 'admin' o null. Solo compara contra los roles permitidos.
async function rolDe(valor, roles) {
  if (!valor) return null;
  for (const rol of roles) {
    const doc = await C.obtener(credenciales, rol);
    if (doc && await C.verificar(valor, doc.hash)) return rol;
  }
  return null;
}
// Comprueba una clave con los límites de intentos. Si falla, ya responde al cliente y devuelve null.
async function comprobar(req, res, valor, roles, msg = 'PIN incorrecto.') {
  const clave = 'pin:' + req.ip;
  if (L.bloqueado(clave, MAX_PIN_IP) || L.bloqueado('pin:global', MAX_PIN_GLOBAL)) {
    res.status(429).json({ ok: false, error: 'Demasiados intentos. Espera 15 minutos.' }); return null;
  }
  const rol = await rolDe(valor, roles);
  if (rol) { L.limpiar(clave); return rol; }
  L.sumar(clave, VENTANA_PIN); L.sumar('pin:global', VENTANA_PIN);
  res.status(401).json({ ok: false, error: msg }); return null;
}
// La clave viaja solo en la cabecera (nunca en la URL), codificada para aceptar cualquier símbolo
const claveDeCabecera = req => { const v = req.get('x-pin') || ''; try { return decodeURIComponent(v); } catch { return v; } };
function requierePin(roles, msg) {
  return ah(async (req, res, next) => { const rol = await comprobar(req, res, claveDeCabecera(req), roles, msg); if (rol) { req.rol = rol; next(); } });
}
const soloStaff = requierePin(['caja', 'admin'], 'PIN incorrecto.');             // caja (el dueño también puede)
const soloAdmin = requierePin(['admin'], 'Contraseña del dueño incorrecta.');

/* ================= App ================= */
const app = express();
// Cuántos proxies hay delante del servidor (Render/Railway = 1). Si pones un número mal, las IPs se pueden falsificar.
app.set('trust proxy', Number(process.env.TRUST_PROXY ?? 1));
app.disable('x-powered-by');
app.use(compression());                              // comprime página, estilos, scripts y respuestas JSON (baja el peso ~70 %)
app.use((req, res, next) => {                        // cabeceras de seguridad
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    'Permissions-Policy': 'camera=(self), microphone=(), geolocation=()',   // la cámara se usa para escanear el QR
    // CSP parcial: bloquea incrustación en otros sitios, <base>/<object> maliciosos y formularios hacia afuera
    'Content-Security-Policy': "frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self'",
  });
  if (req.secure) res.set('Strict-Transport-Security', 'max-age=15552000');
  if (req.path.startsWith('/api')) res.set('Cache-Control', 'no-store');    // las respuestas con datos personales no se guardan en caché
  next();
});
app.use(cors({ origin: process.env.CORS_ORIGIN || '*', allowedHeaders: ['Content-Type', 'x-pin'] }));
app.use(express.json({ limit: '20kb' }));

const fallo = (res, code, error) => res.status(code).json({ ok: false, error });
const YA_MIEMBRO = 'Ya eres miembro. Usa «Recupera tu tarjeta» con tu nombre y los últimos 4 dígitos de tu WhatsApp.';
const H = 3600000, M15 = 15 * 60000;
// Límites por IP (varios clientes en el mismo WiFi del local comparten IP, por eso los topes son generosos)
const limRegistro = L.limitar('registro', { max: 20, ventanaMs: H });                           // intentos de registro
const limRegistro409 = L.limitar('registro409', { max: 8, ventanaMs: H, soloFallos: true });     // "ya existe" repetido = sondeo de correos/WhatsApp
const limTarjeta = L.limitar('tarjeta', { max: 300, ventanaMs: 60000 });                         // consultas de tarjeta (la app consulta cada 8 s)
const limTarjetaFallos = L.limitar('tarjetaF', { max: 15, ventanaMs: M15, soloFallos: true });   // IDs inexistentes = intento de adivinar códigos
const limCalificar = L.limitar('calificar', { max: 30, ventanaMs: M15, soloFallos: true });
const limBuscar = L.limitar('buscar', { max: 60, ventanaMs: 60000 });
const limReferido = L.limitar('referido', { max: 20, ventanaMs: M15, soloFallos: true });          // códigos de referido inexistentes = intento de adivinar
const limCompartir = L.limitar('compartir', { max: 60, ventanaMs: M15 });

app.get('/api/health', (req, res) => res.json({ ok: true }));

// Comprueba el PIN de caja (lo usa la pantalla de bloqueo)
app.post('/api/verificar-pin', soloStaff, (req, res) => res.json({ ok: true }));

/* Referidos ---------------------------------------------------- */
// Cada cliente tiene su propio código de referido (se crea al registrarse; a los que ya existían, la primera vez que abren su tarjeta).
async function asegurarCodigoRef(c) {
  if (c.codigo_ref) return c.codigo_ref;
  for (let i = 0; i < 5; i++) {
    try {
      const cod = nuevoCodigoRef();
      const r = await clientes.updateOne({ _id: c._id, codigo_ref: { $exists: false } }, { $set: { codigo_ref: cod } });
      return r.matchedCount ? cod : (await clientes.findOne({ _id: c._id }))?.codigo_ref ?? null;      // si otro se adelantó, se usa el suyo
    } catch (e) { if (e.code !== 11000) throw e; }                    // chocó con otro código (muy raro): se reintenta
  }
  return null;
}
const primerNombre = n => String(n || '').trim().split(/\s+/)[0] || '';
// Lo que ve el cliente en su tarjeta: su código, cuántas veces compartió, a cuántos refirió y quién lo refirió (solo el primer nombre)
async function referenciaDe(c) {
  const codigo = await asegurarCodigoRef(c);
  const [n, por] = await Promise.all([
    clientes.countDocuments({ referido_por: c._id }),
    c.referido_por ? clientes.findOne({ _id: c.referido_por }) : null,
  ]);
  return { codigo, compartidos: c.compartidos || 0, referidos: n, referido_por: c.referido_por ? { nombre: primerNombre(por?.nombre) || 'un miembro' } : null,
    preguntar: c.ref_pendiente === true && !c.referido_por };       // true solo hasta que el cliente nuevo responde o cierra la pregunta
}
const CODIGO_REF_OK = /^[A-Z0-9-]{4,20}$/;

// Premio por referir: cuando alguien usa el código de un cliente, a ese cliente se le suma UNA visita en su tarjeta (o en su torito si ya es VIP).
// No cuenta como visita real (no abre calificación ni entra en las estadísticas de visitas); queda en el historial como BONO_REFERIDO.
// Si en ese momento no se puede sumar (tiene un premio sin canjear o la tarjeta completa), el bono queda guardado en `bonos_ref` y se aplica al canjear.
async function sumarBonoDirecto(id) {
  const v = await clientes.findOneAndUpdate({ _id: id, vip: true }, { $inc: { vip_visitas: 1 } }, { returnDocument: 'after' });
  if (v) return v;
  return clientes.findOneAndUpdate({ _id: id, puntos: { $lt: META }, premio_listo: { $ne: true }, vip: { $ne: true } }, [{ $set: {
    puntos: { $add: ['$puntos', 1] },
    premio_listo: { $in: [{ $add: ['$puntos', 1] }, P.HITOS] },
  }}], { returnDocument: 'after' });
}
async function bonoPorReferir(quienId, referido) {
  const c = await sumarBonoDirecto(quienId);
  if (c) return registrar(c, 'BONO_REFERIDO', `+1 visita por referir a ${referido.nombre} (${referido._id})${c.premio_listo ? ` · Premio listo: ${P.premioPendiente(c).nombre}` : ''}`);
  const q = await clientes.findOneAndUpdate({ _id: quienId }, { $inc: { bonos_ref: 1 } }, { returnDocument: 'after' });
  if (q) await registrar(q, 'BONO_REFERIDO', `Visita por referir a ${referido.nombre} (${referido._id}) guardada: se suma al canjear su premio`);
}
async function aplicarBonosPendientes(c) {
  for (let i = c.bonos_ref || 0; i > 0; i--) {
    const d = await sumarBonoDirecto(c._id);
    if (!d) break;                                                   // volvió a quedar un premio por canjear: el resto espera
    await clientes.updateOne({ _id: c._id }, { $inc: { bonos_ref: -1 } });
    await registrar(d, 'BONO_REFERIDO', `+1 visita guardada por referir${d.premio_listo ? ` · Premio listo: ${P.premioPendiente(d).nombre}` : ''}`);
    c = d;
  }
  return (await clientes.findOne({ _id: c._id })) ?? c;
}

/* 1) Registro ------------------------------------------------ */
app.post('/api/registro', limRegistro, limRegistro409, ah(async (req, res) => {
  const b = req.body || {};
  const nombre = String(b.nombre || '').trim().replace(/\s+/g, ' ');
  const correo = String(b.correo || '').trim().toLowerCase();
  const whatsapp = normWhats(b.whatsapp);
  const acepta = b.acepta_notificaciones === true || b.acepta_notificaciones === 'true';
  const terminos = b.acepta_terminos === true || b.acepta_terminos === 'true';

  if (nombre.length < 3 || nombre.length > 80) return fallo(res, 400, 'Escribe tu nombre completo.');
  if (!whatsapp) return fallo(res, 400, 'Escribe un WhatsApp válido.');
  if (!/^\S+@\S+\.\S+$/.test(correo) || correo.length > 120) return fallo(res, 400, 'Escribe un correo válido.');
  if (!terminos) return fallo(res, 400, 'Debes aceptar los términos y condiciones.');

  const nac = parseNacimiento(b.fecha_nacimiento);
  if (!nac.ok) return fallo(res, 400, 'Escribe una fecha de nacimiento válida.');

  // Referido: si llegó por el enlace de un amigo, queda guardado quién lo refirió. Un código que no existe no impide registrarse.
  const refIn = String(b.ref || '').trim().toUpperCase();
  const quien = CODIGO_REF_OK.test(refIn) ? await clientes.findOne({ codigo_ref: refIn }) : null;

  const base = {
    nombre, nombre_norm: sinTildes(nombre), acepta_notificaciones: acepta,
    ...sensibles({ whatsapp, correo, nacimiento: nac.valor, nombre_norm: sinTildes(nombre) }),
    acepta_terminos: true, fecha_aceptacion_terminos: new Date(),
    puntos: 0, premio_listo: false, canjes: 0, fecha_registro: new Date(), ultima_visita: null,
    compartidos: 0, ...(quien ? { referido_por: quien._id, fecha_referido: new Date(), referido_via: 'link' } : { ref_pendiente: true }),   // sin código por enlace: se le preguntará UNA vez en su tarjeta
  };
  for (let i = 0; i < 5; i++) {
    const doc = { _id: nuevoId(), codigo_ref: nuevoCodigoRef(), ...base };
    try {
      await clientes.insertOne(doc);               // los índices únicos impiden correo/WhatsApp repetidos
      await registrar(doc, 'REGISTRO', acepta ? 'Acepta notificaciones' : 'No acepta notificaciones');
      if (quien) { await registrar(doc, 'REFERIDO', `Referido por ${quien.nombre} (${quien._id}) · por enlace`); await bonoPorReferir(quien._id, doc); }
      return res.status(201).json({ ok: true, cliente: completo(doc, true), qr: doc._id });
    } catch (e) {
      if (e.code !== 11000) throw e;
      const k = Object.keys(e.keyPattern || {})[0] || '';
      if (k === 'correo_h' || k === 'whatsapp_h' || /correo_h|whatsapp_h/.test(String(e.message))) return fallo(res, 409, YA_MIEMBRO);
      // si chocó el código (muy raro), se reintenta con otro
    }
  }
  fallo(res, 500, 'No se pudo generar tu código. Intenta de nuevo.');
}));

/* 1b) Recuperar tarjeta (nombre + últimos 4 dígitos del WhatsApp) */
app.post('/api/recuperar', ah(async (req, res) => {
  const clave = 'rec:' + req.ip;
  if (L.bloqueado(clave, 10)) return fallo(res, 429, 'Demasiados intentos. Espera 15 minutos.');

  const nombre = sinTildes(req.body?.nombre);
  const ult = String(req.body?.ultimos4 || '').replace(/\D/g, '');
  // El WhatsApp está cifrado: se busca por el hash de «nombre + últimos 4 dígitos»
  const coincide = (nombre.length >= 3 && ult.length === 4)
    ? await clientes.find({ rec_h: K.hash('rec', nombre + '|' + ult) }).limit(2).toArray() : [];

  if (coincide.length === 1) { L.limpiar(clave); return res.json({ ok: true, cliente: publico(coincide[0]) }); }
  L.sumar(clave, M15);
  fallo(res, 404, coincide.length > 1
    ? 'Hay más de un miembro con esos datos. Pide ayuda en caja.'
    : 'No encontramos un miembro con esos datos. Revisa tu nombre y los últimos 4 dígitos.');
}));

/* Calificación de cada visita: nace PENDIENTE al sumar el punto y vence a los MIN_PARA_CALIFICAR minutos */
async function abrirCalificacion(c) {
  const ahora = new Date();
  // Si había una visita anterior sin calificar, queda como "No calificó"
  await calificaciones.updateMany({ id: c._id, estado: 'PENDIENTE' }, { $set: { estado: 'NO_CALIFICO' } });
  await calificaciones.insertOne({
    fecha: ahora, id: c._id, nombre: c.nombre, visita: c.puntos,
    estado: 'PENDIENTE', vence: new Date(ahora.getTime() + MIN_PARA_CALIFICAR * 60000),
  });
}
const pendienteDe = id => calificaciones.findOne({ id, estado: 'PENDIENTE', vence: { $gt: new Date() } });

/* 1b) Referidos: compartir y poner el código de quien te refirió (cliente) */
// Cada toque en «Compartir» se cuenta (también queda en el historial como COMPARTIR).
app.post('/api/compartir', limCompartir, ah(async (req, res) => {
  const c = await clientes.findOneAndUpdate({ _id: idDe(req) }, { $inc: { compartidos: 1 } }, { returnDocument: 'after' });
  if (!c) return fallo(res, 404, 'Cliente no encontrado.');
  await registrar(c, 'COMPARTIR', `Veces que ha compartido: ${c.compartidos}`);
  res.json({ ok: true, compartidos: c.compartidos });
}));
// Pone el código de quien lo refirió. Solo se puede una vez, no vale el propio y no se puede referir entre dos (A→B y B→A).
app.post('/api/referido', limReferido, ah(async (req, res) => {
  const id = idDe(req), codigo = String(req.body?.codigo || '').trim().toUpperCase();
  if (!CODIGO_REF_OK.test(codigo)) return fallo(res, 400, 'Escribe un código válido, como REF-ABC123.');
  const yo = await clientes.findOne({ _id: id });
  if (!yo) return fallo(res, 404, 'Cliente no encontrado.');
  if (yo.referido_por || yo.ref_pendiente !== true) return fallo(res, 409, 'Ya tienes registrado quién te refirió.');
  const quien = await clientes.findOne({ codigo_ref: codigo });
  if (!quien) return fallo(res, 404, 'No encontramos ese código. Revisa que esté bien escrito.');
  if (quien._id === id) return fallo(res, 400, 'No puedes usar tu propio código.');
  if (quien.referido_por === id) return fallo(res, 409, 'Esa persona llegó por tu referido, no puede ser al revés.');
  const c = await clientes.findOneAndUpdate({ _id: id, referido_por: { $exists: false }, ref_pendiente: true },        // atómico: solo si aún no tenía referido
    { $set: { referido_por: quien._id, fecha_referido: new Date(), referido_via: 'codigo' }, $unset: { ref_pendiente: '' } }, { returnDocument: 'after' });
  if (!c) return fallo(res, 409, 'Ya tienes registrado quién te refirió.');
  await registrar(c, 'REFERIDO', `Referido por ${quien.nombre} (${quien._id}) · por código`);
  await bonoPorReferir(quien._id, c);                                // quien lo refirió gana una visita
  res.json({ ok: true, ref: await referenciaDe(c) });
}));
// «No me invitó nadie» / cerró la pregunta: no vuelve a aparecer
app.post('/api/referido/omitir', limCompartir, ah(async (req, res) => {
  const c = await clientes.findOneAndUpdate({ _id: idDe(req) }, { $unset: { ref_pendiente: '' } }, { returnDocument: 'after' });
  if (!c) return fallo(res, 404, 'Cliente no encontrado.');
  res.json({ ok: true, ref: await referenciaDe(c) });
}));

/* 2) Sumar visita (caja) ------------------------------------- */
app.post('/api/sumar-punto', soloStaff, ah(async (req, res) => {
  const id = idDe(req);
  const reciente = MIN_ENTRE_VISITAS ? [{ ultima_visita: null }, { ultima_visita: { $lte: new Date(Date.now() - MIN_ENTRE_VISITAS * 60000) } }] : null;

  // VIP Gold: no hay sellos ni premios; cada visita suma al torito. Operación atómica, igual que abajo.
  const filtroVip = { _id: id, vip: true };
  if (reciente) filtroVip.$or = reciente;
  const v = await clientes.findOneAndUpdate(filtroVip, { $set: { ultima_visita: new Date() }, $inc: { vip_visitas: 1 } }, { returnDocument: 'after' });
  if (v) {
    await registrar(v, 'VISITA', `VIP Gold: ${P.VIP.descuento}% de descuento en la cuenta`, { vip: true });
    await abrirCalificacion(v);
    return res.json({ ok: true, cliente: completo(v), premio_listo: false, vip: true });
  }

  // No se suma si la tarjeta está completa o si tiene un premio sin entregar: primero se canjea, luego se sigue sumando
  const filtro = { _id: id, puntos: { $lt: META }, premio_listo: { $ne: true }, vip: { $ne: true } };
  if (reciente) filtro.$or = reciente;

  // Una sola operación atómica: si dos meseros escanean a la vez, no se suma de más
  const c = await clientes.findOneAndUpdate(filtro, [{ $set: {
    puntos: { $add: ['$puntos', 1] },
    ultima_visita: new Date(),
    premio_listo: { $in: [{ $add: ['$puntos', 1] }, P.HITOS] },        // gana premio al llegar a la visita 1, 4, 7 o 10
  }}], { returnDocument: 'after' });

  if (!c) {
    const ex = await clientes.findOne({ _id: id });
    if (!ex) return fallo(res, 404, 'Cliente no encontrado.');
    if (ex.premio_listo) return fallo(res, 409, `Este cliente tiene un premio listo (${P.premioPendiente(ex).corto}). Entrégalo y cánjealo antes de sumar la siguiente visita.`);
    if (ex.puntos >= META && !ex.vip) return fallo(res, 409, 'Este cliente ya completó la tarjeta.');
    return fallo(res, 429, `Ya se sumó una visita hace menos de ${MIN_ENTRE_VISITAS} minutos.`);
  }
  await registrar(c, 'VISITA', c.premio_listo ? `Premio listo para canjear: ${P.premioPendiente(c).nombre}` : '');
  await abrirCalificacion(c);
  res.json({ ok: true, cliente: completo(c), premio_listo: c.premio_listo });
}));

/* 3) Canjear premio (caja) ----------------------------------- */
// Los premios de las visitas 1, 4 y 7 se entregan y el contador sigue donde iba.
// El de la visita 10 (50%) cierra la tarjeta de sellos y convierte al cliente en VIP Gold: sin más canjes, 15% de por vida y un torito que crece con cada visita.
// Cada intento es una sola operación atómica: dos toques seguidos no entregan el premio dos veces.
app.post('/api/canjear-premio', soloStaff, ah(async (req, res) => {
  const id = idDe(req);
  let c = await clientes.findOneAndUpdate({ _id: id, premio_listo: true, puntos: { $gte: META }, vip: { $ne: true } },
    { $set: { premio_listo: false, vip: true, vip_visitas: 0, vip_desde: new Date() }, $inc: { canjes: 1 } }, { returnDocument: 'after' });
  let premio = c ? P.premioDe(META) : null;
  if (!c) {
    c = await clientes.findOneAndUpdate({ _id: id, premio_listo: true },
      { $set: { premio_listo: false }, $inc: { canjes: 1 } }, { returnDocument: 'after' });
    premio = c ? (P.premioDe(c.puntos) ?? P.PREMIO_GENERICO) : null;
  }
  if (!c) {
    const ex = await clientes.findOne({ _id: id });
    if (ex?.vip) return fallo(res, 409, `Este cliente es VIP Gold: ya no tiene canjes. Aplícale el ${P.VIP.descuento}% de descuento en la cuenta.`);
    return ex ? fallo(res, 409, `Este cliente no tiene ningún premio listo (lleva ${ex.puntos} de ${META} visitas).`) : fallo(res, 404, 'Cliente no encontrado.');
  }
  await registrar(c, 'CANJE', `Premio entregado: ${premio.nombre}${c.vip ? ' · Pasa a VIP Gold' : ''}`);
  if (c.bonos_ref > 0) c = await aplicarBonosPendientes(c);          // visitas por referir que estaban esperando
  res.json({ ok: true, cliente: completo(c), premio: premio.nombre, vip_nuevo: !!c.vip });
}));

/* 3b) Calificar la visita (cliente) ---------------------------- */
// La calificación general es el promedio ponderado de servicio, comida y lugar.
// Solo funciona si caja acaba de sumar una visita y dentro del tiempo permitido; se consume una sola vez.
const estrellas = (v, obligatoria) => {
  if (v === undefined || v === null || v === '') return obligatoria ? NaN : null;
  const n = Number(v);
  return Number.isInteger(n) && n >= 1 && n <= 5 ? n : NaN;
};
app.post('/api/calificar', limCalificar, ah(async (req, res) => {
  const b = req.body || {};
  const id = idDe(req);
  const servicio = estrellas(b.servicio, true), comida = estrellas(b.comida, true), lugar = estrellas(b.lugar, true);
  const comentario = String(b.comentario || '').trim().replace(/\r\n/g, '\n').slice(0, 500);
  const comio = PL.limpiar(b.comio);                                  // «¿Qué comiste?»: opcional, varios a la vez
  if ([servicio, comida, lugar].some(Number.isNaN)) return fallo(res, 400, 'Califica servicio, comida y lugar de 1 a 5 estrellas.');
  // La general la calcula el servidor (el cliente no la envía ni la puede alterar)
  const pesoTotal = PESOS.servicio + PESOS.comida + PESOS.lugar;
  const general = Math.round((servicio * PESOS.servicio + comida * PESOS.comida + lugar * PESOS.lugar) / pesoTotal * 10) / 10;

  // Atómico: solo se puede calificar una visita PENDIENTE que no haya vencido, y una sola vez
  const k = await calificaciones.findOneAndUpdate({ id, estado: 'PENDIENTE', vence: { $gt: new Date() } },
    { $set: { estado: 'CALIFICADA', fecha_calificacion: new Date(), general, servicio, comida, lugar, comentario, comio } },
    { returnDocument: 'after' });
  if (!k) {
    const ex = await clientes.findOne({ _id: id }, { projection: { _id: 1 } });
    if (!ex) return fallo(res, 404, 'Cliente no encontrado.');
    const venc = await calificaciones.findOne({ id, estado: 'PENDIENTE' });
    return fallo(res, 409, venc ? 'Se acabó el tiempo para calificar esta visita.' : 'No tienes una visita por calificar.');
  }
  const c = await clientes.findOne({ _id: id });
  if (c) await registrar(c, 'CALIFICACION', `${general.toFixed(1)}★` + (comentario ? ' con comentario' : '') + (comio.length ? ' · Comió: ' + comio.map(PL.nombreDe).join(', ') : ''));
  res.json({ ok: true });
}));

/* 4) Descargar Excel (dueño): se genera en el momento --------- */
// En el Excel ENMASCARADO el ID real no sale (con él se podría consultar el nombre o buscar al cliente en caja).
// Se cambia por un código irreversible: el mismo cliente siempre tiene el mismo en las 3 hojas y en cada descarga,
// pero no sirve en ninguna ruta de la app ni se puede revertir sin la DATA_KEY. El Excel completo conserva el ID real.
const idExcel = (id, completoXl) => (completoXl ? id : 'C-' + K.hash('excel-id', id).slice(0, 10).toUpperCase());
function hoja(wb, nombre, columnas) {
  const ws = wb.addWorksheet(nombre, { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.columns = columnas;
  const h = ws.getRow(1);
  h.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  h.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE62E2D' } };
  ws.autoFilter = { from: 'A1', to: { row: 1, column: columnas.length } };
  return ws;
}
// Por defecto el Excel sale con los datos de contacto ENMASCARADOS (3*****67, a***@gmail.com, 1990-**-**).
// Con ?completo=1 sale con todo; cada descarga queda anotada en la bitácora (colección «auditoria»).
// El PIN solo se acepta por cabecera (antes también por ?pin=, que queda en historiales y logs).
app.get('/api/descargar-excel', L.limitar('excel', { max: 10, ventanaMs: H }), soloAdmin, ah(async (req, res) => {
  const completoXl = req.query.completo === '1';
  if (completoXl) {
    // Comparte el límite de intentos con la recuperación de contraseña (5 por IP / 50 globales cada 15 min)
    const k = 'rec:' + req.ip;
    if (L.bloqueado(k, MAX_REC_IP) || L.bloqueado('rec:global', MAX_REC_GLOBAL))
      return fallo(res, 429, 'Demasiados intentos. Espera 15 minutos.');
    let cod = req.get('x-codigo') || ''; try { cod = decodeURIComponent(cod); } catch {}
    if (!(await C.verificarCodigo(credenciales, cod))) {
      L.sumar(k, VENTANA_REC); L.sumar('rec:global', VENTANA_REC * 4);
      await auditar(req, 'EXCEL_CODIGO_FALLIDO');
      return fallo(res, 403, 'Código de recuperación incorrecto.');
    }
    L.limpiar(k);
  }
  auditar(req, completoXl ? 'EXCEL_COMPLETO' : 'EXCEL_ENMASCARADO');
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Puta Delicia BBQ House';
  const wc = hoja(wb, 'Clientes', [
    { header: 'ID', key: 'id', width: 15 }, { header: 'Nombre', key: 'nombre', width: 28 },
    { header: 'WhatsApp', key: 'whatsapp', width: 16 }, { header: 'Correo', key: 'correo', width: 30 },
    { header: 'Fecha de nacimiento', key: 'nacimiento', width: 18 },
    { header: 'Acepta notificaciones', key: 'acepta', width: 22 }, { header: 'Puntos', key: 'puntos', width: 9 },
    { header: 'Premio listo', key: 'premio', width: 13 }, { header: 'Canjes', key: 'canjes', width: 9 },
    { header: 'VIP Gold', key: 'vip', width: 10 }, { header: 'Visitas VIP', key: 'vipv', width: 11 },
    { header: 'Código de referido', key: 'cref', width: 17 }, { header: 'Veces que compartió', key: 'comp', width: 19 },
    { header: 'Referido por (ID)', key: 'rid', width: 17 }, { header: 'Referido por (nombre)', key: 'rnom', width: 26 }, { header: 'Personas que refirió', key: 'nref', width: 19 },
    { header: 'Fecha registro', key: 'registro', width: 20 }, { header: 'Última visita', key: 'visita', width: 20 },
  ]);
  const todos = await clientes.find().sort({ fecha_registro: 1 }).toArray();
  const nombreDe = new Map(todos.map(x => [x._id, x.nombre]));
  const nRefirio = new Map();
  for (const x of todos) if (x.referido_por) nRefirio.set(x.referido_por, (nRefirio.get(x.referido_por) || 0) + 1);
  const nomXl = n => (n == null ? '(cliente eliminado)' : completoXl ? n : maskNombre(n));
  for (const raw of todos) {
    const c = abrir(raw);
    wc.addRow({
      cref: c.codigo_ref || '', comp: c.compartidos || 0, nref: nRefirio.get(c._id) || 0,
      rid: c.referido_por ? idExcel(c.referido_por, completoXl) : '', rnom: c.referido_por ? nomXl(nombreDe.get(c.referido_por)) : '',
      id: idExcel(c._id, completoXl), nombre: completoXl ? c.nombre : maskNombre(c.nombre),
      whatsapp: completoXl ? c.whatsapp : maskWhats(c.whatsapp), correo: completoXl ? c.correo : maskCorreo(c.correo),
      nacimiento: completoXl ? (c.fecha_nacimiento || '') : maskNac(c.fecha_nacimiento),
      acepta: c.acepta_notificaciones ? 'SÍ' : 'NO', puntos: c.puntos,
      premio: c.premio_listo ? 'SÍ' : 'NO', canjes: c.canjes, vip: c.vip ? 'SÍ' : 'NO', vipv: c.vip ? (c.vip_visitas || 0) : '',
      registro: fmt(c.fecha_registro), visita: fmt(c.ultima_visita),
    });
  }
  // Hoja de referidos: quién refirió a quién (una fila por persona referida)
  const wr = hoja(wb, 'Referidos', [
    { header: 'Fecha', key: 'fecha', width: 20 }, { header: 'Quién refirió (ID)', key: 'aid', width: 18 }, { header: 'Quién refirió (nombre)', key: 'anom', width: 28 },
    { header: 'Referido (ID)', key: 'bid', width: 16 }, { header: 'Referido (nombre)', key: 'bnom', width: 28 }, { header: 'Cómo', key: 'via', width: 12 },
  ]);
  for (const x of todos.filter(y => y.referido_por).sort((a, b) => new Date(a.fecha_referido || a.fecha_registro) - new Date(b.fecha_referido || b.fecha_registro)))
    wr.addRow({
      fecha: fmt(x.fecha_referido || x.fecha_registro), aid: idExcel(x.referido_por, completoXl), anom: nomXl(nombreDe.get(x.referido_por)),
      bid: idExcel(x._id, completoXl), bnom: nomXl(x.nombre), via: x.referido_via === 'link' ? 'Enlace' : 'Código',
    });

  const wm = hoja(wb, 'Movimientos', [
    { header: 'Fecha', key: 'fecha', width: 20 }, { header: 'ID', key: 'id', width: 15 },
    { header: 'Nombre', key: 'nombre', width: 28 }, { header: 'Movimiento', key: 'tipo', width: 14 },
    { header: 'Puntos', key: 'puntos', width: 9 }, { header: 'Detalle', key: 'detalle', width: 40 },
  ]);
  for (const m of await movimientos.find().sort({ fecha: 1 }).toArray()) 
    wm.addRow({ ...m, id: idExcel(m.id, completoXl), nombre: completoXl ? m.nombre : maskNombre(m.nombre), fecha: fmt(m.fecha) });

  const wk = hoja(wb, 'Calificación y comentarios', [
    { header: 'Fecha', key: 'fecha', width: 20 }, { header: 'ID', key: 'id', width: 15 },
    { header: 'Nombre', key: 'nombre', width: 28 }, { header: 'Estado', key: 'estado', width: 14 },
    { header: 'Calificación general', key: 'general', width: 20 },
    { header: 'Servicio', key: 'servicio', width: 11 }, { header: 'Comida', key: 'comida', width: 11 },
    { header: 'Lugar (ambientación)', key: 'lugar', width: 21 }, { header: 'Comentario', key: 'comentario', width: 60 },
    { header: 'Qué comió', key: 'comio', width: 34 },
  ]);
  const ahora = new Date();
  for (const k of await calificaciones.find().sort({ fecha: 1 }).toArray()) {
    // Sin campo "estado" = calificaciones de versiones anteriores (siempre fueron enviadas por el cliente)
    const estado = !k.estado || k.estado === 'CALIFICADA' ? 'Calificó'
      : (k.estado === 'PENDIENTE' && k.vence > ahora) ? 'Pendiente' : 'No calificó';
    const f = wk.addRow({
      fecha: fmt(k.fecha), id: idExcel(k.id, completoXl), nombre: completoXl ? k.nombre : maskNombre(k.nombre), estado,
      general: estado === 'Calificó' ? k.general : '', servicio: k.servicio ?? '', comida: k.comida ?? '', lugar: k.lugar ?? '',
      comentario: k.comentario || '', comio: (k.comio || []).map(PL.nombreDe).join(', '),
    });
    f.alignment = { vertical: 'top' };
    for (const col of [4, 5, 6, 7, 8]) f.getCell(col).alignment = { horizontal: 'center', vertical: 'top' };
    f.getCell(9).alignment = { wrapText: true, vertical: 'top' };
    f.getCell(5).numFmt = '0.0';
    if (estado !== 'Calificó') {                       // "No calificó" en rojo, "Pendiente" en ámbar
      const color = estado === 'No calificó' ? 'FFB91C1C' : 'FFB45309';
      f.getCell(4).font = { bold: true, color: { argb: color } };
    }
  }

  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', 'attachment; filename="clientes_putadelicia.xlsx"');
  await wb.xlsx.write(res);
  res.end();
}));

/* 4b) Power BI: tablas en CSV, solo lectura -------------------- */
// Se activa poniendo BI_TOKEN en el .env (mínimo 24 caracteres; genera uno con:  node scripts/generar-clave.js). Sin BI_TOKEN, este acceso no existe.
// Power BI lo manda en la cabecera x-bi-token (nunca en la URL, que queda en los logs). NO incluye correo, WhatsApp ni fecha de nacimiento.
const BI_TOKEN = String(process.env.BI_TOKEN || '');
const hashBI = t => crypto.createHash('sha256').update(String(t)).digest();
const limBI = L.limitar('bi', { max: 20, ventanaMs: M15, soloFallos: true });          // token equivocado repetido = bloqueo temporal
const estadoCal = (k, ahora) => !k.estado || k.estado === 'CALIFICADA' ? 'Calificó' : (k.estado === 'PENDIENTE' && k.vence > ahora) ? 'Pendiente' : 'No calificó';
const TABLAS_BI = {
  clientes: async () => ({
    columnas: [['id', 'id'], ['nombre', 'nombre'], ['puntos', 'puntos'], ['premio_listo', 'premio_listo'], ['canjes', 'canjes'], ['vip', 'vip'], ['visitas_vip', 'visitas_vip'],
      ['codigo_ref', 'codigo_ref'], ['veces_compartio', 'veces_compartio'], ['referido_por_id', 'referido_por_id'], ['referido_via', 'referido_via'],
      ['fecha_referido', 'fecha_referido'], ['fecha_registro', 'fecha_registro'], ['ultima_visita', 'ultima_visita'], ['acepta_notificaciones', 'acepta_notificaciones']],
    filas: (await clientes.find().sort({ fecha_registro: 1 }).toArray()).map(c => ({
      id: c._id, nombre: c.nombre, puntos: c.puntos, premio_listo: !!c.premio_listo, canjes: c.canjes || 0, vip: !!c.vip, visitas_vip: c.vip ? (c.vip_visitas || 0) : '',
      codigo_ref: c.codigo_ref, veces_compartio: c.compartidos || 0, referido_por_id: c.referido_por || '',
      referido_via: c.referido_por ? (c.referido_via === 'link' ? 'Enlace' : 'Código') : '', fecha_referido: fmt(c.fecha_referido),
      fecha_registro: fmt(c.fecha_registro), ultima_visita: fmt(c.ultima_visita), acepta_notificaciones: !!c.acepta_notificaciones,
    })),
  }),
  movimientos: async () => ({
    columnas: ['fecha', 'id', 'tipo', 'puntos', 'vip', 'detalle'].map(k => [k, k]),
    filas: (await movimientos.find().sort({ fecha: 1 }).toArray()).map(m => ({ fecha: fmt(m.fecha), id: m.id, tipo: m.tipo, puntos: m.puntos, vip: !!m.vip, detalle: m.detalle || '' })),
  }),
  calificaciones: async () => {
    const ahora = new Date();
    return {
      columnas: ['fecha', 'id', 'estado', 'general', 'servicio', 'comida', 'lugar', 'comentario'].map(k => [k, k]),
      filas: (await calificaciones.find().sort({ fecha: 1 }).toArray()).map(k => {
        const estado = estadoCal(k, ahora);
        return { fecha: fmt(k.fecha), id: k.id, estado, general: estado === 'Calificó' ? k.general : '', servicio: k.servicio ?? '', comida: k.comida ?? '', lugar: k.lugar ?? '', comentario: k.comentario || '' };
      }),
    };
  },
  platos: async () => ({                                     // una fila por plato marcado en cada calificación («Lo que ha comido»)
    columnas: ['fecha', 'id', 'plato'].map(k => [k, k]),
    filas: (await calificaciones.find().sort({ fecha: 1 }).toArray()).flatMap(k => (k.comio || []).map(p => ({ fecha: fmt(k.fecha), id: k.id, plato: PL.nombreDe(p) }))),
  }),
  referidos: async () => ({
    columnas: ['fecha', 'quien_refirio_id', 'referido_id', 'via'].map(k => [k, k]),
    filas: (await clientes.find({ referido_por: { $exists: true } }).sort({ fecha_referido: 1 }).toArray())
      .map(x => ({ fecha: fmt(x.fecha_referido || x.fecha_registro), quien_refirio_id: x.referido_por, referido_id: x._id, via: x.referido_via === 'link' ? 'Enlace' : 'Código' })),
  }),
};
app.get('/api/bi/:tabla', limBI, ah(async (req, res) => {
  const envio = req.get('x-bi-token') || '';
  if (BI_TOKEN.length < 24 || !crypto.timingSafeEqual(hashBI(envio), hashBI(BI_TOKEN))) return fallo(res, 401, 'No autorizado.');
  const gen = TABLAS_BI[req.params.tabla];
  if (!gen) return fallo(res, 404, 'Esa tabla no existe.');
  const { columnas, filas } = await gen();
  auditar(req, 'BI_LECTURA', `${req.params.tabla} · ${filas.length} filas`);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.send(BI.csv(columnas.map(([key, header]) => ({ key, header })), filas));
}));

/* 5) Notificaciones masivas (dueño) -------------------------- */
// ⚙️ Puntos de integración: reemplaza el cuerpo de estas dos funciones.
//   WhatsApp → Meta Cloud API o Twilio. Correo → Resend o Brevo.
async function enviarWhatsApp(numero, texto) {
  // En los logs nunca va el dato personal completo (los logs del hosting se guardan): solo enmascarado y el largo del mensaje
  if (SIMULACION) return console.log(`[SIMULADO] WhatsApp → +${maskWhats(numero)} (${texto.length} caracteres)`);
  throw new Error('Integra aquí tu proveedor de WhatsApp (Meta/Twilio).');
}
async function enviarCorreo(correo, asunto, texto) {
  if (SIMULACION) return console.log(`[SIMULADO] Correo → ${maskCorreo(correo)} | ${asunto} (${texto.length} caracteres)`);
  throw new Error('Integra aquí tu proveedor de correo (Resend/Brevo).');
}

app.post('/api/enviar-notificacion', soloAdmin, ah(async (req, res) => {
  const { mensaje, asunto = 'Novedades de Puta Delicia BBQ House', canal = 'whatsapp', filtros = {} } = req.body || {};
  const texto = String(mensaje || '').trim();
  if (!texto || texto.length > 1000) return fallo(res, 400, 'Escribe un mensaje de máximo 1000 caracteres.');
  if (!['whatsapp', 'correo'].includes(canal)) return fallo(res, 400, "El canal debe ser 'whatsapp' o 'correo'.");

  // Solo se escribe a quienes aceptaron notificaciones (Habeas Data): este filtro no se puede desactivar.
  const q = { acepta_notificaciones: true };
  if (filtros.min_puntos != null) q.puntos = { $gte: Number(filtros.min_puntos) };
  if (filtros.premio_listo != null) q.premio_listo = Boolean(filtros.premio_listo);
  if (filtros.inactivos_dias)
    q.$or = [{ ultima_visita: null }, { ultima_visita: { $lt: new Date(Date.now() - Number(filtros.inactivos_dias) * 86400000) } }];
  const destino = (await clientes.find(q).toArray()).map(abrir);     // aquí sí se descifran WhatsApp y correo
  auditar(req, 'ENVIAR_NOTIFICACION', `${canal} → ${destino.length} destinatarios`);

  let enviados = 0, fallidos = 0;
  for (const c of destino) {
    const personal = texto.replaceAll('{nombre}', c.nombre.split(' ')[0]);
    try {
      canal === 'whatsapp' ? await enviarWhatsApp(c.whatsapp, personal) : await enviarCorreo(c.correo, asunto, personal);
      enviados++;
    } catch (e) { fallidos++; console.error(`Fallo con ${c._id}:`, e.message); }
  }
  res.json({ ok: true, simulacion: SIMULACION, canal, destinatarios: destino.length, enviados, fallidos });
}));

/* Extras necesarios para el frontend --------------------------- */
// Datos mínimos de una tarjeta (la usa el cliente). Con PIN de caja devuelve el perfil completo.
app.get('/api/cliente/:id', limTarjeta, limTarjetaFallos, ah(async (req, res) => {
  const c = await clientes.findOne({ _id: idDe(req) });
  if (!c) return fallo(res, 404, 'Cliente no encontrado.');
  // Si viene una clave, se valida con los mismos límites de intentos (si no, este endpoint serviría para adivinar el PIN)
  const pin = claveDeCabecera(req);
  let esStaff = false;
  if (pin) { if (!(await comprobar(req, res, pin, ['caja', 'admin']))) return; esStaff = true; }
  const pend = await pendienteDe(c._id);
  res.json({ ok: true, cliente: { ...(esStaff ? completo(c) : publico(c)), calificacion_pendiente: !!pend, calificacion_vence: pend?.vence ?? null, ref: await referenciaDe(c) } });
}));

// Caja: buscar por código, correo, WhatsApp o nombre
app.get('/api/buscar', limBuscar, soloStaff, ah(async (req, res) => {
  const q = String(req.query.q || '').trim();
  if (q.length < 3) return fallo(res, 400, 'Escribe al menos 3 caracteres.');
  const r = await clientes.find(filtroBusqueda(q)).limit(5).toArray();
  res.json({ ok: true, resultados: r.map(completo) });
}));

/* 6) Eliminar cliente y todo su historial (dueño) */
app.post('/api/eliminar-cliente', soloAdmin, ah(async (req, res) => {
  const id = idDe(req);
  const r = await clientes.deleteOne({ _id: id });
  if (!r.deletedCount) return fallo(res, 404, 'Cliente no encontrado.');
  await movimientos.deleteMany({ id });
  await calificaciones.deleteMany({ id });
  auditar(req, 'ELIMINAR_CLIENTE', id);
  res.json({ ok: true });
}));

/* 7) Panel de administración (dashboard) — solo dueño ------------- */
// Verifica el PIN del dueño (el de caja NO sirve aquí)
app.post('/api/verificar-admin', soloAdmin, (req, res) => { auditar(req, 'ACCESO_ADMIN'); res.json({ ok: true }); });

/* 7z) Seguridad del dueño: cambiar contraseña, cambiar PIN de caja, código de recuperación y bitácora ------------- */
// Solo el dueño puede tocar estas claves, y cada cambio le pide su contraseña ACTUAL (aunque ya tenga el panel abierto).
const limSeguridad = L.limitar('seguridad', { max: 30, ventanaMs: H });
const ACCIONES_SEGURIDAD = ['CAMBIO_CLAVE_ADMIN', 'CAMBIO_PIN_CAJA', 'CODIGO_RECUPERACION_NUEVO', 'RECUPERACION_USADA', 'RECUPERACION_FALLIDA', 'RESET_ADMIN_PC', 'CREDENCIALES_INICIALES', 'EXCEL_COMPLETO', 'EXCEL_CODIGO_FALLIDO'];
const textoActual = req => String(req.body?.actual ?? '');
const POR_PAG = 10;
const HISTORIAL_MAX = 200;                                         // movimientos que muestra la ficha de un cliente (los más recientes)
const DIAS_INACTIVO = 30, LISTA_DASH = 8;                       // «sin venir hace 30 días» y cuántos nombres muestra el dashboard
const paginar = (req, total) => {
  const paginas = Math.max(1, Math.ceil(total / POR_PAG));
  return { paginas, pag: Math.min(Math.max(parseInt(req.query.pag) || 1, 1), paginas) };
};

app.get('/api/admin/seguridad', soloAdmin, ah(async (req, res) => {
  const filtro = { accion: { $in: ACCIONES_SEGURIDAD } };
  const total = await auditoria.countDocuments(filtro);
  const { pag, paginas } = paginar(req, total);
  const [adm, caja, bit] = await Promise.all([
    C.obtener(credenciales, C.ID_ADMIN), C.obtener(credenciales, C.ID_CAJA),
    auditoria.find(filtro).sort({ fecha: -1 }).skip((pag - 1) * POR_PAG).limit(POR_PAG).toArray(),
  ]);
  res.json({
    ok: true, tiene_codigo: !!adm?.recuperacion, codigo_creado: adm?.recuperacion?.creado ?? null,
    clave_actualizada: adm?.actualizado ?? null, pin_caja_actualizado: caja?.actualizado ?? null,
    bitacora: bit.map(b => ({ fecha: b.fecha, accion: b.accion, ip: b.ip, detalle: b.detalle || '' })),
    pag, paginas, total,
  });
}));

app.post('/api/admin/cambiar-clave', limSeguridad, ah(async (req, res) => {
  if (!(await comprobar(req, res, textoActual(req), ['admin'], 'Tu contraseña actual no es correcta.'))) return;
  const nueva = String(req.body?.nueva ?? '');
  const v = C.validarClaveAdmin(nueva);
  if (!v.ok) return fallo(res, 400, v.error);
  if (nueva === textoActual(req)) return fallo(res, 400, 'La nueva contraseña debe ser distinta a la actual.');
  await C.fijarSecreto(credenciales, C.ID_ADMIN, nueva);
  await auditar(req, 'CAMBIO_CLAVE_ADMIN');
  res.json({ ok: true });
}));

app.post('/api/admin/cambiar-pin-caja', limSeguridad, ah(async (req, res) => {
  if (!(await comprobar(req, res, textoActual(req), ['admin'], 'Tu contraseña actual no es correcta.'))) return;
  const nuevo = String(req.body?.nuevo ?? '');
  const v = C.validarPinCaja(nuevo);
  if (!v.ok) return fallo(res, 400, v.error);
  await C.fijarSecreto(credenciales, C.ID_CAJA, nuevo);
  await auditar(req, 'CAMBIO_PIN_CAJA');
  res.json({ ok: true });
}));

// Recuperación SIN sesión: el dueño olvidó su contraseña. Con el código fija una nueva y recibe un código nuevo.
// Solo los intentos con código equivocado cuentan para el límite (equivocarse en las reglas de la contraseña no).
const VENTANA_REC = 15 * 60000, MAX_REC_IP = 5, MAX_REC_GLOBAL = 50;
app.post('/api/admin/recuperar', ah(async (req, res) => {
  const k = 'rec:' + req.ip;
  if (L.bloqueado(k, MAX_REC_IP) || L.bloqueado('rec:global', MAX_REC_GLOBAL))
    return fallo(res, 429, 'Demasiados intentos. Espera 15 minutos.');
  const nueva = String(req.body?.nueva ?? '');
  const v = C.validarClaveAdmin(nueva);
  if (!v.ok) return fallo(res, 400, v.error);                       // el código NO se gasta
  const r = await C.usarCodigo(credenciales, req.body?.codigo, nueva);
  if (!r.ok) {
    L.sumar(k, VENTANA_REC); L.sumar('rec:global', VENTANA_REC * 4);
    await auditar(req, 'RECUPERACION_FALLIDA', r.motivo);
    return fallo(res, 401, 'Código incorrecto o ya usado. Si lo perdiste, pídele a quien administra el sistema que ejecute «npm run reset-admin».');
  }
  L.limpiar(k);
  await auditar(req, 'RECUPERACION_USADA');
  res.json({ ok: true, codigo: r.codigo });
}));

// Lee de Mongo lo que ocurrió entre dos días (inclusive, hora de Bogotá) y lo resume
async function cargarPeriodo(ini, fin, bucket = 'dia', hoy = null) {
  const rango = { $gte: E.inicioDia(ini), $lt: E.inicioDia(E.sumarDias(fin, 1)) };
  const [registros, visitas, canjes, cals] = await Promise.all([
    clientes.find({ fecha_registro: rango }, { projection: { fecha_registro: 1 } }).toArray(),
    movimientos.find({ tipo: 'VISITA', fecha: rango }, { projection: { fecha: 1, id: 1 } }).toArray(),
    movimientos.countDocuments({ tipo: 'CANJE', fecha: rango }),
    calificaciones.find({ fecha: rango }, { projection: { estado: 1, vence: 1, general: 1, servicio: 1, comida: 1, lugar: 1, comio: 1 } }).toArray(),
  ]);
  const r = E.calcular({ ini, fin, bucket, registros, visitas, canjes, cals });
  // «Hoy» ya viene dentro de este periodo: se calcula con los mismos datos en vez de volver a consultar Mongo
  if (hoy) r.hoy = E.calcular({ ini: hoy, fin: hoy, registros: registros.filter(x => E.ymdDe(x.fecha_registro) === hoy), visitas: visitas.filter(x => E.ymdDe(x.fecha) === hoy) });
  return r;
}

// 7a) Resumen general: ?rango=7d | 30d | 12m | todo
app.get('/api/admin/dashboard', soloAdmin, ah(async (req, res) => {
  const hoy = E.ymdDe(new Date());
  const rango = ['7d', '30d', '12m', 'todo'].includes(req.query.rango) ? req.query.rango : '7d';
  let ini;
  if (rango === '7d') ini = E.sumarDias(hoy, -6);
  else if (rango === '30d') ini = E.sumarDias(hoy, -29);
  else if (rango === '12m') { const d = new Date(hoy + 'T00:00:00Z'); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - 11); ini = d.toISOString().slice(0, 10); }
  else {
    const [primero] = await clientes.find({}, { projection: { fecha_registro: 1 } }).sort({ fecha_registro: 1 }).limit(1).toArray();
    ini = primero ? E.ymdDe(primero.fecha_registro) : hoy;
  }
  const dias = Math.round((new Date(hoy) - new Date(ini)) / 86400000) + 1;
  const bucket = dias > 62 ? 'mes' : 'dia';                        // muchos días → barras por mes

  // Periodo anterior de la misma duración (para los ▲ / ▼). «Todo» no tiene un «antes» con el cual comparar.
  const ant = rango === 'todo' ? null : E.periodoAnterior(ini, hoy);
  const filtroInactivos = { ultima_visita: { $lt: E.limiteInactividad(hoy, DIAS_INACTIVO) } };   // null no cuenta: quien nunca vino no «dejó de venir»
  const filtroCerca = { puntos: { $in: P.CERCA }, premio_listo: { $ne: true } };                 // le falta UNA visita para su siguiente premio (3, 6 o 9)
  const marcas = { projection: { nombre: 1, ultima_visita: 1, puntos: 1 } };

  const [p, totalClientes, previo, nInactivos, inactivos, nCerca, cerca] = await Promise.all([
    cargarPeriodo(ini, hoy, bucket, hoy), clientes.countDocuments({}),
    ant ? cargarPeriodo(ant.ini, ant.fin, bucket) : null,
    clientes.countDocuments(filtroInactivos),
    clientes.find(filtroInactivos, marcas).sort({ ultima_visita: -1 }).limit(LISTA_DASH).toArray(),   // los que se enfriaron hace poco: los más fáciles de recuperar
    clientes.countDocuments(filtroCerca),
    clientes.find(filtroCerca, marcas).sort({ ultima_visita: 1 }).limit(LISTA_DASH).toArray(),         // los que más llevan esperando su última visita primero
  ]);
  const h = p.hoy;
  const fila = c => ({ id: c._id, nombre: c.nombre, dias: c.ultima_visita ? E.diasDesde(c.ultima_visita) : null, puntos: c.puntos });
  res.json({
    ok: true, rango: { ini, fin: hoy, bucket },
    total_clientes: totalClientes,
    hoy: { visitas: h.visitas, unicos: h.unicos, registros: h.registros },
    periodo: { registros: p.registros, visitas: p.visitas, unicos: p.unicos, canjes: p.canjes },
    anterior: previo && { ini: ant.ini, fin: ant.fin },
    cambio: previo && {
      registros: E.variacion(p.registros, previo.registros),
      visitas: E.variacion(p.visitas, previo.visitas),
      canjes: E.variacion(p.canjes, previo.canjes),
      general: E.variacion(p.calif.general, previo.calif.general),                 // en estrellas (dif), no en porcentaje
    },
    accion: {
      dias_inactivo: DIAS_INACTIVO, meta: META,
      inactivos: { total: nInactivos, lista: inactivos.map(fila) },
      cerca: { total: nCerca, lista: cerca.map(fila) },
    },
    serie: p.serie, horas: p.horas, mapa: p.mapa, calif: p.calif,
  });
}));

// 7b) Lista de clientes con su calificación general promedio; ?q= para buscar (nombre, código, correo o WhatsApp)
//     ?orden=nombre (A–Z, por defecto) | calif (mejor calificados primero) | visita (más tiempo sin venir primero)
const ORDENES = ['nombre', 'calif', 'visita'];
// Promedio y cantidad de calificaciones por cliente; con ids solo de esos clientes, sin ids de todos
const mediasDe = async ids => new Map((await calificaciones.aggregate([
  { $match: { ...(ids && { id: { $in: ids } }), general: { $type: 'number' } } },
  { $group: { _id: '$id', general: { $avg: '$general' }, n: { $sum: 1 } } },
]).toArray()).map(x => [x._id, x]));

app.get('/api/admin/clientes', soloAdmin, ah(async (req, res) => {
  const q = String(req.query.q || '').trim();
  const filtro = q ? filtroBusqueda(q) : {};
  const orden = ORDENES.includes(req.query.orden) ? req.query.orden : 'nombre';
  const total = await clientes.countDocuments(filtro);
  const { pag, paginas } = paginar(req, total);                // 10 por página, también en la búsqueda
  const proy = { projection: { nombre: 1, nombre_norm: 1, ultima_visita: 1 } };
  let pagina, m;
  if (orden === 'nombre') {
    pagina = await clientes.find(filtro, proy).sort({ nombre_norm: 1, _id: 1 }).skip((pag - 1) * POR_PAG).limit(POR_PAG).toArray();
    m = await mediasDe(pagina.map(c => c._id));
  } else {
    // Ordenar por calificación o por última visita exige mirar a todos los clientes (solo nombre y fecha), no solo a los 10 de la página
    const todos = await clientes.find(filtro, proy).toArray();
    if (orden === 'calif') m = await mediasDe(q ? todos.map(c => c._id) : null);
    const filas = todos.map(c => ({ ...c, id: c._id, general: m?.get(c._id)?.general ?? null, n: m?.get(c._id)?.n || 0 }));
    pagina = E.ordenarClientes(filas, orden).slice((pag - 1) * POR_PAG, pag * POR_PAG);
    if (!m) m = await mediasDe(pagina.map(c => c._id));
  }
  res.json({
    ok: true, total, pag, paginas, orden,
    clientes: pagina.map(c => ({
      id: c._id, nombre: c.nombre, general: E.redondear(m.get(c._id)?.general), n: m.get(c._id)?.n || 0,
      dias: c.ultima_visita ? E.diasDesde(c.ultima_visita) : null,       // días desde su última visita (null = nunca ha venido)
    })),
  });
}));

// 7c) Detalle de un cliente: visitas, premios canjeados, calificaciones y comentarios, más lo que se deduce de sus fechas
//     (ritmo y estado, tarjeta, historial, próximo cumpleaños) y el promedio de TODOS los clientes para compararlo.
app.get('/api/admin/cliente/:id', soloAdmin, ah(async (req, res) => {
  const id = idDe(req);
  const c = await clientes.findOne({ _id: id });
  if (!c) return fallo(res, 404, 'Cliente no encontrado.');
  const [movs, cals, todas] = await Promise.all([
    movimientos.find({ id, tipo: { $in: ['VISITA', 'CANJE'] } }, { projection: { fecha: 1, tipo: 1, puntos: 1, vip: 1 } }).sort({ fecha: 1 }).toArray(),
    calificaciones.find({ id }).sort({ fecha: -1 }).toArray(),
    calificaciones.find({ estado: 'CALIFICADA', fecha: { $gte: new Date(Date.now() - 365 * 86400000) } }, { projection: { general: 1, servicio: 1, comida: 1, lugar: 1 } }).toArray(),
  ]);
  const visitas = movs.filter(x => x.tipo === 'VISITA'), canjes = movs.filter(x => x.tipo === 'CANJE');
  const ahora = new Date();
  const sinCalificar = cals.filter(k => k.estado === 'NO_CALIFICO' || (k.estado === 'PENDIENTE' && k.vence <= ahora)).length;
  const cli = completo(c);
  const fv = visitas.map(x => x.fecha), fc = canjes.map(x => x.fecha);
  const fvTarjeta = visitas.filter(x => !x.vip).map(x => x.fecha);      // las visitas VIP ya no llenan tarjetas
  // Un canje cierra la tarjeta si es el de la visita 10 (o lo dejó en cero, en las versiones anteriores); los de las visitas 1, 4 y 7 no la parten
  const fcTarjeta = canjes.filter(x => !x.puntos || x.puntos >= META).map(x => x.fecha);
  const g = E.resumenCalificaciones(todas);                          // solo las cifras: los comentarios de otros clientes no salen de aquí
  res.json({
    ok: true,
    cliente: { ...cli, visitas_totales: visitas.length, primera_visita: visitas[0]?.fecha ?? null },
    canjes: canjes.map(x => x.fecha).reverse(),                    // el más reciente primero
    calif: {
      ...E.resumenCalificaciones(cals), sin_calificar: sinCalificar,
      serie: cals.filter(k => typeof k.general === 'number').map(k => ({ fecha: k.fecha, general: k.general })).reverse().slice(-30),   // de la más antigua a la más reciente
    },
    referidos: await (async () => {                                 // quién lo refirió, a quiénes refirió y cuántas veces compartió
      const lista = await clientes.find({ referido_por: id }).sort({ fecha_referido: 1 }).toArray();
      const por = c.referido_por ? await clientes.findOne({ _id: c.referido_por }) : null;
      return {
        codigo: c.codigo_ref ?? null, compartidos: c.compartidos || 0,
        por: c.referido_por ? { id: c.referido_por, nombre: por?.nombre ?? '(cliente eliminado)', fecha: c.fecha_referido ?? null, via: c.referido_via ?? null } : null,
        lista: lista.map(x => ({ id: x._id, nombre: x.nombre, fecha: x.fecha_referido ?? null, via: x.referido_via ?? null })),
      };
    })(),
    comidas: cals.filter(k => k.estado === 'CALIFICADA' && Array.isArray(k.comio) && k.comio.length).map(k => ({ fecha: k.fecha, comio: k.comio })),   // lo que ha comido en cada visita (la más reciente primero)
    global: { general: g.general, servicio: g.servicio, comida: g.comida, lugar: g.lugar, n: g.n },
    habitos: E.habitosCliente(fv, fc),                              // ritmo, estado, día y hora favoritos, visitas por mes
    tarjeta: E.progresoTarjeta(fvTarjeta, fcTarjeta, META),
    cumple: E.proximoCumple(cli.fecha_nacimiento, E.ymdDe(ahora)),
    historial: [...movs].reverse().slice(0, HISTORIAL_MAX).map(x => ({ fecha: x.fecha, tipo: x.tipo })),   // visitas y canjes, lo último primero
    historial_total: movs.length,
  });
}));

// 7d) Comparativa entre dos periodos.
//     Atajo:         ?atajo=semana | mes | mes-anio   (esta semana vs la pasada, este mes vs el pasado, este mes vs el mismo mes del año pasado)
//     Personalizado: ?a_ini=&a_fin=&b_ini=&b_fin=     (AAAA-MM-DD, extremos incluidos)
//     ?igualar=0 apaga «Igualar días transcurridos» (por defecto encendido): si un periodo está en curso, el otro se corta
//     a los mismos días, para no comparar «2 días de esta semana» contra «7 de la pasada».
const MAX_DIAS_COMPARAR = 800;
app.get('/api/admin/comparar', soloAdmin, ah(async (req, res) => {
  const hoy = E.ymdDe(new Date());
  const igualar = req.query.igualar !== '0';
  const atajo = String(req.query.atajo || '');
  let pedidoA, pedidoB;
  if (atajo) {
    const r = E.rangosAtajo(atajo, hoy);
    if (!r) return fallo(res, 400, 'Elige una de las comparaciones disponibles.');
    pedidoA = r.a; pedidoB = r.b;
  } else {
    const { a_ini, a_fin, b_ini, b_fin } = req.query;
    if (![a_ini, a_fin, b_ini, b_fin].every(E.ymdValido)) return fallo(res, 400, 'Elige las fechas «desde» y «hasta» de los dos periodos.');
    pedidoA = { ini: a_ini, fin: a_fin }; pedidoB = { ini: b_ini, fin: b_fin };
    for (const p of [pedidoA, pedidoB]) {
      if (p.ini > p.fin) return fallo(res, 400, 'En cada periodo, «desde» no puede ser posterior a «hasta».');
      if (p.ini > hoy) return fallo(res, 400, 'Un periodo no puede empezar en el futuro.');
      if (E.diasEntre(p.ini, p.fin) > MAX_DIAS_COMPARAR) return fallo(res, 400, 'Cada periodo puede abarcar como máximo unos dos años.');
    }
  }
  const c = E.prepararComparacion(pedidoA, pedidoB, hoy, igualar);
  const bucket = c.dias > 62 ? 'mes' : 'dia';                        // periodos largos → un punto por mes en la gráfica
  const armar = async p => {
    const r = await cargarPeriodo(p.ini, p.fin, bucket);
    return {
      ini: p.ini, fin: p.fin, fin_pedido: p.fin_pedido, en_curso: p.en_curso, dias: p.dias,
      registros: r.registros, visitas: r.visitas, unicos: r.unicos, canjes: r.canjes, horas: r.horas, calif: r.calif,
      dia_fuerte: E.diaFuerte(r.mapa), serie: r.serie,                // la serie día a día (o mes a mes) alimenta la gráfica de líneas
    };
  };
  const [A, B] = await Promise.all([armar(c.a), armar(c.b)]);
  res.json({ ok: true, atajo: atajo || null, igualar, recortado: c.recortado, dias: c.dias, bucket, a: A, b: B });
}));

/* Frontend: se sirve la carpeta ./public */
const PUBLIC = path.join(__dirname, 'public');
if (fs.existsSync(PUBLIC)) app.use(express.static(PUBLIC, {
  setHeaders(res, archivo) {
    if (/\.html?$/.test(archivo)) res.setHeader('Cache-Control', 'no-cache');                                    // la página siempre revisa si cambió
    else if (/[\\/]vendor[\\/]|logo\.webp$/.test(archivo)) res.setHeader('Cache-Control', 'public, max-age=2592000');   // librerías y logo: 30 días
    else res.setHeader('Cache-Control', 'public, max-age=600');                                                    // estilos y scripts propios: 10 min
  },
}));

app.use('/api', (req, res) => fallo(res, 404, 'Ruta no encontrada.'));
app.use((err, req, res, next) => {           // JSON mal formado u otros errores
  if (err.type === 'entity.parse.failed') return fallo(res, 400, 'JSON inválido.');
  console.error(err);
  fallo(res, 500, 'Error interno del servidor.');
});

/* ================= Arranque ================= */
// Cifra automáticamente a los clientes que aún tienen sus datos en claro (versiones anteriores). Es seguro repetirla:
// solo toca a quienes no tienen todavía el hash (correo_h). Los datos ya cifrados no se modifican.
async function migrarCifrado() {
  const pendientes = await clientes.find({ correo_h: { $exists: false } }).toArray();
  for (const c of pendientes) {
    const whatsapp = K.descifrar(c.whatsapp, 'whatsapp'), correo = K.descifrar(c.correo, 'correo');
    const nacimiento = K.descifrar(c.fecha_nacimiento, 'fecha_nacimiento');
    if (!whatsapp || !correo) { console.warn(`⚠️  Cliente ${c._id} sin WhatsApp o correo: no se migró.`); continue; }
    await clientes.updateOne({ _id: c._id }, { $set: sensibles({ whatsapp, correo, nacimiento, nombre_norm: c.nombre_norm || sinTildes(c.nombre) }) });
  }
  if (pendientes.length) console.log(`🔐 Datos personales cifrados: ${pendientes.length} cliente(s) migrados.`);
  // Los índices únicos antiguos (sobre el dato en claro) ya no sirven
  for (const nombre of ['correo_1', 'whatsapp_1']) await clientes.dropIndex(nombre).catch(() => {});
}

// Primera vez: si la base aún no tiene contraseña del dueño o PIN de caja, se siembran desde el .env (ADMIN_PASSWORD / STAFF_PIN).
// Si el .env no trae valores válidos, el servidor no arranca y te dice cómo crearlos con «npm run reset-admin».
async function prepararCredenciales() {
  const [adm, caja] = await Promise.all([C.obtener(credenciales, C.ID_ADMIN), C.obtener(credenciales, C.ID_CAJA)]);
  const problemas = [], sembrados = [];
  if (!adm?.hash) {
    const v = C.validarClaveAdmin(SEMILLA_ADMIN);
    if (v.ok) { await C.fijarSecreto(credenciales, C.ID_ADMIN, SEMILLA_ADMIN); sembrados.push('contraseña del dueño'); }
    else problemas.push(SEMILLA_ADMIN ? 'ADMIN_PASSWORD del .env no sirve: ' + v.error : 'Falta la contraseña del dueño (ADMIN_PASSWORD).');
  }
  if (!caja?.hash) {
    const v = C.validarPinCaja(SEMILLA_CAJA);
    if (v.ok) { await C.fijarSecreto(credenciales, C.ID_CAJA, SEMILLA_CAJA); sembrados.push('PIN de caja'); }
    else problemas.push(SEMILLA_CAJA ? 'STAFF_PIN del .env no sirve: ' + v.error : 'Falta el PIN de caja (STAFF_PIN).');
  }
  if (problemas.length) {
    console.error('❌ No hay claves de acceso válidas todavía:\n   - ' + problemas.join('\n   - '));
    console.error('   Solución rápida (desde tu PC): npm run reset-admin   → crea la contraseña del dueño, el PIN de caja y el código de recuperación.');
    process.exit(1);
  }
  if (sembrados.length) {
    await auditoria.insertOne({ fecha: new Date(), accion: 'CREDENCIALES_INICIALES', ip: 'servidor', detalle: sembrados.join(', ') });
    console.log(`🔑 Claves iniciales guardadas con hash en la base (${sembrados.join(' y ')}).`);
  }
  if ((SEMILLA_ADMIN || SEMILLA_CAJA) && !sembrados.length)
    console.log('ℹ️  Las claves ya viven (con hash) en la base de datos. Puedes borrar STAFF_PIN y ADMIN_PASSWORD de tu .env: ya no se usan.');
}

const mongo = new MongoClient(MONGODB_URI);
(async () => {
  await mongo.connect();
  const db = mongo.db(MONGODB_DB);
  clientes = db.collection('clientes');
  movimientos = db.collection('movimientos');
  calificaciones = db.collection('calificaciones');
  auditoria = db.collection('auditoria');
  credenciales = db.collection('credenciales');
  await prepararCredenciales();
  await migrarCifrado();
  // Correo y WhatsApp repetidos se detectan por su hash (los campos reales están cifrados)
  await clientes.createIndex({ correo_h: 1 }, { unique: true, partialFilterExpression: { correo_h: { $type: 'string' } } });
  await clientes.createIndex({ whatsapp_h: 1 }, { unique: true, partialFilterExpression: { whatsapp_h: { $type: 'string' } } });
  await clientes.createIndex({ rec_h: 1 });
  await clientes.createIndex({ codigo_ref: 1 }, { unique: true, partialFilterExpression: { codigo_ref: { $type: 'string' } } });   // código de referido
  await clientes.createIndex({ referido_por: 1 });               // quiénes refirió cada cliente
  await clientes.createIndex({ nombre_norm: 1 });
  await clientes.createIndex({ fecha_registro: 1 });            // panel admin: nuevos por periodo y primer registro
  await clientes.createIndex({ ultima_visita: 1 });             // panel admin: clientes que llevan días sin venir
  await auditoria.createIndex({ fecha: -1 });
  await movimientos.createIndex({ fecha: -1 });
  await movimientos.createIndex({ tipo: 1, fecha: -1 });        // panel admin: visitas y canjes por periodo
  await movimientos.createIndex({ id: 1, fecha: 1 });          // historial de un cliente (panel admin)
  await calificaciones.createIndex({ fecha: -1 });
  await calificaciones.createIndex({ id: 1, estado: 1 });
  console.log('🍃 Conectado a MongoDB Atlas');
  app.listen(PORT, () => console.log(`🔥 Puta Delicia BBQ API lista en http://localhost:${PORT}`));
})().catch(e => { console.error('❌ No se pudo conectar a MongoDB:', e.message); process.exit(1); });

process.on('SIGTERM', async () => { await mongo.close(); process.exit(0); });   // deploys en Render/Railway
