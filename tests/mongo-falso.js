'use strict';
/**
 * Base de datos simulada en memoria (solo para las pruebas): imita lo mínimo del driver de MongoDB que usa el proyecto.
 * Soporta filtros por igualdad, rutas con punto ('recuperacion.rid'), $in, $exists, $type, $or, $gt/$gte/$lt/$lte/$ne; $set/$inc/$addToSet y pipeline; upsert; sort/skip/limit.
 */
const get = (o, ruta) => ruta.split('.').reduce((a, k) => (a == null ? undefined : a[k]), o);
function set(o, ruta, v) {
  const p = ruta.split('.');
  let a = o;
  for (const k of p.slice(0, -1)) a = a[k] ??= {};
  a[p.at(-1)] = v;
}
const clon = x => (x === undefined ? x : structuredClone(x));

function coincide(doc, filtro = {}) {
  return Object.entries(filtro).every(([k, cond]) => {
    if (k === '$or') return cond.some(f => coincide(doc, f));
    const v = get(doc, k);
    if (cond && typeof cond === 'object' && !(cond instanceof Date) && !Array.isArray(cond)) {
      if ('$in' in cond) return cond.$in.includes(v);
      if ('$exists' in cond) return (v !== undefined) === cond.$exists;
      if ('$type' in cond) return typeof v === cond.$type;
      if ('$regex' in cond) return typeof v === 'string' && new RegExp(cond.$regex).test(v);
      // Comparaciones (fechas o números). Como en Mongo, un campo vacío (null / sin definir) NO cumple $gt/$gte/$lt/$lte.
      const comp = {
        $gt: (a, b) => a > b,
        $gte: (a, b) => a >= b,
        $lt: (a, b) => a < b,
        $lte: (a, b) => a <= b,
      };
      if (Object.keys(cond).some(o => o in comp || o === '$ne'))
        return Object.entries(cond).every(([o, c]) =>
          o === '$ne'
            ? v instanceof Date && c instanceof Date
              ? +v !== +c
              : v !== c
            : v != null && comp[o](v, c),
        );
    }
    if (Array.isArray(v) && !Array.isArray(cond)) return v.includes(cond); // {campo: x} también encuentra listas que contienen x
    if (cond === null) return v == null; // como en MongoDB: {campo: null} también encuentra los que no tienen el campo
    return v instanceof Date && cond instanceof Date ? +v === +cond : v === cond;
  });
}

// Expresiones de una actualización con pipeline
function evaluar(e, doc) {
  if (typeof e === 'string' && e.startsWith('$')) return doc[e.slice(1)];
  if (Array.isArray(e)) return e.map(x => evaluar(x, doc));
  if (!e || typeof e !== 'object' || e instanceof Date) return e;
  const [[op, arg]] = Object.entries(e);
  const v = arg.map(x => evaluar(x, doc));
  if (op === '$add') return v.reduce((a, b) => a + b, 0);
  if (op === '$gte') return v[0] >= v[1];
  if (op === '$in') return v[1].includes(v[0]);
  if (op === '$eq') return v[0] === v[1];
  if (op === '$cond') return v[0] ? v[1] : v[2];
  if (op === '$ifNull') return v[0] ?? v[1];
  if (op === '$setUnion') return [...new Set(v.flat())];
  throw new Error('Operador no soportado en el simulador: ' + op);
}

