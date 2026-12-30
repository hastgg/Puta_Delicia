'use strict';
// Datos de un cliente: cifrado, búsqueda y lo que se envía a cada pantalla
const K = require('./cripto');
const P = require('./premios');
const { sinTildes, escaparRegex, normWhats } = require('./texto');

// Datos personales cifrados, con un hash para buscarlos
const sensibles = ({ whatsapp, correo, nacimiento, nombre_norm }) => ({
  whatsapp: K.cifrar(whatsapp, 'whatsapp'),
  whatsapp_h: K.hash('whatsapp', whatsapp),
  correo: K.cifrar(correo, 'correo'),
  correo_h: K.hash('correo', correo),
  fecha_nacimiento: K.cifrar(nacimiento, 'fecha_nacimiento'),
  cumple_md: K.cifrar(nacimiento ? nacimiento.slice(5) : null, 'cumple_md'),
  rec_h: K.hash('rec', nombre_norm + '|' + whatsapp.slice(-4)),
});

// Cliente con sus datos personales descifrados
const abrir = c => ({
  ...c,
  whatsapp: K.descifrar(c.whatsapp, 'whatsapp'),
  correo: K.descifrar(c.correo, 'correo'),
  fecha_nacimiento: K.descifrar(c.fecha_nacimiento, 'fecha_nacimiento'),
});

// Filtro por código, correo, WhatsApp o nombre
function filtroBusqueda(q) {
  const w = normWhats(q);
  const or = [{ _id: q.toUpperCase() }, { nombre_norm: { $regex: escaparRegex(sinTildes(q)) } }];
  if (/^\S+@\S+\.\S+$/.test(q)) or.push({ correo_h: K.hash('correo', q.toLowerCase()) });
  if (w) or.push({ whatsapp_h: K.hash('whatsapp', w) });
  return { $or: or };
}

// Perfil completo; ocultarPremios = true cuando lo ve el cliente
const completo = (c, ocultarPremios = false) => {
  const a = abrir(c);
  return {
    id: a._id,
    nombre: a.nombre,
    whatsapp: a.whatsapp,
    correo: a.correo,
    acepta_notificaciones: a.acepta_notificaciones,
    puntos: a.puntos,
    premio_listo: a.premio_listo,
    canjes: a.canjes,
    fecha_nacimiento: a.fecha_nacimiento ?? null,
    fecha_registro: a.fecha_registro,
    ultima_visita: a.ultima_visita,
    meta: P.META,
    premio: P.premioPendiente(a),
    premios: ocultarPremios ? P.VISITAS_PREMIO : P.PREMIOS,
    vip: P.vipDe(a),
  };
};

// Datos mínimos de la tarjeta, sin contacto
const publico = c => ({
  id: c._id,
  nombre: c.nombre,
  puntos: c.puntos,
  meta: P.META,
  premio_listo: c.premio_listo,
  premio: P.premioPendiente(c),
  premios: P.VISITAS_PREMIO,
  vip: P.vipDe(c),
});

module.exports = { sensibles, abrir, filtroBusqueda, completo, publico };
