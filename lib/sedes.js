'use strict';
// Sedes del restaurante; cada una tiene su propio PIN de caja
const SEDES = [
  { id: 'toberin', nombre: 'Sede Toberín', env: 'PIN_TOBERIN' },
  { id: 'san-felipe', nombre: 'Sede San Felipe', env: 'PIN_SAN_FELIPE' },
  { id: 'campestre', nombre: 'Sede Campestre Calera', env: 'PIN_CAMPESTRE' },
];

const buscar = id => SEDES.find(s => s.id === id);
const esSede = id => !!buscar(id);
const nombreSede = id => buscar(id)?.nombre ?? null;

module.exports = { SEDES, esSede, nombreSede };
