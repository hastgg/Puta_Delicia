'use strict';
// Salida en CSV para Power BI. Con BOM UTF-8 para que las tildes y la ñ lleguen bien; comas como separador; fechas "2026-11-15 14:30:00" (hora de Bogotá).
const celda = v => {
  if (v === null || v === undefined) return '';
  if (typeof v === 'boolean') return v ? 'SI' : 'NO';
  let s = String(v);
  if (/^[=+\-@\t\r]/.test(s) && Number.isNaN(Number(s))) s = "'" + s;      // un comentario que empiece con = + - @ no se vuelve fórmula si alguien abre el CSV en Excel
  return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
};
function csv(columnas, filas) {
  const cab = columnas.map(c => c.header).join(',');
  const cuerpo = filas.map(f => columnas.map(c => celda(f[c.key])).join(','));
  return '﻿' + [cab, ...cuerpo].join('\r\n') + '\r\n';
}
module.exports = { csv, celda };
