'use strict';
// Calificación de cada visita: se abre al sumarla y vence a los minutos configurados
const { calificaciones } = require('./db');
const { MIN_PARA_CALIFICAR } = require('./config');

async function abrirCalificacion(c, sede) {
  const ahora = new Date();
  // La visita anterior sin calificar queda cerrada
  await calificaciones.updateMany({ id: c._id, estado: 'PENDIENTE' }, { $set: { estado: 'NO_CALIFICO' } });
  await calificaciones.insertOne({
    fecha: ahora,
    id: c._id,
    nombre: c.nombre,
    visita: c.puntos,
    sede,
    estado: 'PENDIENTE',
    vence: new Date(ahora.getTime() + MIN_PARA_CALIFICAR * 60000),
  });
}
const pendienteDe = id => calificaciones.findOne({ id, estado: 'PENDIENTE', vence: { $gt: new Date() } });

// Estado que se muestra en los reportes (sin estado = calificación antigua)
const estadoDe = (k, ahora) =>
  !k.estado || k.estado === 'CALIFICADA'
    ? 'Calificó'
    : k.estado === 'PENDIENTE' && k.vence > ahora
      ? 'Pendiente'
      : 'No calificó';

module.exports = { abrirCalificacion, pendienteDe, estadoDe };
