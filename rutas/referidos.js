'use strict';
// Compartir el código propio y usar el de quien te invitó
const rutas = require('express').Router();
const L = require('../lib/limite');
const { clientes } = require('../lib/db');
const { ah, fallo, idDe } = require('../lib/http');
const { referenciaDe, bonoPorReferir } = require('../lib/referidos');
const { registrar } = require('../lib/registros');
const { CODIGO_REF_OK } = require('../lib/texto');

const M15 = 15 * 60000;

const limReferido = L.limitar('referido', { max: 20, ventanaMs: M15, soloFallos: true });
const limCompartir = L.limitar('compartir', { max: 60, ventanaMs: M15 });

// Cuenta cada toque en «Compartir»
rutas.post(
  '/api/compartir',
  limCompartir,
  ah(async (req, res) => {
    const c = await clientes.findOneAndUpdate(
      { _id: idDe(req) },
      { $inc: { compartidos: 1 } },
      { returnDocument: 'after' },
    );
    if (!c) return fallo(res, 404, 'Cliente no encontrado.');
    await registrar(c, 'COMPARTIR', `Veces que ha compartido: ${c.compartidos}`);
    res.json({ ok: true, compartidos: c.compartidos });
  }),
);

// Guarda quién lo refirió (una sola vez)
rutas.post(
  '/api/referido',
  limReferido,
  ah(async (req, res) => {
    const id = idDe(req);
    const codigo = String(req.body?.codigo || '')
      .trim()
      .toUpperCase();
    if (!CODIGO_REF_OK.test(codigo)) return fallo(res, 400, 'Escribe un código válido, como REF-ABC123.');
    const yo = await clientes.findOne({ _id: id });
    if (!yo) return fallo(res, 404, 'Cliente no encontrado.');
    if (yo.referido_por || yo.ref_pendiente !== true)
      return fallo(res, 409, 'Ya tienes registrado quién te refirió.');
    const quien = await clientes.findOne({ codigo_ref: codigo });
    if (!quien) return fallo(res, 404, 'No encontramos ese código. Revisa que esté bien escrito.');
    if (quien._id === id) return fallo(res, 400, 'No puedes usar tu propio código.');
    if (quien.referido_por === id)
      return fallo(res, 409, 'Esa persona llegó por tu referido, no puede ser al revés.');
    // Solo guarda si aún no tenía referido
    const c = await clientes.findOneAndUpdate(
      { _id: id, referido_por: { $exists: false }, ref_pendiente: true },
      {
        $set: { referido_por: quien._id, fecha_referido: new Date(), referido_via: 'codigo' },
        $unset: { ref_pendiente: '' },
      },
      { returnDocument: 'after' },
    );
    if (!c) return fallo(res, 409, 'Ya tienes registrado quién te refirió.');
    await registrar(c, 'REFERIDO', `Referido por ${quien.nombre} (${quien._id}) · por código`);
    await bonoPorReferir(quien._id, c);
    res.json({ ok: true, ref: await referenciaDe(c) });
  }),
);

// Cierra la pregunta «¿Te invitó alguien?»
rutas.post(
  '/api/referido/omitir',
  limCompartir,
  ah(async (req, res) => {
    const c = await clientes.findOneAndUpdate(
      { _id: idDe(req) },
      { $unset: { ref_pendiente: '' } },
      { returnDocument: 'after' },
    );
    if (!c) return fallo(res, 404, 'Cliente no encontrado.');
    res.json({ ok: true, ref: await referenciaDe(c) });
  }),
);

module.exports = rutas;
