'use strict';
// Tareas que se hacen al iniciar el servidor
const C = require('./credenciales');
const K = require('./cripto');
const { SEDES } = require('./sedes');
const { SEMILLA_ADMIN, SEMILLA_CAJA } = require('./config');
const { clientes, auditoria, credenciales } = require('./db');
const { sensibles } = require('./clientes');
const { sinTildes } = require('./texto');

// Cifra los datos de clientes de versiones anteriores
async function migrarCifrado() {
  const pendientes = await clientes.find({ correo_h: { $exists: false } }).toArray();
  for (const c of pendientes) {
    const whatsapp = K.descifrar(c.whatsapp, 'whatsapp');
    const correo = K.descifrar(c.correo, 'correo');
    const nacimiento = K.descifrar(c.fecha_nacimiento, 'fecha_nacimiento');
    if (!whatsapp || !correo) {
      console.warn(`⚠️  Cliente ${c._id} sin WhatsApp o correo: no se migró.`);
      continue;
    }
    await clientes.updateOne(
      { _id: c._id },
      {
        $set: sensibles({ whatsapp, correo, nacimiento, nombre_norm: c.nombre_norm || sinTildes(c.nombre) }),
      },
    );
  }
  if (pendientes.length)
    console.log(`🔐 Datos personales cifrados: ${pendientes.length} cliente(s) migrados.`);
  // Índices antiguos sobre los datos sin cifrar
  for (const nombre of ['correo_1', 'whatsapp_1']) await clientes.dropIndex(nombre).catch(() => {});
}

// Guarda con hash las claves del .env que falten; sin contraseña del dueño no arranca
async function prepararCredenciales() {
  const adm = await C.obtener(credenciales, C.ID_ADMIN);
  const problemas = [];
  const avisos = [];
  const sembrados = [];
  if (!adm?.hash) {
    const v = C.validarClaveAdmin(SEMILLA_ADMIN);
    if (v.ok) {
      await C.fijarSecreto(credenciales, C.ID_ADMIN, SEMILLA_ADMIN);
      sembrados.push('contraseña del dueño');
    } else
      problemas.push(
        SEMILLA_ADMIN
          ? 'ADMIN_PASSWORD del .env no sirve: ' + v.error
          : 'Falta la contraseña del dueño (ADMIN_PASSWORD).',
      );
  }
  // Una sede sin PIN no impide arrancar: el dueño lo crea en Admin → Seguridad
  for (const { id, nombre, env } of SEDES) {
    if ((await C.obtener(credenciales, C.idCaja(id)))?.hash) continue;
    const pin = SEMILLA_CAJA[id];
    const v = C.validarPinCaja(pin);
    if (!pin) avisos.push(`${nombre} no tiene PIN de caja.`);
    else if (!v.ok) avisos.push(`${env} del .env no sirve: ${v.error}`);
    else if (await C.sedeDePin(credenciales, pin)) avisos.push(`${env} del .env ya lo usa otra sede.`);
    else {
      await C.fijarSecreto(credenciales, C.idCaja(id), pin);
      sembrados.push('PIN de ' + nombre);
    }
  }
  if (avisos.length)
    console.warn('⚠️  Crea el PIN que falta en Admin → Seguridad:\n   - ' + avisos.join('\n   - '));
  if (problemas.length) {
    console.error('❌ No hay claves de acceso válidas todavía:\n   - ' + problemas.join('\n   - '));
    console.error(
      '   Solución rápida (desde tu PC): npm run reset-admin   → crea la contraseña del dueño, los PIN de caja que falten y el código de recuperación.',
    );
    process.exit(1);
  }
  if (sembrados.length) {
    await auditoria.insertOne({
      fecha: new Date(),
      accion: 'CREDENCIALES_INICIALES',
      ip: 'servidor',
      detalle: sembrados.join(', '),
    });
    console.log(`🔑 Claves iniciales guardadas con hash en la base (${sembrados.join(' y ')}).`);
  }
  if ((SEMILLA_ADMIN || Object.values(SEMILLA_CAJA).some(Boolean)) && !sembrados.length)
    console.log(
      'ℹ️  Las claves ya viven (con hash) en la base de datos. Puedes borrar ADMIN_PASSWORD y los PIN de tu .env: ya no se usan.',
    );
}

module.exports = { migrarCifrado, prepararCredenciales };
