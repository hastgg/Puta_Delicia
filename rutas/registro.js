'use strict';
// Registro de clientes y recuperación de tarjeta
const rutas = require('express').Router();
const K = require('../lib/cripto');
const L = require('../lib/limite');
const { clientes } = require('../lib/db');
const { ah, fallo } = require('../lib/http');
const { sensibles, completo, publico } = require('../lib/clientes');
const { bonoPorReferir } = require('../lib/referidos');
const { registrar } = require('../lib/registros');
const {
  CODIGO_REF_OK,
  nuevoId,
  nuevoCodigoRef,
  normWhats,
  parseNacimiento,
  sinTildes,
} = require('../lib/texto');

const HORA = 3600000;
const M15 = 15 * 60000;
const CODIGO_REPETIDO = 11000;

const YA_MIEMBRO =
  'Ya eres miembro. Usa «Recupera tu tarjeta» con tu nombre y los últimos 4 dígitos de tu WhatsApp.';
const limRegistro = L.limitar('registro', { max: 20, ventanaMs: HORA });
const limRegistro409 = L.limitar('registro409', { max: 8, ventanaMs: HORA, soloFallos: true });

// Crea la tarjeta de un cliente nuevo
rutas.post(
  '/api/registro',
  limRegistro,
  limRegistro409,
  ah(async (req, res) => {
    const b = req.body || {};
    const nombre = String(b.nombre || '')
      .trim()
      .replace(/\s+/g, ' ');
    const correo = String(b.correo || '')
      .trim()
      .toLowerCase();
    const whatsapp = normWhats(b.whatsapp);
    const acepta = b.acepta_notificaciones === true || b.acepta_notificaciones === 'true';
    const terminos = b.acepta_terminos === true || b.acepta_terminos === 'true';

    if (nombre.length < 3 || nombre.length > 80) return fallo(res, 400, 'Escribe tu nombre completo.');
    if (!whatsapp) return fallo(res, 400, 'Escribe un WhatsApp válido.');
    if (!/^\S+@\S+\.\S+$/.test(correo) || correo.length > 120)
      return fallo(res, 400, 'Escribe un correo válido.');
    if (!terminos) return fallo(res, 400, 'Debes aceptar los términos y condiciones.');

    const nac = parseNacimiento(b.fecha_nacimiento);
    if (!nac.ok) return fallo(res, 400, 'Escribe una fecha de nacimiento válida.');

    // Quién lo invitó; un código inexistente no impide registrarse
    const refIn = String(b.ref || '')
      .trim()
      .toUpperCase();
    const quien = CODIGO_REF_OK.test(refIn) ? await clientes.findOne({ codigo_ref: refIn }) : null;

    const base = {
      nombre,
      nombre_norm: sinTildes(nombre),
      acepta_notificaciones: acepta,
      ...sensibles({ whatsapp, correo, nacimiento: nac.valor, nombre_norm: sinTildes(nombre) }),
      acepta_terminos: true,
      fecha_aceptacion_terminos: new Date(),
      puntos: 0,
      premio_listo: false,
      canjes: 0,
      fecha_registro: new Date(),
      ultima_visita: null,
      compartidos: 0,
      ...(quien
        ? { referido_por: quien._id, fecha_referido: new Date(), referido_via: 'link' }
        : { ref_pendiente: true }),
    };
    // Si el código generado ya existe, prueba con otro
    for (let i = 0; i < 5; i++) {
      const doc = { _id: nuevoId(), codigo_ref: nuevoCodigoRef(), ...base };
      try {
        await clientes.insertOne(doc);
        await registrar(doc, 'REGISTRO', acepta ? 'Acepta notificaciones' : 'No acepta notificaciones');
        if (quien) {
          await registrar(doc, 'REFERIDO', `Referido por ${quien.nombre} (${quien._id}) · por enlace`);
          await bonoPorReferir(quien._id, doc);
        }
        return res.status(201).json({ ok: true, cliente: completo(doc, true), qr: doc._id });
      } catch (e) {
        if (e.code !== CODIGO_REPETIDO) throw e;
        const k = Object.keys(e.keyPattern || {})[0] || '';
        if (k === 'correo_h' || k === 'whatsapp_h' || /correo_h|whatsapp_h/.test(String(e.message)))
          return fallo(res, 409, YA_MIEMBRO);
      }
    }
    fallo(res, 500, 'No se pudo generar tu código. Intenta de nuevo.');
  }),
);

// Recupera la tarjeta con el nombre y los últimos 4 dígitos del WhatsApp
rutas.post(
  '/api/recuperar',
  ah((req, res) => L.enTurno('recuperar-tarjeta:' + req.ip, () => recuperarTarjeta(req, res))),
);

async function recuperarTarjeta(req, res) {
  const clave = 'recuperar-tarjeta:' + req.ip;
  if (L.bloqueado(clave, 10)) return fallo(res, 429, 'Demasiados intentos. Espera 15 minutos.');

  const nombre = sinTildes(req.body?.nombre);
  const ult = String(req.body?.ultimos4 || '').replace(/\D/g, '');

  const coincide =
    nombre.length >= 3 && ult.length === 4
      ? await clientes
          .find({ rec_h: K.hash('rec', nombre + '|' + ult) })
          .limit(2)
          .toArray()
      : [];

  // Acertar no borra los fallos: con la tarjeta propia no se pueden buscar las de otros
  if (coincide.length === 1) return res.json({ ok: true, cliente: publico(coincide[0]) });
  L.sumar(clave, M15);
  fallo(
    res,
    404,
    coincide.length > 1
      ? 'Hay más de un miembro con esos datos. Pide ayuda en caja.'
      : 'No encontramos un miembro con esos datos. Revisa tu nombre y los últimos 4 dígitos.',
  );
}

module.exports = rutas;