class Coleccion {
  constructor() {
    this.docs = [];
    this.retardo = 0;
    this.ultimaProyeccion = null;
  }
  async findOne(f) {
    return clon(this.docs.find(d => coincide(d, f))) ?? null;
  }
  find(f, opciones) {
    this.ultimaProyeccion = opciones?.projection; // para que las pruebas comprueben que se piden solo los campos necesarios
    let r = this.docs.filter(d => coincide(d, f));
    let o = null;
    let l = Infinity;
    let sk = 0;
    const col = this;
    const cur = {
      sort(s) {
        o = s;
        return cur;
      },
      limit(n) {
        l = n;
        return cur;
      },
      skip(n) {
        sk = n;
        return cur;
      },
      async toArray() {
        if (o)
          r = [...r].sort((a, b) => {
            // varios campos; como en MongoDB, el vacío (null o sin definir) cuenta como el valor más bajo
            for (const [k, dir] of Object.entries(o)) {
              const x = a[k] ?? null;
              const y = b[k] ?? null;
              const c =
                x === null && y === null ? 0 : x === null ? -1 : y === null ? 1 : x > y ? 1 : x < y ? -1 : 0;
              if (c) return c * dir;
            }
            return 0;
          });
        return r.slice(sk, sk + l).map(clon);
      },
      // Recorrido con «for await», como el cursor real; `retardo` (ms) simula un recorrido lento
      async *[Symbol.asyncIterator]() {
        for (const d of await cur.toArray()) {
          if (col.retardo) await new Promise(ok => setTimeout(ok, col.retardo));
          yield d;
        }
      },
    };
    return cur;
  }
  async insertOne(d) {
    this.docs.push(
      clon({ _id: d._id ?? 'oid' + this.docs.length + Math.random().toString(36).slice(2), ...d }),
    );
    return { acknowledged: true };
  }
  async updateOne(f, u, { upsert = false } = {}) {
    let d = this.docs.find(x => coincide(x, f));
    if (!d) {
      if (!upsert) return { matchedCount: 0, modifiedCount: 0 };
      d = {};
      for (const [k, v] of Object.entries(f))
        if (!k.includes('.') && !k.startsWith('$') && typeof v !== 'object') d[k] = v;
      this.docs.push(d);
    }
    for (const [k, v] of Object.entries(u.$set || {})) set(d, k, clon(v));
    return { matchedCount: 1, modifiedCount: 1 };
  }
  async updateMany(f, u) {
    const ds = this.docs.filter(d => coincide(d, f));
    for (const d of ds) Object.assign(d, u.$set || {});
    return { matchedCount: ds.length, modifiedCount: ds.length };
  }
  async findOneAndUpdate(f, u, { returnDocument = 'before' } = {}) {
    const d = this.docs.find(x => coincide(x, f));
    if (!d) return null;
    const antes = clon(d);
    if (Array.isArray(u))
      for (const etapa of u) {
        const previo = clon(d);
        for (const [k, v] of Object.entries(etapa.$set)) d[k] = evaluar(v, previo);
      }
    else {
      Object.assign(d, u.$set || {});
      for (const [k, v] of Object.entries(u.$inc || {})) d[k] = (d[k] || 0) + v;
      for (const [k, v] of Object.entries(u.$addToSet || {})) if (!d[k]?.includes(v)) (d[k] ??= []).push(v);
    }
    return clon(returnDocument === 'after' ? d : antes);
  }
  async deleteOne(f) {
    const i = this.docs.findIndex(d => coincide(d, f));
    if (i < 0) return { deletedCount: 0 };
    this.docs.splice(i, 1);
    return { deletedCount: 1 };
  }
  async deleteMany(f) {
    const n = this.docs.length;
    this.docs = this.docs.filter(d => !coincide(d, f));
    return { deletedCount: n - this.docs.length };
  }
  async countDocuments(f) {
    return this.docs.filter(d => coincide(d, f)).length;
  }
  async createIndex() {
    return 'ok';
  }
  async dropIndex() {
    return {};
  }
}

class BaseFalsa {
  constructor() {
    this.cols = {};
  }
  collection(n) {
    return (this.cols[n] ??= new Coleccion());
  }
}
// Imita MongoClient: siempre entrega la misma base (así el test puede mirar lo que guardó el servidor)
const compartida = new BaseFalsa();
class MongoClientFalso {
  async connect() {}
  async close() {}
  db() {
    return compartida;
  }
}
module.exports = { BaseFalsa, MongoClientFalso, compartida };
