'use strict';
// Formato, validación y enmascarado de textos
const crypto = require('crypto');

// Fecha en hora de Bogotá: 2026-11-15 14:30:00
const fmt = d => (d ? new Date(d).toLocaleString('sv-SE', { timeZone: 'America/Bogota' }) : '');

// Códigos: tarjeta (PD-XXXXXX) y referido (REF-XXXXXX, sin letras que se confundan)
const ALFABETO_REF = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const nuevoCodigoRef = () =>
  'REF-' + Array.from(crypto.randomBytes(6), b => ALFABETO_REF[b % ALFABETO_REF.length]).join('');
const nuevoId = () => 'PD-' + crypto.randomBytes(3).toString('hex').toUpperCase();

const CODIGO_REF_OK = /^[A-Z0-9-]{4,20}$/;

// Minúsculas, sin tildes ni espacios repetidos
const sinTildes = t =>
  String(t || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
const escaparRegex = t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const primerNombre = n =>
  String(n || '')
    .trim()
    .split(/\s+/)[0] || '';

// WhatsApp solo con dígitos; al celular colombiano le agrega el 57
const normWhats = raw => {
  let d = String(raw || '').replace(/\D/g, '');
  if (d.length === 10 && d.startsWith('3')) d = '57' + d;
  return d.length >= 10 && d.length <= 15 ? d : null;
};

// Fecha de nacimiento opcional AAAA-MM-DD: devuelve { ok, valor }
function parseNacimiento(raw) {
  const s = String(raw || '').trim();
  if (!s) return { ok: true, valor: null };
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return { ok: false };
  const y = +m[1];
  const mo = +m[2];
  const d = +m[3];
  const f = new Date(Date.UTC(y, mo - 1, d));
  const hoy = new Date();
  const real = f.getUTCFullYear() === y && f.getUTCMonth() === mo - 1 && f.getUTCDate() === d;
  if (!real || f > hoy || y < hoy.getUTCFullYear() - 110) return { ok: false };
  return { ok: true, valor: s };
}

// Datos personales ocultos: 573*******67, a***@gmail.com, J*** P***
const maskWhats = w => (w && w.length > 5 ? w.slice(0, 3) + '*'.repeat(w.length - 5) + w.slice(-2) : w || '');
const maskCorreo = c => {
  const [u, d] = String(c || '').split('@');
  return d ? u[0] + '***@' + d : '';
};
const maskNombre = n =>
  String(n || '')
    .split(' ')
    .filter(Boolean)
    .map(p => p[0] + '***')
    .join(' ');
const maskNac = n => (n ? '****-**-**' : '');

module.exports = {
  fmt,
  nuevoId,
  nuevoCodigoRef,
  CODIGO_REF_OK,
  sinTildes,
  escaparRegex,
  primerNombre,
  normWhats,
  parseNacimiento,
  maskWhats,
  maskCorreo,
  maskNombre,
  maskNac,
};
