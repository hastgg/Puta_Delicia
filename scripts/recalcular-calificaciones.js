'use strict';
// Recalcula el promedio de calificaciones de cada cliente: npm run recalcular-calif
const P = require('../lib/promedios');

async function cli() {
  try {
    require('@dotenvx/dotenvx').config({ quiet: true });
  } catch {
    require('dotenv').config();
  }
  const { MongoClient } = require('mongodb');
  if (!process.env.MONGODB_URI) {
    console.error('❌ Falta MONGODB_URI en tu .env.');
    process.exit(1);
  }
  const mongo = new MongoClient(process.env.MONGODB_URI);
  try {
    await mongo.connect();
    const db = mongo.db(process.env.MONGODB_DB || 'putadelicia');
    const r = await P.recalcular(db.collection('clientes'), db.collection('calificaciones'));
    console.log(`✔ Listo: promedios recalculados para ${r.clientes} clientes con calificaciones.`);
  } finally {
    await mongo.close();
  }
}
if (require.main === module)
  cli().catch(e => {
    console.error('❌ ' + e.message);
    process.exit(1);
  });
