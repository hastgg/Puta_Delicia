'use strict';
// Cifrado de datos personales con la clave DATA_KEY; sin ella no se pueden recuperar
const crypto = require('crypto');

const PREFIJO = 'v1:';
let kEnc = null;
let kHash = null;

// Deriva una clave para cifrar y otra para los hashes
function iniciar(claveBase64) {
  const raw = Buffer.from(String(claveBase64 || ''), 'base64');
  if (raw.length !== 32)
    throw new Error('DATA_KEY debe ser 32 bytes en base64. Genera una con: node scripts/generar-clave.js');

  kEnc = Buffer.from(crypto.hkdfSync('sha256', raw, Buffer.alloc(0), 'pd-cifrado-v1', 32));
  kHash = Buffer.from(crypto.hkdfSync('sha256', raw, Buffer.alloc(0), 'pd-hash-v1', 32));
}

const estaCifrado = v => typeof v === 'string' && v.startsWith(PREFIJO);

// AES-256-GCM; el nombre del campo impide usar el valor en otro campo
function cifrar(valor, campo) {
  if (valor === null || valor === undefined || valor === '') return valor ?? null;
  if (estaCifrado(valor)) return valor;
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', kEnc, iv);
  c.setAAD(Buffer.from(campo));
  const ct = Buffer.concat([c.update(String(valor), 'utf8'), c.final()]);
  return PREFIJO + Buffer.concat([iv, c.getAuthTag(), ct]).toString('base64');
}

// Un valor sin cifrar (datos antiguos) se devuelve igual
function descifrar(valor, campo) {
  if (!estaCifrado(valor)) return valor ?? null;
  const b = Buffer.from(valor.slice(PREFIJO.length), 'base64');
  const d = crypto.createDecipheriv('aes-256-gcm', kEnc, b.subarray(0, 12));
  d.setAAD(Buffer.from(campo));
  d.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
}

// Hash con clave: permite buscar un dato sin guardarlo a la vista
const hash = (contexto, valor) =>
  crypto
    .createHmac('sha256', kHash)
    .update(contexto + '\u0000' + String(valor))
    .digest('hex');

module.exports = { iniciar, cifrar, descifrar, hash, estaCifrado };
