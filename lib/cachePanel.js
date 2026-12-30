'use strict';
// Caché en memoria del dashboard; se vacía con cualquier cambio
const { DASH_CACHE_MS } = require('./config');

const cache = new Map();

// Vacía la caché al terminar un POST, PUT o DELETE
function vaciarAlCambiar(req, res, next) {
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) res.on('finish', () => cache.clear());
  next();
}

// Devuelve lo guardado o lo calcula una sola vez
function conCache(clave, calcular) {
  if (!DASH_CACHE_MS) return calcular();
  const ahora = Date.now();
  const guardado = cache.get(clave);
  if (guardado?.vence > ahora) return guardado.promesa;

  for (const [k, v] of cache) if (v.vence <= ahora) cache.delete(k);
  const nuevo = { vence: ahora + DASH_CACHE_MS, promesa: calcular() };
  cache.set(clave, nuevo);
  // Un error no se queda guardado
  nuevo.promesa.catch(() => {
    if (cache.get(clave) === nuevo) cache.delete(clave);
  });
  return nuevo.promesa;
}

module.exports = { vaciarAlCambiar, conCache };
