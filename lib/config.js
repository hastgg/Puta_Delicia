'use strict';
// Configuración: lee el .env, valida lo obligatorio y exporta las constantes

try {
  require('@dotenvx/dotenvx').config({ quiet: true });
} catch {
  require('dotenv').config();
}
if (String(process.env.MONGODB_URI || '').startsWith('encrypted:')) {
  console.error(
    '❌ Tu .env está cifrado pero falta dotenvx o su llave. Corre «npm install» y verifica que exista el archivo .env.keys (o la variable DOTENV_PRIVATE_KEY).',
  );
  process.exit(1);
}

const K = require('./cripto');
const { SEDES } = require('./sedes');
const env = process.env;
const PRODUCCION = env.NODE_ENV === 'production';
const MIN_ENTRE_VISITAS = Number(env.MINUTOS_ENTRE_VISITAS || 0);

function abortar(mensaje) {
  console.error('❌ ' + mensaje);
  process.exit(1);
}

if (!env.MONGODB_URI) abortar('Falta MONGODB_URI en el archivo .env (o en las variables de entorno).');
try {
  K.iniciar(env.DATA_KEY);
} catch (e) {
  const nota =
    '(Esta clave cifra los datos personales de los clientes; guárdala en .env y en un lugar seguro.)';
  abortar(e.message + '\n   ' + nota);
}

if (PRODUCCION && (!env.CORS_ORIGIN || env.CORS_ORIGIN === '*'))
  console.warn('⚠️  CORS_ORIGIN está abierto (*). En producción pon la URL de tu sitio.');
if (PRODUCCION && MIN_ENTRE_VISITAS < 1)
  console.warn(
    '⚠️  MINUTOS_ENTRE_VISITAS=0: se pueden sumar visitas seguidas al mismo cliente. En producción pon 30 o más.',
  );

module.exports = {
  PORT: env.PORT || 3000,
  MONGODB_URI: env.MONGODB_URI,
  MONGODB_DB: env.MONGODB_DB || 'putadelicia',
  CORS_ORIGIN: env.CORS_ORIGIN || '*',
  // Proxies delante del servidor (Render/Railway = 1)
  TRUST_PROXY: Number(env.TRUST_PROXY ?? 1),

  // Claves iniciales: solo se usan en el primer arranque
  SEMILLA_ADMIN: env.ADMIN_PASSWORD || env.ADMIN_PIN || '',
  SEMILLA_CAJA: Object.fromEntries(SEDES.map(s => [s.id, env[s.env] || ''])),
  // Clave de acceso para Power BI (mínimo 24 caracteres)
  BI_TOKEN: String(env.BI_TOKEN || ''),

  // Minutos mínimos entre dos visitas del mismo cliente (0 = sin límite)
  MIN_ENTRE_VISITAS,
  // Minutos que tiene el cliente para calificar su visita
  MIN_PARA_CALIFICAR: Number(env.CALIFICACION_MINUTOS || 60),
  // Peso de cada aspecto en la calificación general
  PESOS: { servicio: 1, comida: 1, lugar: 1 },
  // true = las notificaciones no se envían, solo se simulan
  SIMULACION: env.SIMULACION !== 'false',
  // Duración de la caché del dashboard (0 = apagada)
  DASH_CACHE_MS: Math.max(0, Number(env.DASH_CACHE_SEG ?? (PRODUCCION ? 30 : 0)) || 0) * 1000,
};
