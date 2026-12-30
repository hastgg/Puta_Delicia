'use strict';
// Club de fidelidad de Puta Delicia BBQ House: arma la app y arranca el servidor
const { PORT, TRUST_PROXY, CORS_ORIGIN } = require('./lib/config');
const express = require('express');
const cors = require('cors');
const compression = require('compression');
const path = require('path');
const PM = require('./lib/promedios');
const { mongo, clientes, calificaciones, crearIndices } = require('./lib/db');
const { migrarCifrado, prepararCredenciales } = require('./lib/arranque');
const { vaciarAlCambiar } = require('./lib/cachePanel');
const { fallo } = require('./lib/http');

const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data: blob:",
  "media-src 'self' blob:",
  "connect-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "object-src 'none'",
  "form-action 'self'",
].join('; ');

const app = express();
app.set('trust proxy', TRUST_PROXY);
app.disable('x-powered-by');
app.use(compression());

// Cabeceras de seguridad
app.use((req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    'Permissions-Policy': 'camera=(self), microphone=(), geolocation=()',
    'Content-Security-Policy': CSP,
  });
  if (req.secure) res.set('Strict-Transport-Security', 'max-age=15552000');
  if (req.path.startsWith('/api')) res.set('Cache-Control', 'no-store');
  next();
});
app.use(cors({ origin: CORS_ORIGIN, allowedHeaders: ['Content-Type', 'x-pin'] }));
app.use(express.json({ limit: '20kb' }));
app.use(vaciarAlCambiar);

// Rutas de la API
app.get('/api/health', (req, res) => res.json({ ok: true }));
app.use(require('./rutas/registro'));
app.use(require('./rutas/tarjeta'));
app.use(require('./rutas/referidos'));
app.use(require('./rutas/caja'));
app.use(require('./rutas/panel'));
app.use(require('./rutas/seguridad'));
app.use(require('./rutas/notificaciones'));
app.use(require('./rutas/excel'));
app.use(require('./rutas/bi'));

// Página web: el HTML siempre se revisa; librerías y logo, 30 días; el resto, 10 minutos
app.use(
  express.static(path.join(__dirname, 'public'), {
    setHeaders(res, archivo) {
      let cache = 'public, max-age=600';
      if (/\.html?$/.test(archivo)) cache = 'no-cache';
      else if (/[\\/]vendor[\\/]|logo\.webp$/.test(archivo)) cache = 'public, max-age=2592000';
      res.setHeader('Cache-Control', cache);
    },
  }),
);

// Errores
app.use('/api', (req, res) => fallo(res, 404, 'Ruta no encontrada.'));
app.use((err, req, res, next) => {
  if (err.type === 'entity.parse.failed') return fallo(res, 400, 'JSON inválido.');
  console.error(err);
  if (res.headersSent) return res.destroy();
  fallo(res, 500, 'Error interno del servidor.');
});

async function arrancar() {
  await mongo.connect();
  await prepararCredenciales();
  await migrarCifrado();
  await crearIndices();
  console.log('🍃 Conectado a MongoDB Atlas');
  app.listen(PORT, () => console.log(`🔥 Puta Delicia BBQ API lista en http://localhost:${PORT}`));

  // Tras actualizar: calcula los promedios que falten, sin retrasar el arranque
  PM.rellenarSiHaceFalta(clientes, calificaciones)
    .then(r => r && console.log(`⭐ Promedios de calificación calculados para ${r.clientes} clientes.`))
    .catch(e => console.error('Promedios de calificación:', e.message));
}

arrancar().catch(e => {
  console.error('❌ No se pudo conectar a MongoDB:', e.message);
  process.exit(1);
});

process.on('SIGTERM', async () => {
  await mongo.close();
  process.exit(0);
});
