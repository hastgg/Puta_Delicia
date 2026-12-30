'use strict';
// Ayudas para las rutas

// Pasa los errores de una ruta async al manejador de errores
const ah = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

// Respuesta de error
const fallo = (res, code, error) => res.status(code).json({ ok: false, error });

// Código del cliente que viene en la petición
const idDe = req =>
  String(req.body?.id || req.params?.id || '')
    .trim()
    .toUpperCase();

// Página pedida en ?pag= y total de páginas
const POR_PAG = 10;
const paginar = (req, total) => {
  const paginas = Math.max(1, Math.ceil(total / POR_PAG));
  return { paginas, pag: Math.min(Math.max(parseInt(req.query.pag) || 1, 1), paginas) };
};

module.exports = { ah, fallo, idDe, POR_PAG, paginar };
