'use strict';
/**
 * Premios de la tarjeta de fidelización. Es el ÚNICO lugar donde se definen: para cambiar un premio o la visita
 * en que se gana, edita esta lista (la última visita cierra la tarjeta y la reinicia al canjearla).
 *  - visita: en qué visita se gana.
 *  - nombre: cómo se llama el premio (lo ve el cliente y el personal).
 *  - corto:  versión corta para el botón de la caja.
 *  - aviso:  mensaje que ve el cliente en su tarjeta cuando el premio está listo.
 */
const PREMIOS = [
  { visita: 1,  nombre: 'Postre',                        corto: 'Postre',           aviso: '¡Tu postre está listo! Muéstralo en caja.' },
  { visita: 4,  nombre: 'Entrada',                       corto: 'Entrada',          aviso: '¡Tu entrada está lista! Muéstrala en caja.' },
  { visita: 7,  nombre: '25% de descuento en la cuenta', corto: '25% de descuento', aviso: '¡Tienes 25% de descuento en tu cuenta! Muéstralo en caja.' },
  { visita: 10, nombre: '50% de descuento en la cuenta', corto: '50% de descuento', aviso: '¡Tienes 50% de descuento en tu cuenta! Muéstralo en caja.' },
];

const META = PREMIOS[PREMIOS.length - 1].visita;      // visitas de la tarjeta completa
const HITOS = PREMIOS.map(p => p.visita);              // visitas que dan premio: [1, 4, 7, 10]
// Lo que recibe el navegador del cliente: en qué visitas hay premio, SIN decir cuál (el premio se revela al llegar a él)
const VISITAS_PREMIO = PREMIOS.map(p => ({ visita: p.visita }));
// Clientes «a una visita de su siguiente premio». La visita 0 no cuenta: quien aún no ha venido no está «cerca» de nada.
const CERCA = HITOS.filter(h => h > 1).map(h => h - 1);

/**
 * VIP Gold: quien canjea el premio de la visita 10 deja de tener tarjeta de sellos y pasa a VIP Gold de por vida.
 * Ya no hay más canjes: en cada visita se le aplica DESCUENTO % en la cuenta, y su torito crece con cada visita.
 *  - descuento: % que se le aplica en cada visita, para siempre.
 *  - etapas:    nombre del torito según las visitas VIP; `desde` es la visita en que se alcanza. La última etapa es el tope.
 *  - ESCALA:    tamaño del torito (0 a 1) = ESCALA_MIN + (1 - ESCALA_MIN) * visitas / VISITAS_TOPE. Al llegar al tope ya no crece más.
 */
const VIP = {
  descuento: 15,
  etiqueta: 'VIP GOLD',
  etapas: [
    { desde: 0,  nombre: 'Torito' },
    { desde: 5,  nombre: 'Novillo' },
    { desde: 12, nombre: 'Toro' },
    { desde: 25, nombre: 'El Putas de Putas', sombrero: true },   // solo la última etapa lleva sombrero vaquero
  ],
  ESCALA_MIN: 0.38,
  VISITAS_TOPE: 25,
};
const vipEtapa = visitas => [...VIP.etapas].reverse().find(e => (visitas || 0) >= e.desde) ?? VIP.etapas[0];
const vipEscala = visitas => Math.round((VIP.ESCALA_MIN + (1 - VIP.ESCALA_MIN) * Math.min(1, Math.max(0, visitas || 0) / VIP.VISITAS_TOPE)) * 1000) / 1000;
// Lo que se manda a las pantallas de un cliente VIP (o null si no lo es)
const vipDe = c => (c && c.vip ? {
  descuento: VIP.descuento, visitas: c.vip_visitas || 0, desde: c.vip_desde ?? null,
  etapa: vipEtapa(c.vip_visitas).nombre, sombrero: !!vipEtapa(c.vip_visitas).sombrero, escala: vipEscala(c.vip_visitas),
} : null);

// Quien tenía una cortesía lista con la tarjeta de 8 visitas (antes de este cambio) la conserva como «Cortesía».
const PREMIO_GENERICO = { visita: null, nombre: 'Cortesía', corto: 'Cortesía', aviso: '¡Tu cortesía está lista! Muéstrala en caja.' };

const premioDe = visita => PREMIOS.find(p => p.visita === visita) ?? null;
// El premio que tiene listo un cliente ({ puntos, premio_listo }), o null si no tiene ninguno.
const premioPendiente = c => (c && c.premio_listo ? premioDe(c.puntos) ?? PREMIO_GENERICO : null);

module.exports = { VIP, vipEtapa, vipEscala, vipDe, PREMIOS, VISITAS_PREMIO, META, HITOS, CERCA, PREMIO_GENERICO, premioDe, premioPendiente };
