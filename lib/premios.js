'use strict';
// Premios de la tarjeta y niveles VIP Gold

// Premio de cada visita; la última completa la tarjeta
const PREMIOS = [
  { visita: 1, nombre: 'Postre', corto: 'Postre', aviso: '¡Tu postre está listo! Muéstralo en caja.' },
  { visita: 4, nombre: 'Entrada', corto: 'Entrada', aviso: '¡Tu entrada está lista! Muéstrala en caja.' },
  {
    visita: 7,
    nombre: '25% de descuento en la cuenta',
    corto: '25% de descuento',
    aviso: '¡Tienes 25% de descuento en tu cuenta! Muéstralo en caja.',
  },
  {
    visita: 10,
    nombre: '50% de descuento en la cuenta',
    corto: '50% de descuento',
    aviso: '¡Tienes 50% de descuento en tu cuenta! Muéstralo en caja.',
  },
];

// Visitas de la tarjeta completa
const META = PREMIOS[PREMIOS.length - 1].visita;
// Visitas que dan premio
const HITOS = PREMIOS.map(p => p.visita);
// Lo que ve el cliente: en qué visitas hay premio, sin decir cuál
const VISITAS_PREMIO = PREMIOS.map(p => ({ visita: p.visita }));
// Visitas en las que falta una para el siguiente premio
const CERCA = HITOS.filter(h => h > 1).map(h => h - 1);

// VIP Gold: descuento de por vida y un torito que crece hasta VISITAS_TOPE
const VIP = {
  descuento: 15,
  etiqueta: 'VIP GOLD',
  etapas: [
    { desde: 0, nombre: 'Torito' },
    { desde: 5, nombre: 'Novillo' },
    { desde: 12, nombre: 'Toro' },
    { desde: 25, nombre: 'El Putas de Putas', estrella: true },
  ],
  ESCALA_MIN: 0.38,
  VISITAS_TOPE: 25,
};

const vipEtapa = visitas => [...VIP.etapas].reverse().find(e => (visitas || 0) >= e.desde) ?? VIP.etapas[0];
// Tamaño del torito, de ESCALA_MIN a 1
const vipEscala = visitas =>
  Math.round(
    (VIP.ESCALA_MIN + (1 - VIP.ESCALA_MIN) * Math.min(1, Math.max(0, visitas || 0) / VIP.VISITAS_TOPE)) *
      1000,
  ) / 1000;

// Datos VIP para las pantallas, o null
const vipDe = c =>
  c && c.vip
    ? {
        descuento: VIP.descuento,
        visitas: c.vip_visitas || 0,
        desde: c.vip_desde ?? null,
        etapa: vipEtapa(c.vip_visitas).nombre,
        estrella: !!vipEtapa(c.vip_visitas).estrella,
        escala: vipEscala(c.vip_visitas),
      }
    : null;

// Premio de tarjetas antiguas que aún no se canjea
const PREMIO_GENERICO = {
  visita: null,
  nombre: 'Cortesía',
  corto: 'Cortesía',
  aviso: '¡Tu cortesía está lista! Muéstrala en caja.',
};

const premioDe = visita => PREMIOS.find(p => p.visita === visita) ?? null;
// Premio listo del cliente, o null
const premioPendiente = c => (c && c.premio_listo ? (premioDe(c.puntos) ?? PREMIO_GENERICO) : null);

module.exports = {
  VIP,
  vipEtapa,
  vipEscala,
  vipDe,
  PREMIOS,
  VISITAS_PREMIO,
  META,
  HITOS,
  CERCA,
  PREMIO_GENERICO,
  premioDe,
  premioPendiente,
};
