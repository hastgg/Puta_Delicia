'use strict';
// Acceso con contraseña del dueño o PIN de caja, con límite de intentos
const C = require('./credenciales');
const L = require('./limite');
const { credenciales } = require('./db');
const { ah, fallo } = require('./http');

const M15 = 15 * 60000;
const MAX_PIN_IP = 10;
const MAX_PIN_GLOBAL = 300;
const MAX_REC_IP = 5;
const MAX_REC_GLOBAL = 50;

// Quién usa esa clave: { rol: 'caja', sede } o { rol: 'admin' }; null si no sirve
async function quienEs(valor, roles) {
  if (!valor) return null;
  if (roles.includes('caja')) {
    const sede = await C.sedeDePin(credenciales, valor);
    if (sede) return { rol: 'caja', sede };
  }
  if (roles.includes('admin')) {
    const doc = await C.obtener(credenciales, C.ID_ADMIN);
    if (doc && (await C.verificar(valor, doc.hash))) return { rol: 'admin' };
  }
  return null;
}

// Valida una clave; si falla responde el error y devuelve null
const comprobar = (req, ...resto) => L.enTurno('pin:' + req.ip, () => validar(req, ...resto));

async function validar(req, res, valor, roles, msg = 'PIN incorrecto.') {
  const clave = 'pin:' + req.ip;
  if (L.bloqueado(clave, MAX_PIN_IP) || L.bloqueado('pin:global', MAX_PIN_GLOBAL)) {
    fallo(res, 429, 'Demasiados intentos. Espera 15 minutos.');
    return null;
  }
  const quien = await quienEs(valor, roles);
  // Acertar no borra los fallos: con un PIN propio no se puede adivinar el de otra sede
  if (quien) return quien;
  L.sumar(clave, M15);
  L.sumar('pin:global', M15);
  fallo(res, 401, msg);
  return null;
}

// La clave viaja codificada en la cabecera x-pin
const claveDeCabecera = req => {
  const v = req.get('x-pin') || '';
  try {
    return decodeURIComponent(v);
  } catch {
    return v;
  }
};
function requierePin(roles, msg) {
  return ah(async (req, res, next) => {
    const quien = await comprobar(req, res, claveDeCabecera(req), roles, msg);
    if (quien) {
      req.sede = quien.sede ?? null;
      next();
    }
  });
}
const soloStaff = requierePin(['caja', 'admin'], 'PIN incorrecto.');
// Solo el PIN de una sede: con la contraseña del dueño no se sabe dónde fue la visita
const soloSede = [
  soloStaff,
  (req, res, next) =>
    req.sede ? next() : fallo(res, 403, 'Para sumar o canjear, entra con el PIN de la sede.'),
];
const soloAdmin = requierePin(['admin'], 'Contraseña del dueño incorrecta.');

// Límite de intentos del código de recuperación
const recuperacion = {
  bloqueada: ip => L.bloqueado('rec:' + ip, MAX_REC_IP) || L.bloqueado('rec:global', MAX_REC_GLOBAL),
  fallo(ip) {
    L.sumar('rec:' + ip, M15);
    L.sumar('rec:global', M15 * 4);
  },
  limpiar: ip => L.limpiar('rec:' + ip),
  enTurno: (ip, fn) => L.enTurno('rec:' + ip, fn),
};

module.exports = { comprobar, claveDeCabecera, soloStaff, soloSede, soloAdmin, recuperacion };
