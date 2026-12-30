'use strict';
// Promedio de calificaciones guardado en cada cliente, para ordenar la lista del panel
// calif_n = cantidad, calif_suma10 = suma en décimas (entero), calif_prom = promedio
const decimas = general => Math.round(general * 10);
const promedio = (suma10, n) => (n > 0 ? Math.round((suma10 / n) * 1e5) / 1e6 : null);

// Agrega una calificación nueva
async function sumar(clientes, id, general) {
  const c = await clientes.findOneAndUpdate(
    { _id: id },
    { $inc: { calif_suma10: decimas(general), calif_n: 1 } },
    { returnDocument: 'after', projection: { calif_suma10: 1, calif_n: 1 } },
  );
  if (c) await clientes.updateOne({ _id: id }, { $set: { calif_prom: promedio(c.calif_suma10, c.calif_n) } });
}

// Suma y cantidad de calificaciones de cada cliente
async function porCliente(calificaciones, filtro = {}) {
  const por = new Map();
  for await (const k of calificaciones.find(
    { ...filtro, general: { $type: 'number' } },
    { projection: { id: 1, general: 1 } },
  )) {
    const x = por.get(k.id) || { suma10: 0, n: 0 };
    x.suma10 += decimas(k.general);
    x.n++;
    por.set(k.id, x);
  }
  return por;
}

// Recalcula todo desde las calificaciones
async function recalcular(clientes, calificaciones) {
  const por = await porCliente(calificaciones);

  // Clientes que ya no tienen calificaciones vuelven a cero
  for await (const c of clientes.find({ calif_n: { $gt: 0 } }, { projection: { _id: 1 } }))
    if (!por.has(c._id))
      await clientes.updateOne({ _id: c._id }, { $set: { calif_n: 0, calif_suma10: 0, calif_prom: null } });
  const lista = [...por];
  for (let i = 0; i < lista.length; i += 25)
    await Promise.all(
      lista
        .slice(i, i + 25)
        .map(([id, x]) =>
          clientes.updateOne(
            { _id: id },
            { $set: { calif_n: x.n, calif_suma10: x.suma10, calif_prom: promedio(x.suma10, x.n) } },
          ),
        ),
    );
  return { clientes: lista.length };
}

// Primera vez tras actualizar: rellena los promedios que falten
async function rellenarSiHaceFalta(clientes, calificaciones) {
  if (await clientes.findOne({ calif_n: { $exists: true } }, { projection: { _id: 1 } })) return null;
  if (!(await calificaciones.findOne({ general: { $type: 'number' } }, { projection: { _id: 1 } })))
    return null;
  return recalcular(clientes, calificaciones);
}

module.exports = { sumar, porCliente, recalcular, rellenarSiHaceFalta, promedio };
