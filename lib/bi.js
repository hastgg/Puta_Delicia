'use strict';
// CSV para Power BI: UTF-8 con BOM, separado por comas
const BOM = '\uFEFF';

const celda = v => {
  if (v === null || v === undefined) return '';
  if (typeof v === 'boolean') return v ? 'SI' : 'NO';
  let s = String(v);
  // Evita que Excel lea un texto como fórmula
  if (/^[=+\-@\t\r]/.test(s) && Number.isNaN(Number(s))) s = "'" + s;
  return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
};

function csv(columnas, filas) {
  const lineas = filas.map(f => columnas.map(c => celda(f[c])).join(','));
  return BOM + [columnas.join(','), ...lineas].join('\r\n') + '\r\n';
}

module.exports = { csv };
