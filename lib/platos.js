'use strict';
// Platos de la pregunta «¿Qué comiste?»: la clave se guarda, el nombre se muestra
const PLATOS = [
  { clave: 'brisket', nombre: 'Brisket' },
  { clave: 'pulled_pork', nombre: 'Pulled Pork' },
  { clave: 'pork_ribs', nombre: 'Pork Ribs' },
  { clave: 'neck_roast', nombre: 'Neck Roast' },
];

const CLAVES = PLATOS.map(p => p.clave);
const nombreDe = clave => PLATOS.find(p => p.clave === clave)?.nombre ?? clave;

// Deja solo platos válidos y sin repetir
const limpiar = v => (Array.isArray(v) ? [...new Set(v.map(String).filter(x => CLAVES.includes(x)))] : []);

module.exports = { PLATOS, CLAVES, nombreDe, limpiar };
