'use strict';
// Contraseña del dueño, PIN de caja y código de recuperación (se guardan solo con hash)
const crypto = require('crypto');
const { SEDES } = require('./sedes');

const ID_ADMIN = 'admin';
// El PIN de cada sede se guarda aparte
const idCaja = sede => 'caja-' + sede;

/* ===== Hash ===== */

const scrypt = (secreto, sal) =>
  new Promise((ok, no) =>
    crypto.scrypt(String(secreto).normalize('NFKC'), sal, 64, { N: 16384, r: 8, p: 1 }, (e, k) =>
      e ? no(e) : ok(k),
    ),
  );

async function hashear(secreto) {
  const sal = crypto.randomBytes(16);
  return 's1$' + sal.toString('base64') + '$' + (await scrypt(secreto, sal)).toString('base64');
}

async function verificar(secreto, almacenado) {
  const p = String(almacenado || '').split('$');
  if (p.length !== 3 || p[0] !== 's1') return false;
  const esperado = Buffer.from(p[2], 'base64');
  const k = await scrypt(secreto, Buffer.from(p[1], 'base64'));
  return k.length === esperado.length && crypto.timingSafeEqual(k, esperado);
}

/* ===== Reglas ===== */

const PALABRAS_OBVIAS = [
  'password',
  'passw0rd',
  'contrasena',
  'qwerty',
  'admin',
  'letmein',
  'welcome',
  'bienvenid',
  '123456',
  'abc123',
  'iloveyou',
  'dueno',
];

// Convierte números y símbolos en letras parecidas (p4ssw0rd = password)
const leet = t =>
  t
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/0/g, 'o')
    .replace(/[1!|]/g, 'i')
    .replace(/3/g, 'e')
    .replace(/4|@/g, 'a')
    .replace(/5|\$/g, 's')
    .replace(/7/g, 't');

// ¿Hay n caracteres seguidos en escalera? (1234, dcba)
function haySecuencia(t, n) {
  const s = t.toLowerCase();
  for (let i = 0; i + n <= s.length; i++) {
    let sube = true;
    let baja = true;
    for (let j = 1; j < n; j++) {
      const d = s.charCodeAt(i + j) - s.charCodeAt(i + j - 1);
      if (d !== 1) sube = false;
      if (d !== -1) baja = false;
    }
    if (sube || baja) return true;
  }
  return false;
}

const hayRepetidos = (t, n) => new RegExp('(.)\\1{' + (n - 1) + ',}').test(t);

function validarClaveAdmin(c) {
  const s = typeof c === 'string' ? c : '';
  if (s.length < 10) return { ok: false, error: 'La contraseña debe tener al menos 10 caracteres.' };
  if (s.length > 128)
    return { ok: false, error: 'La contraseña es demasiado larga (máximo 128 caracteres).' };
  if (s !== s.trim()) return { ok: false, error: 'La contraseña no puede empezar ni terminar con espacios.' };
  if (!/[a-z]/.test(s) || !/[A-Z]/.test(s) || !/\d/.test(s) || !/[^A-Za-z0-9]/.test(s))
    return { ok: false, error: 'Usa mayúscula, minúscula, número y un símbolo (por ejemplo * _ - ! #).' };
  if (hayRepetidos(s, 3))
    return { ok: false, error: 'Evita repetir el mismo carácter 3 veces seguidas (aaa, 111).' };
  if (haySecuencia(s, 4)) return { ok: false, error: 'Evita secuencias como 1234 o abcd.' };
  const n = leet(s);
  if (PALABRAS_OBVIAS.some(w => n.includes(w)))
    return { ok: false, error: 'Esa contraseña es demasiado común. Elige otra.' };
  return { ok: true };
}

const PINES_COMUNES = new Set([
  '123456',
  '1234567',
  '12345678',
  '123456789',
  '654321',
  '123123',
  '112233',
  '121212',
  '159753',
  '147258',
  '147258369',
  '696969',
  '123321',
  '101010',
  '202020',
  '111222',
  '123654',
  '456789',
  '789456',
  '000123',
  '654123',
  '987654',
  '102030',
  '112358',
  '520520',
  '246810',
]);

function validarPinCaja(p) {
  const s = typeof p === 'string' ? p : '';
  if (!/^\d+$/.test(s)) return { ok: false, error: 'El PIN de caja solo puede tener números.' };
  if (s.length < 6) return { ok: false, error: 'El PIN de caja debe tener al menos 6 dígitos.' };
  if (s.length > 12) return { ok: false, error: 'El PIN de caja es demasiado largo (máximo 12 dígitos).' };
  const obvio = {
    ok: false,
    error: 'Ese PIN es muy fácil de adivinar (repetidos, secuencias o combinaciones típicas). Elige otro.',
  };
  if (new Set(s).size < 3) return obvio;
  if (haySecuencia(s, 4) || hayRepetidos(s, 4)) return obvio;
  if (PINES_COMUNES.has(s)) return obvio;
  if (s === [...s].reverse().join('')) return obvio;
  for (let per = 1; per <= s.length / 2; per++)
    if (s.length % per === 0 && s === s.slice(0, per).repeat(s.length / per)) return obvio;
  return { ok: true };
}

