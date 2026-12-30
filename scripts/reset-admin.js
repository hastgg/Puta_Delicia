'use strict';
// Crea una contraseña nueva del dueño y su código de recuperación: npm run reset-admin
// Opciones tras «--»: --caja (también los PIN de las sedes), --clave="..." (contraseña propia), --si (sin confirmar)
const os = require('os');
const C = require('../lib/credenciales');
const { SEDES } = require('../lib/sedes');

// Guarda las claves nuevas y lo anota en la bitácora
async function reiniciar(db, { conCaja = false, clave = null } = {}) {
  const credenciales = db.collection('credenciales');
  const auditoria = db.collection('auditoria');
  const nuevaClave = clave || C.generarClaveAdmin();
  const v = C.validarClaveAdmin(nuevaClave);
  if (!v.ok) throw new Error(v.error);

  await C.fijarSecreto(credenciales, C.ID_ADMIN, nuevaClave);
  // PIN nuevo para las sedes que no tienen, o para todas con --caja
  const pines = [];
  for (const { id, nombre } of SEDES) {
    if (!conCaja && (await C.obtener(credenciales, C.idCaja(id)))?.hash) continue;
    let pin = C.generarPinCaja();
    while (await C.sedeDePin(credenciales, pin)) pin = C.generarPinCaja();
    await C.fijarSecreto(credenciales, C.idCaja(id), pin);
    pines.push({ sede: id, nombre, pin });
  }
  const codigo = await C.nuevoCodigo(credenciales);
  let quien = 'PC local';
  try {
    quien = `PC local (${os.userInfo().username}@${os.hostname()})`;
  } catch {}
  await auditoria.insertOne({
    fecha: new Date(),
    accion: 'RESET_ADMIN_PC',
    ip: quien,
    detalle: 'contraseña del dueño + código' + (pines.length ? ' + PIN de ' + pines.map(p => p.nombre).join(', ') : ''),
  });
  return { clave: nuevaClave, codigo, pines };
}

async function cli() {
  try {
    require('@dotenvx/dotenvx').config({ quiet: true });
  } catch {
    require('dotenv').config();
  }
  const { MongoClient } = require('mongodb');
  const args = process.argv.slice(2);
  const val = n => {
    const a = args.find(x => x.startsWith('--' + n + '='));
    return a ? a.slice(n.length + 3) : null;
  };
  if (!process.env.MONGODB_URI) {
    console.error(
      '❌ Falta MONGODB_URI en tu .env (este comando se conecta a la misma base que el servidor).',
    );
    process.exit(1);
  }

  if (!args.includes('--si')) {
    const rl = require('readline').createInterface({ input: process.stdin, output: process.stdout });
    const r = await new Promise(ok =>
      rl.question(
        'Esto reemplaza la contraseña del dueño y su código de recuperación actuales. ¿Continuar? (s/N) ',
        ok,
      ),
    );
    rl.close();
    if (!/^s/i.test(r.trim())) {
      console.log('Cancelado. No se cambió nada.');
      return;
    }
  }
  const mongo = new MongoClient(process.env.MONGODB_URI);
  try {
    await mongo.connect();
    const r = await reiniciar(mongo.db(process.env.MONGODB_DB || 'putadelicia'), {
      conCaja: args.includes('--caja'),
      clave: val('clave'),
    });
    console.log(
      '\n✔ Listo. Entrégale esto al dueño (se muestra UNA sola vez, no queda guardado en claro en ningún lado):\n',
    );
    console.log('   Contraseña del dueño : ' + r.clave);
    console.log('   Código de recuperación: ' + r.codigo);
    for (const p of r.pines) console.log(`   PIN ${p.nombre.padEnd(22)}: ${p.pin}`);
    console.log('\n   Recomiéndale cambiar la contraseña desde el panel (Admin → Seguridad).\n');
  } finally {
    await mongo.close();
  }
}

if (require.main === module)
  cli().catch(e => {
    console.error('❌ ' + e.message);
    process.exit(1);
  });
module.exports = { reiniciar };
