'use strict';
// Caja: buscar clientes, sumar visitas y canjear premios
const rutas = require('express').Router();
const L = require('../lib/limite');
const P = require('../lib/premios');
const { MIN_ENTRE_VISITAS } = require('../lib/config');
const { clientes, movimientos, calificaciones } = require('../lib/db');
const { ah, fallo, idDe } = require('../lib/http');
const { soloStaff, soloSede, soloAdmin } = require('../lib/acceso');
const { filtroBusqueda, completo } = require('../lib/clientes');
const { abrirCalificacion } = require('../lib/calificaciones');
const { aplicarBonosPendientes } = require('../lib/referidos');
const { registrar, auditar } = require('../lib/registros');
const { nombreSede } = require('../lib/sedes');

const { META } = P;

const limBuscar = L.limitar('buscar', { max: 60, ventanaMs: 60000 });

// Comprueba el PIN de caja y dice de qué sede es (null = contraseña del dueño)
rutas.post('/api/verificar-pin', soloStaff, (req, res) =>
  res.json({ ok: true, sede: nombreSede(req.sede) }),
);

// Busca por código, correo, WhatsApp o nombre
rutas.get(
  '/api/buscar',
  limBuscar,
  soloStaff,
  ah(async (req, res) => {
    const q = String(req.query.q || '').trim();
    if (q.length < 3) return fallo(res, 400, 'Escribe al menos 3 caracteres.');
    const r = await clientes.find(filtroBusqueda(q)).limit(5).toArray();
    res.json({ ok: true, resultados: r.map(c => completo(c)) });
  }),
);

// Suma una visita; cada cambio es una sola operación para no sumar doble
rutas.post(
  '/api/sumar-punto',
  soloSede,
  ah(async (req, res) => {
    const id = idDe(req);
    const { sede } = req;
    const reciente = MIN_ENTRE_VISITAS
      ? [
          { ultima_visita: null },
          { ultima_visita: { $lte: new Date(Date.now() - MIN_ENTRE_VISITAS * 60000) } },
        ]
      : null;

    // Cliente VIP Gold: la visita hace crecer su torito
    const filtroVip = { _id: id, vip: true };
    if (reciente) filtroVip.$or = reciente;
    const v = await clientes.findOneAndUpdate(
      filtroVip,
      {
        $set: { ultima_visita: new Date(), ultima_sede: sede },
        $inc: { vip_visitas: 1 },
        $addToSet: { sedes: sede },
      },
      { returnDocument: 'after' },
    );
    if (v) {
      await registrar(v, 'VISITA', `VIP Gold: ${P.VIP.descuento}% de descuento en la cuenta`, { vip: true, sede });
      await abrirCalificacion(v, sede);
      return res.json({ ok: true, sede: nombreSede(sede), cliente: completo(v), premio_listo: false, vip: true });
    }

    // Cliente con tarjeta: no suma si está completa o hay un premio sin entregar
    const filtro = { _id: id, puntos: { $lt: META }, premio_listo: { $ne: true }, vip: { $ne: true } };
    if (reciente) filtro.$or = reciente;

    const c = await clientes.findOneAndUpdate(
      filtro,
      [
        {
          $set: {
            puntos: { $add: ['$puntos', 1] },
            ultima_visita: new Date(),
            premio_listo: { $in: [{ $add: ['$puntos', 1] }, P.HITOS] },
            ultima_sede: sede,
            sedes: { $setUnion: [{ $ifNull: ['$sedes', []] }, [sede]] },
            // Solo la primera visita define dónde se cuenta como cliente nuevo
            primera_sede: {
              $cond: [
                { $eq: [{ $ifNull: ['$ultima_visita', null] }, null] },
                sede,
                { $ifNull: ['$primera_sede', null] },
              ],
            },
          },
        },
      ],
      { returnDocument: 'after' },
    );

    // No se sumó: explica el motivo
    if (!c) {
      const ex = await clientes.findOne({ _id: id });
      if (!ex) return fallo(res, 404, 'Cliente no encontrado.');
      if (ex.premio_listo)
        return fallo(
          res,
          409,
          `Este cliente tiene un premio listo (${P.premioPendiente(ex).corto}). Entrégalo y cánjealo antes de sumar la siguiente visita.`,
        );
      if (ex.puntos >= META && !ex.vip) return fallo(res, 409, 'Este cliente ya completó la tarjeta.');
      return fallo(res, 429, `Ya se sumó una visita hace menos de ${MIN_ENTRE_VISITAS} minutos.`);
    }
    await registrar(
      c,
      'VISITA',
      c.premio_listo ? `Premio listo para canjear: ${P.premioPendiente(c).nombre}` : '',
      { sede },
    );
    await abrirCalificacion(c, sede);
    res.json({ ok: true, sede: nombreSede(sede), cliente: completo(c), premio_listo: c.premio_listo });
  }),
);

// Entrega el premio listo; el de la última visita lo convierte en VIP Gold
rutas.post(
  '/api/canjear-premio',
  soloSede,
  ah(async (req, res) => {
    const id = idDe(req);
    let c = await clientes.findOneAndUpdate(
      { _id: id, premio_listo: true, puntos: { $gte: META }, vip: { $ne: true } },
      {
        $set: { premio_listo: false, vip: true, vip_visitas: 0, vip_desde: new Date() },
        $inc: { canjes: 1 },
      },
      { returnDocument: 'after' },
    );
    let premio = c ? P.premioDe(META) : null;
    if (!c) {
      c = await clientes.findOneAndUpdate(
        { _id: id, premio_listo: true },
        { $set: { premio_listo: false }, $inc: { canjes: 1 } },
        { returnDocument: 'after' },
      );
      premio = c ? (P.premioDe(c.puntos) ?? P.PREMIO_GENERICO) : null;
    }
    if (!c) {
      const ex = await clientes.findOne({ _id: id });
      if (ex?.vip)
        return fallo(
          res,
          409,
          `Este cliente es VIP Gold: ya no tiene canjes. Aplícale el ${P.VIP.descuento}% de descuento en la cuenta.`,
        );
      return ex
        ? fallo(
            res,
            409,
            `Este cliente no tiene ningún premio listo (lleva ${ex.puntos} de ${META} visitas).`,
          )
        : fallo(res, 404, 'Cliente no encontrado.');
    }
    await registrar(c, 'CANJE', `Premio entregado: ${premio.nombre}${c.vip ? ' · Pasa a VIP Gold' : ''}`, {
      sede: req.sede,
    });
    if (c.bonos_ref > 0) c = await aplicarBonosPendientes(c);
    res.json({ ok: true, cliente: completo(c), premio: premio.nombre, vip_nuevo: !!c.vip });
  }),
);

// Elimina un cliente y todo su historial (dueño)
rutas.post(
  '/api/eliminar-cliente',
  soloAdmin,
  ah(async (req, res) => {
    const id = idDe(req);
    const r = await clientes.deleteOne({ _id: id });
    if (!r.deletedCount) return fallo(res, 404, 'Cliente no encontrado.');
    await movimientos.deleteMany({ id });
    await calificaciones.deleteMany({ id });
    auditar(req, 'ELIMINAR_CLIENTE', id);
    res.json({ ok: true });
  }),
);

module.exports = rutas;
