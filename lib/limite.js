'use strict';
// Límite de intentos en memoria, por clave (normalmente la IP) y ventana de tiempo
const cubetas = new Map();

function bloqueado(clave, max) {
  const r = cubetas.get(clave);
  return !!r && Date.now() < r.hasta && r.n >= max;
}

function sumar(clave, ventanaMs) {
  const r = cubetas.get(clave);
  if (r && Date.now() < r.hasta) {
    r.n++;
    return r.n;
  }
  cubetas.set(clave, { n: 1, hasta: Date.now() + ventanaMs });
  return 1;
}

function limpiar(clave) {
  cubetas.delete(clave);
}

// Atiende de a una las peticiones con la misma clave: mandar muchas a la vez no evita el límite
const turnos = new Map();
function enTurno(clave, fn) {
  const turno = (turnos.get(clave) ?? Promise.resolve()).then(fn);
  const fin = turno.catch(() => {});
  turnos.set(clave, fin);
  fin.then(() => turnos.get(clave) === fin && turnos.delete(clave));
  return turno;
}

// Middleware: máximo de peticiones por IP; con soloFallos cuentan solo las respuestas con error
function limitar(
  nombre,
  {
    max,
    ventanaMs,
    soloFallos = false,
    mensaje = 'Demasiadas solicitudes. Intenta de nuevo en unos minutos.',
  },
) {
  return (req, res, next) => {
    const clave = `${nombre}:${req.ip}`;
    if (bloqueado(clave, max)) return res.status(429).json({ ok: false, error: mensaje });
    if (soloFallos)
      res.on('finish', () => {
        if (res.statusCode >= 400 && res.statusCode !== 429) sumar(clave, ventanaMs);
      });
    else sumar(clave, ventanaMs);
    next();
  };
}

// Borra las ventanas vencidas cada minuto
setInterval(() => {
  const t = Date.now();
  for (const [k, v] of cubetas) if (t >= v.hasta) cubetas.delete(k);
}, 60000).unref();

module.exports = { limitar, enTurno, bloqueado, sumar, limpiar };
