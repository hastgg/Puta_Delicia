'use strict';
/**
 * Lo que puede haber comido el cliente (pregunta «¿Qué comiste?» al calificar). Es el ÚNICO lugar donde se definen:
 * para añadir o quitar un plato, edita esta lista. `clave` es lo que se guarda; `nombre` lo que se ve.
 */
const PLATOS = [
  { clave: 'brisket',     nombre: 'Brisket' },
  { clave: 'pulled_pork', nombre: 'Pulled Pork' },
  { clave: 'pork_ribs',   nombre: 'Pork Ribs' },
  { clave: 'neck_roast',  nombre: 'Neck Roast' },
];
const CLAVES = PLATOS.map(p => p.clave);
const nombreDe = clave => PLATOS.find(p => p.clave === clave)?.nombre ?? clave;
// Deja solo platos válidos y sin repetir (lo que mande el navegador no se guarda tal cual)
const limpiar = v => (Array.isArray(v) ? [...new Set(v.map(String).filter(x => CLAVES.includes(x)))] : []);

module.exports = { PLATOS, CLAVES, nombreDe, limpiar };