/* ===== Generadores ===== */
// Sin 0/O ni 1/I, que se confunden
const ALFABETO_CODIGO = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

// Código XXXX-XXXX-XXXX-XXXX
function generarCodigo() {
  const b = crypto.randomBytes(16);
  let t = '';
  for (let i = 0; i < 16; i++) t += ALFABETO_CODIGO[b[i] & 31];
  return t.match(/.{4}/g).join('-');
}

const normalizarCodigo = c =>
  String(c || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
const codigoValido = c =>
  normalizarCodigo(c).length === 16 && [...normalizarCodigo(c)].every(x => ALFABETO_CODIGO.includes(x));

function generarClaveAdmin() {
  const L = 'abcdefghjkmnpqrstuvwxyz';
  const U = 'ABCDEFGHJKMNPQRSTUVWXYZ';
  const D = '23456789';
  const S = '!#$%*+-=?@_';
  const pick = set => set[crypto.randomInt(set.length)];
  for (;;) {
    const ch = [pick(L), pick(U), pick(D), pick(S)];
    const todo = L + U + D + S;
    while (ch.length < 16) ch.push(pick(todo));
    for (let i = ch.length - 1; i > 0; i--) {
      const j = crypto.randomInt(i + 1);
      [ch[i], ch[j]] = [ch[j], ch[i]];
    }
    const c = ch.join('');
    if (validarClaveAdmin(c).ok) return c;
  }
}

function generarPinCaja() {
  for (;;) {
    const p = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
    if (validarPinCaja(p).ok) return p;
  }
}

/* ===== Base de datos ===== */

const obtener = (col, id) => col.findOne({ _id: id });

async function fijarSecreto(col, id, secreto) {
  await col.updateOne(
    { _id: id },
    { $set: { hash: await hashear(secreto), actualizado: new Date() } },
    { upsert: true },
  );
}

// Sede a la que pertenece un PIN, o null
async function sedeDePin(col, pin) {
  const aciertos = await Promise.all(
    SEDES.map(async s => {
      const doc = await obtener(col, idCaja(s.id));
      return !!doc?.hash && verificar(pin, doc.hash);
    }),
  );
  return SEDES[aciertos.indexOf(true)]?.id ?? null;
}

// Código de recuperación nuevo y lo que se guarda de él
async function crearRecuperacion() {
  const codigo = generarCodigo();
  const recuperacion = {
    hash: await hashear(normalizarCodigo(codigo)),
    rid: crypto.randomBytes(8).toString('hex'),
    creado: new Date(),
  };
  return { codigo, recuperacion };
}

const codigoCoincide = async (doc, codigo) =>
  codigoValido(codigo) && verificar(normalizarCodigo(codigo), doc.recuperacion.hash);

// Reemplaza el código de recuperación y lo devuelve
async function nuevoCodigo(col) {
  const { codigo, recuperacion } = await crearRecuperacion();
  await col.updateOne({ _id: ID_ADMIN }, { $set: { recuperacion } }, { upsert: true });
  return codigo;
}

// Cambia la contraseña con el código y entrega uno nuevo; el rid evita usar dos veces el mismo código
async function usarCodigo(col, codigoIngresado, nuevaClave) {
  const doc = await obtener(col, ID_ADMIN);
  if (!doc?.recuperacion) return { ok: false, motivo: 'sin_codigo' };
  if (!(await codigoCoincide(doc, codigoIngresado))) return { ok: false, motivo: 'incorrecto' };
  const { codigo, recuperacion } = await crearRecuperacion();
  const r = await col.updateOne(
    { _id: ID_ADMIN, 'recuperacion.rid': doc.recuperacion.rid },
    { $set: { hash: await hashear(nuevaClave), actualizado: new Date(), recuperacion } },
  );
  if (!r.matchedCount) return { ok: false, motivo: 'usado' };
  return { ok: true, codigo };
}

// Comprueba el código sin gastarlo
async function verificarCodigo(col, codigoIngresado) {
  const doc = await obtener(col, ID_ADMIN);
  if (!doc?.recuperacion?.hash) return false;
  return codigoCoincide(doc, codigoIngresado);
}

module.exports = {
  ID_ADMIN,
  idCaja,
  sedeDePin,
  hashear,
  verificar,
  validarClaveAdmin,
  validarPinCaja,
  generarCodigo,
  generarClaveAdmin,
  generarPinCaja,
  normalizarCodigo,
  codigoValido,
  obtener,
  fijarSecreto,
  nuevoCodigo,
  usarCodigo,
  verificarCodigo,
};
