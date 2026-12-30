'use strict';
// Acceso del dueño, cambio de claves y bitácora de seguridad
const rutas = require('express').Router();
const C = require('../lib/credenciales');
const L = require('../lib/limite');
const { auditoria, credenciales } = require('../lib/db');
const { ah, fallo, POR_PAG, paginar } = require('../lib/http');
const { comprobar, soloAdmin, recuperacion } = require('../lib/acceso');
const { auditar } = require('../lib/registros');
const { SEDES, esSede, nombreSede } = require('../lib/sedes');

const HORA = 3600000;

const limSeguridad = L.limitar('seguridad', { max: 30, ventanaMs: HORA });
const ACCIONES_SEGURIDAD = [
  'CAMBIO_CLAVE_ADMIN',
  'CAMBIO_PIN_CAJA',
  'CODIGO_RECUPERACION_NUEVO',
  'RECUPERACION_USADA',
  'RECUPERACION_FALLIDA',
  'RESET_ADMIN_PC',
  'CREDENCIALES_INICIALES',
  'EXCEL_COMPLETO',
  'EXCEL_CODIGO_FALLIDO',
];
const textoActual = req => String(req.body?.actual ?? '');

// Comprueba la contraseña del dueño
rutas.post('/api/verificar-admin', soloAdmin, (req, res) => {
  auditar(req, 'ACCESO_ADMIN');
  res.json({ ok: true });
});

// Estado de las claves y bitácora
rutas.get(
  '/api/admin/seguridad',
  soloAdmin,
  ah(async (req, res) => {
    const filtro = { accion: { $in: ACCIONES_SEGURIDAD } };
    const total = await auditoria.countDocuments(filtro);
    const { pag, paginas } = paginar(req, total);
    const [adm, pines, bit] = await Promise.all([
      C.obtener(credenciales, C.ID_ADMIN),
      Promise.all(SEDES.map(s => C.obtener(credenciales, C.idCaja(s.id)))),
      auditoria
        .find(filtro)
        .sort({ fecha: -1 })
        .skip((pag - 1) * POR_PAG)
        .limit(POR_PAG)
        .toArray(),
    ]);
    res.json({
      ok: true,
      tiene_codigo: !!adm?.recuperacion,
      codigo_creado: adm?.recuperacion?.creado ?? null,
      clave_actualizada: adm?.actualizado ?? null,
      // null = la sede aún no tiene PIN
      pines: SEDES.map((s, i) => ({ sede: s.id, nombre: s.nombre, actualizado: pines[i]?.actualizado ?? null })),
      bitacora: bit.map(b => ({ fecha: b.fecha, accion: b.accion, ip: b.ip, detalle: b.detalle || '' })),
      pag,
      paginas,
      total,
    });
  }),
);

// Cambia la contraseña del dueño
rutas.post(
  '/api/admin/cambiar-clave',
  limSeguridad,
  ah(async (req, res) => {
    if (!(await comprobar(req, res, textoActual(req), ['admin'], 'Tu contraseña actual no es correcta.')))
      return;
    const nueva = String(req.body?.nueva ?? '');
    const v = C.validarClaveAdmin(nueva);
    if (!v.ok) return fallo(res, 400, v.error);
    if (nueva === textoActual(req))
      return fallo(res, 400, 'La nueva contraseña debe ser distinta a la actual.');
    await C.fijarSecreto(credenciales, C.ID_ADMIN, nueva);
    await auditar(req, 'CAMBIO_CLAVE_ADMIN');
    res.json({ ok: true });
  }),
);

// Cambia el PIN de caja de una sede
rutas.post(
  '/api/admin/cambiar-pin-caja',
  limSeguridad,
  ah(async (req, res) => {
    if (!(await comprobar(req, res, textoActual(req), ['admin'], 'Tu contraseña actual no es correcta.')))
      return;
    const { sede } = req.body;
    if (!esSede(sede)) return fallo(res, 400, 'Elige la sede.');
    const nuevo = String(req.body?.nuevo ?? '');
    const v = C.validarPinCaja(nuevo);
    if (!v.ok) return fallo(res, 400, v.error);
    const usadoPor = await C.sedeDePin(credenciales, nuevo);
    if (usadoPor && usadoPor !== sede) return fallo(res, 400, 'Otra sede ya usa ese PIN. Elige uno distinto.');
    await C.fijarSecreto(credenciales, C.idCaja(sede), nuevo);
    await auditar(req, 'CAMBIO_PIN_CAJA', nombreSede(sede));
    res.json({ ok: true });
  }),
);

// Restablece la contraseña con el código de recuperación y entrega uno nuevo
rutas.post(
  '/api/admin/recuperar',
  ah((req, res) => recuperacion.enTurno(req.ip, () => recuperar(req, res))),
);

async function recuperar(req, res) {
  if (recuperacion.bloqueada(req.ip)) return fallo(res, 429, 'Demasiados intentos. Espera 15 minutos.');
  const nueva = String(req.body?.nueva ?? '');
  const v = C.validarClaveAdmin(nueva);
  if (!v.ok) return fallo(res, 400, v.error);
  const r = await C.usarCodigo(credenciales, req.body?.codigo, nueva);
  if (!r.ok) {
    recuperacion.fallo(req.ip);
    await auditar(req, 'RECUPERACION_FALLIDA', r.motivo);
    return fallo(
      res,
      401,
      'Código incorrecto o ya usado. Si lo perdiste, pídele a quien administra el sistema que ejecute «npm run reset-admin».',
    );
  }
  recuperacion.limpiar(req.ip);
  await auditar(req, 'RECUPERACION_USADA');
  res.json({ ok: true, codigo: r.codigo });
}

module.exports = rutas;
