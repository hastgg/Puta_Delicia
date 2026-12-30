'use strict';
// Panel del dueño: gráficas con Chart.js
const charts = {};
let listo = false;

// Estilo común
function preparar() {
  if (listo || !window.Chart) return;
  listo = true;
  const D = Chart.defaults;
  D.color = GRIS;
  D.font.family = 'Inter, sans-serif';
  D.borderColor = '#262626';
  D.maintainAspectRatio = false;
  D.plugins.legend.labels.boxWidth = 12;
  D.plugins.legend.labels.boxHeight = 12;
  Object.assign(D.plugins.tooltip, {
    backgroundColor: '#1A1A1A',
    borderColor: '#333',
    borderWidth: 1,
    padding: 10,
  });
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) D.animation = false;
}

// Dibuja o reemplaza una gráfica; vacio = true muestra «sin datos»
function dibujar(id, cfg, vacio) {
  const cv = $('#' + id);
  const caja = cv.parentElement;
  const aviso = caja.querySelector('.chart-empty');
  charts[id]?.destroy();
  delete charts[id];
  if (!vacio && !window.Chart) {
    cargarLib('vendor/chart.umd.min.js')
      .then(() => dibujar(id, cfg, vacio))
      .catch(() => {
        aviso.textContent = 'No se pudieron cargar las gráficas. Revisa tu conexión.';
        caja.classList.add('is-empty');
      });
    return;
  }
  preparar();
  caja.classList.toggle('is-empty', !!vacio);
  if (!vacio) charts[id] = new Chart(cv, cfg);
}

const ejes = (y = {}) => ({
  x: { grid: { display: false }, ticks: { maxRotation: 0, autoSkip: true } },
  y: { beginAtZero: true, ticks: { precision: 0 }, ...y },
});

const barras = (labels, datasets, { y, legend = true } = {}) => ({
  type: 'bar',
  data: { labels, datasets: datasets.map(d => ({ borderRadius: 4, maxBarThickness: 38, ...d })) },
  options: { scales: ejes(y), plugins: { legend: { display: legend, position: 'bottom' } } },
});

const torta = (labels, data, colores) => ({
  type: 'doughnut',
  data: { labels, datasets: [{ data, backgroundColor: colores, borderColor: '#121212', borderWidth: 2 }] },
  options: {
    cutout: '55%',
    plugins: {
      legend: { position: 'bottom' },
      tooltip: {
        callbacks: {
          label: c => {
            const t = c.dataset.data.reduce((a, b) => a + b, 0);
            return ` ${c.label}: ${c.parsed} (${t ? Math.round((c.parsed / t) * 100) : 0}%)`;
          },
        },
      },
    },
  },
});

const ETQ_ESTRELLAS = [1, 2, 3, 4, 5].map(n => n + ' ★');
const sumaDe = a => a.reduce((x, y) => x + y, 0);
