'use strict';
// Calificación de la visita: se abre cuando caja la suma
const STAR =
  '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2.5l2.9 6.1 6.6.9-4.8 4.6 1.2 6.6L12 17.4l-5.9 3.3 1.2-6.6L2.5 9.5l6.6-.9z"/></svg>';
const ETIQUETAS = ['', 'Muy mala', 'Mejorable', 'Buena', 'Muy buena', '¡Excelente!'];
const CATS = ['servicio', 'comida', 'lugar'];

// Platos (iguales a lib/platos.js)
const PLATOS = [
  ['brisket', 'Brisket'],
  ['pulled_pork', 'Pulled Pork'],
  ['pork_ribs', 'Pork Ribs'],
  ['neck_roast', 'Neck Roast'],
];

// Pesos (iguales a lib/config.js); el servidor calcula la nota final
const PESOS = { servicio: 1, comida: 1, lugar: 1 };

const Rate = {
  vals: {},
  comio: new Set(),
  id: null,
  descartada: false,

  // Cinco estrellas; onPick recibe la elegida
  build(box, onPick) {
    box.innerHTML = '';
    for (let n = 1; n <= 5; n++) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'star';
      b.innerHTML = STAR;
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', 'false');
      b.setAttribute('aria-label', n + (n === 1 ? ' estrella' : ' estrellas'));
      b.onclick = () => {
        onPick(n);
        box.querySelectorAll('.star').forEach((s, i) => {
          s.classList.toggle('on', i < n);
          s.setAttribute('aria-checked', String(i + 1 === n));
        });
      };
      box.append(b);
    }
  },

  // Promedio ponderado, o null si falta alguna
  general() {
    const hechas = CATS.filter(k => this.vals[k]);
    if (hechas.length < CATS.length) return null;
    const pt = CATS.reduce((a, k) => a + PESOS[k], 0);
    return Math.round((CATS.reduce((a, k) => a + this.vals[k] * PESOS[k], 0) / pt) * 10) / 10;
  },
  pintarGeneral() {
    const g = this.general();
    $('#rate-general-fill').style.width = g ? (g / 5) * 100 + '%' : '0';
    $('#rate-general-num').textContent = g ? g.toFixed(1) : '';
    $('#rate-general-label').textContent = g ? ETIQUETAS[Math.round(g)] : '';
    $('#rate-general').setAttribute(
      'aria-label',
      g ? `Calificación general: ${g.toFixed(1)} de 5` : 'Calificación general: sin calificar',
    );
    $('#rate-send').disabled = !g;
  },
  reset() {
    this.vals = {};
    this.comio = new Set();
    $('#rate-platos').innerHTML = PLATOS.map(
      ([k, n]) => `<button type="button" class="plato" data-k="${k}" aria-pressed="false">${n}</button>`,
    ).join('');
    $('#rate-comment').value = '';
    $('#rate-count').textContent = '0';
    $('#rate-error').textContent = '';
    for (const id of ['#rate-general .gstars-base', '#rate-general-fill']) $(id).innerHTML = STAR.repeat(5);
    this.pintarGeneral();
    document.querySelectorAll('#rate-form .stars').forEach(box =>
      this.build(box, n => {
        this.vals[box.dataset.key] = n;
        this.pintarGeneral();
      }),
    );
  },
  open() {
    if (!$('#rate').classList.contains('show')) {
      this.reset();
      $('#rate').classList.add('show');
    }
  },
  close() {
    $('#rate').classList.remove('show');
  },

  // Muestra el formulario solo si hay una visita por calificar
  sync(c) {
    if (this.id !== c.id) {
      this.id = c.id;
      this.descartada = false;
    }
    const pend = !!c.calificacion_pendiente;
    $('#c-rate').classList.toggle('hidden', !(pend && this.descartada));
    if (!pend) {
      this.descartada = false;
      this.close();
      return;
    }
    if (!this.descartada) {
      $('#rate-name').textContent = c.nombre.split(' ')[0] + ', tu opinión nos ayuda a mejorar';
      const v = c.calificacion_vence ? new Date(c.calificacion_vence) : null;
      $('#rate-vence').textContent = v
        ? 'Puedes calificar hasta las ' +
          v.toLocaleTimeString('es-CO', { hour: 'numeric', minute: '2-digit' })
        : '';
      this.open();
    }
  },
};

$('#rate-skip').onclick = () => {
  Rate.descartada = true;
  Rate.close();
  $('#c-rate').classList.remove('hidden');
};
$('#c-rate').onclick = () => {
  Rate.descartada = false;
  $('#c-rate').classList.add('hidden');
  Rate.open();
};
$('#rate-platos').onclick = e => {
  const b = e.target.closest('.plato');
  if (!b) return;
  const k = b.dataset.k;
  const on = !Rate.comio.has(k);
  on ? Rate.comio.add(k) : Rate.comio.delete(k);
  b.classList.toggle('on', on);
  b.setAttribute('aria-pressed', String(on));
};

$('#rate-comment').oninput = e => {
  $('#rate-count').textContent = e.target.value.length;
};

// Envía la calificación
$('#rate-form').addEventListener('submit', async e => {
  e.preventDefault();
  if (Rate.general() === null) return ($('#rate-error').textContent = 'Califica servicio, comida y lugar.');
  const btn = $('#rate-send');
  const err = $('#rate-error');
  btn.disabled = true;
  err.textContent = '';
  const r = await api('/api/calificar', {
    method: 'POST',
    body: {
      id: Me.get(),
      servicio: Rate.vals.servicio,
      comida: Rate.vals.comida,
      lugar: Rate.vals.lugar,
      comio: [...Rate.comio],
      comentario: $('#rate-comment').value,
    },
  });
  if (!r.ok && r.status !== 409) {
    btn.disabled = false;
    return (err.textContent = r.error || 'No se pudo enviar. Intenta de nuevo.');
  }
  Rate.close();
  $('#c-rate').classList.add('hidden');
  Rate.descartada = false;
  toast(r.ok ? '¡Gracias por tu opinión!' : r.error);
  renderCard();
});
