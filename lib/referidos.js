'use strict';
// Códigos de referido y visitas de regalo por referir
const P = require('./premios');
const { clientes } = require('./db');
const { registrar } = require('./registros');
const { nuevoCodigoRef, primerNombre } = require('./texto');

const CODIGO_REPETIDO = 11000;

// Código del cliente; si no tiene, lo crea
async function asegurarCodigoRef(c) {
  if (c.codigo_ref) return c.codigo_ref;
  for (let i = 0; i < 5; i++) {
    try {
      const cod = nuevoCodigoRef();
      const r = await clientes.updateOne(
        { _id: c._id, codigo_ref: { $exists: false } },
        { $set: { codigo_ref: cod } },
      );
      return r.matchedCount ? cod : ((await clientes.findOne({ _id: c._id }))?.codigo_ref ?? null);
    } catch (e) {
      if (e.code !== CODIGO_REPETIDO) throw e;
    }
  }
  return null;
}

// Datos de referidos que ve el cliente en su tarjeta
async function referenciaDe(c) {
  const codigo = await asegurarCodigoRef(c);
  const [n, por] = await Promise.all([
    clientes.countDocuments({ referido_por: c._id }),
    c.referido_por ? clientes.findOne({ _id: c.referido_por }) : null,
  ]);
  return {
    codigo,
    compartidos: c.compartidos || 0,
    referidos: n,
    referido_por: c.referido_por ? { nombre: primerNombre(por?.nombre) || 'un miembro' } : null,
    preguntar: c.ref_pendiente === true && !c.referido_por,
  };
}

// Suma la visita de regalo; null si hay un premio por canjear o la tarjeta está completa
async function sumarBonoDirecto(id) {
  const v = await clientes.findOneAndUpdate(
    { _id: id, vip: true },
    { $inc: { vip_visitas: 1 } },
    { returnDocument: 'after' },
  );
  if (v) return v;
  return clientes.findOneAndUpdate(
    { _id: id, puntos: { $lt: P.META }, premio_listo: { $ne: true }, vip: { $ne: true } },
    [
      {
        $set: {
          puntos: { $add: ['$puntos', 1] },
          premio_listo: { $in: [{ $add: ['$puntos', 1] }, P.HITOS] },
        },
      },
    ],
    { returnDocument: 'after' },
  );
}

// Premia a quien refirió; si no se puede sumar, la visita queda guardada
async function bonoPorReferir(quienId, referido) {
  const c = await sumarBonoDirecto(quienId);
  if (c)
    return registrar(
      c,
      'BONO_REFERIDO',
      `+1 visita por referir a ${referido.nombre} (${referido._id})${c.premio_listo ? ` · Premio listo: ${P.premioPendiente(c).nombre}` : ''}`,
    );
  const q = await clientes.findOneAndUpdate(
    { _id: quienId },
    { $inc: { bonos_ref: 1 } },
    { returnDocument: 'after' },
  );
  if (q)
    await registrar(
      q,
      'BONO_REFERIDO',
      `Visita por referir a ${referido.nombre} (${referido._id}) guardada: se suma al canjear su premio`,
    );
}

// Suma las visitas guardadas después de un canje
async function aplicarBonosPendientes(c) {
  for (let i = c.bonos_ref || 0; i > 0; i--) {
    const d = await sumarBonoDirecto(c._id);
    if (!d) break;
    await clientes.updateOne({ _id: c._id }, { $inc: { bonos_ref: -1 } });
    await registrar(
      d,
      'BONO_REFERIDO',
      `+1 visita guardada por referir${d.premio_listo ? ` · Premio listo: ${P.premioPendiente(d).nombre}` : ''}`,
    );
    c = d;
  }
  return (await clientes.findOne({ _id: c._id })) ?? c;
}

module.exports = { referenciaDe, bonoPorReferir, aplicarBonosPendientes };
