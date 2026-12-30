'use strict';
// Tarjeta del cliente: sellos, VIP Gold, QR y referidos
const GOAL = 10;
const LINK_WEB = 'https://puta-delicia.onrender.com';

// Visitas con premio, por si el servidor no las envía
const VISITAS_PREMIO_BASE = [{ visita: 1 }, { visita: 4 }, { visita: 7 }, { visita: 10 }];

// Las 10 casillas; las de premio llevan el toro dorado
function stamps(v, premios) {
  const toro = `<svg viewBox="0 0 200 64.7" class="w-[84%]" aria-hidden="true"><use href="#toro"/></svg>`;
  const hitos = new Set((premios && premios.length ? premios : VISITAS_PREMIO_BASE).map(p => p.visita));
  return Array.from({ length: GOAL }, (_, i) => {
    const n = i + 1;
    const on = v >= n;
    if (hitos.has(n))
      return `<div class="stamp premio${on ? ' on' : ''}" role="img" aria-label="Visita ${n}: premio sorpresa${on ? ' (alcanzada)' : ''}">${toro}</div>`;
    return `<div class="stamp ${on ? 'on bg-fire text-white shadow-[0_0_14px_rgba(230,46,45,.5)]' : 'border-2 border-dashed border-[#444] text-[#4a4a4a]'}">${toro}</div>`;
  }).join('');
}

// Niveles del torito (iguales a lib/premios.js)
const SIGUIENTE_ETAPA = [
  { desde: 5, nombre: 'Novillo' },
  { desde: 12, nombre: 'Toro' },
  { desde: 25, nombre: 'El Putas de Putas' },
];

// Humo que sale por la nariz (cinco bocanadas por lado)
const HUMO = [-1, 1]
  .map(lado =>
    [0, 1, 2, 3, 4]
      .map(n => `<circle class="humo" cx="${100 + lado * 5}" cy="59" r="5" style="--lado:${lado};--n:${n}"/>`)
      .join(''),
  )
  .join('');

// Chispas que saltan desde un punto de la pantalla
function chispas(x, y) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  for (let n = 0; n < 24; n++) {
    const c = document.createElement('i');
    const giro = Math.random() * Math.PI * 2;
    const lejos = 40 + Math.random() * 70;
    c.className = 'chispa';
    c.style.left = x + 'px';
    c.style.top = y + 'px';
    document.body.append(c);
    c.animate(
      [
        { transform: 'none', opacity: 1 },
        {
          transform: `translate(${Math.cos(giro) * lejos}px, ${Math.sin(giro) * lejos + 30}px) scale(0.2)`,
          opacity: 0,
        },
      ],
      { duration: 500 + Math.random() * 400, easing: 'ease-out' },
    ).onfinish = () => c.remove();
  }
}

// Visita VIP: el toro echa humo y la estrella gira, estalla en chispas y reaparece.
// Los tiempos van con .visita en styles.css
function animarVisita(svg) {
  // Si llega otra visita antes de terminar, empieza de nuevo
  clearTimeout(svg.fin);
  clearTimeout(svg.estallido);
  svg.classList.remove('visita');
  svg.getBoundingClientRect();
  svg.classList.add('visita');
  // Se quita al terminar para que no se repita al volver a la pestaña
  svg.fin = setTimeout(() => svg.classList.remove('visita'), 3300);
  if (!svg.querySelector('.vip-estrella')) return;
  svg.estallido = setTimeout(() => {
    const r = svg.getBoundingClientRect();
    if (r.width) chispas(r.left + r.width / 2, r.top + r.height * 0.1);
  }, 2000);
}

// Torito VIP, más grande con cada visita
function toroVip(vip, chico) {
  const pct = Math.round(vip.escala * 100);
  // Más humo cuanto más pequeño el toro, para que siempre se note
  const humo = (vip.escala ** -0.6 * (chico ? 1.3 : 1)).toFixed(2);
  return `<div class="vip-toro${chico ? ' vip-toro-sm' : ''}" role="img" aria-label="${vip.etapa}: ${vip.visitas} visitas VIP">
    <div class="vip-toro-caja"><svg viewBox="${vip.estrella ? '-8 -31 216 95.7' : '-8 -1 216 66.7'}"${
      vip.estrella ? ' class="con-estrella"' : ''
    } style="width:${pct}%;--humo:${humo}" aria-hidden="true"><use href="#toro" width="200" height="64.7"/>${
      vip.estrella ? '<use class="vip-estrella" href="#estrella"/>' : ''
    }${HUMO}</svg></div>
    <p class="vip-etapa">${vip.etapa.toUpperCase()}</p></div>`;
}

function vipTexto(vip) {
  const sig = SIGUIENTE_ETAPA.find(e => e.desde > vip.visitas);
  return sig
    ? `${sig.desde - vip.visitas === 1 ? 'Te falta 1 visita' : `Te faltan ${sig.desde - vip.visitas} visitas`} para ser ${sig.nombre}`
    : '¡Llegaste a lo más alto! Sigue creciendo con cada visita';
}

// Dibuja los sellos o el torito solo si algo cambió (redibujar reinicia la animación).
// Devuelve cuánto dura la animación de la visita nueva (0 si no hay)
function pintarSellos(box, c, chico) {
  const vip = c.vip;
  const html = vip ? toroVip(vip, chico) : stamps(c.puntos, c.premios);
  const antes = box.pintado;
  box.pintado = { id: c.id, vip, puntos: c.puntos, html };
  const mismo = antes && antes.id === c.id && !antes.vip === !vip;
  if (mismo && antes.html === html) return 0;

  const nuevo = document.createElement('div');
  nuevo.innerHTML = html;
  if (mismo && vip) {
    // El mismo torito crece hasta su nuevo tamaño; solo se cambia al ganar la estrella
    if (antes.vip.estrella === vip.estrella) {
      box.querySelector('svg').style.cssText = nuevo.querySelector('svg').style.cssText;
      box.querySelector('.vip-etapa').textContent = nuevo.querySelector('.vip-etapa').textContent;
      box.firstElementChild.setAttribute('aria-label', nuevo.firstElementChild.getAttribute('aria-label'));
    } else box.innerHTML = html;
    if (vip.visitas <= antes.vip.visitas) return 0;
    animarVisita(box.querySelector('svg'));
    return vip.estrella ? 3400 : 2500;
  }
  // Tarjeta normal: solo se marcan los sellos nuevos
  if (mismo && !vip && c.puntos > antes.puntos) {
    const sellos = [...nuevo.children];
    for (let n = antes.puntos; n < Math.min(c.puntos, GOAL); n++) {
      sellos[n].classList.add('marcado');
      box.children[n].replaceWith(sellos[n]);
      sellos[n].firstElementChild.insertAdjacentHTML('beforeend', HUMO);
    }
    return 1500;
  }
  box.innerHTML = html;
  return 0;
}

// Pide los datos y dibuja la tarjeta
async function renderCard() {
  const id = Me.get();
  const vacio = $('#card-empty');
  const cont = $('#card-content');
  if (!id) {
    vacio.classList.remove('hidden');
    cont.classList.add('hidden');
    return;
  }
  const r = await api('/api/cliente/' + encodeURIComponent(id));
  if (r.status === 404) {
    Me.clear();
    return renderCard();
  }
  if (!r.ok) {
    if (cont.classList.contains('hidden')) toast(r.error);
    return;
  }
  const c = r.cliente;
  vacio.classList.add('hidden');
  cont.classList.remove('hidden');
  $('#c-name').textContent = c.nombre;
  const vip = c.vip;
  $('#c-card').classList.toggle('vip-gold', !!vip);
  $('#c-label').textContent = vip ? 'MIEMBRO VIP GOLD' : 'MIEMBRO VIP';
  $('#c-progress').textContent = vip
    ? `${vip.visitas} ${vip.visitas === 1 ? 'VISITA' : 'VISITAS'} VIP`
    : `${c.puntos} / ${GOAL} VISITAS`;
  $('#c-stamps').classList.toggle('stamps', !vip);
  const espera = pintarSellos($('#c-stamps'), c);
  $('#c-vip').classList.toggle('hidden', !vip);
  if (vip) {
    $('#c-vip-desc').textContent = `${vip.descuento}% DE DESCUENTO`;
    $('#c-vip-sig').textContent = vipTexto(vip);
  }
  $('#c-reward').classList.toggle('hidden', !c.premio_listo);
  if (c.premio_listo)
    $('#c-reward').textContent = c.premio ? c.premio.aviso : '¡Tu cortesía está lista! Muéstrala en caja.';
  // Tras sumar una visita, deja ver la animación antes de pedir la calificación
  if (espera)
    setTimeout(() => {
      if (Me.get() === c.id && $('#view-tarjeta').classList.contains('active')) Rate.sync(c);
    }, espera);
  else Rate.sync(c);
  pintarRef(c.ref);
  $('#c-code').textContent = c.id;
  if (qrFor !== c.id) {
    const q = $('#qr');
    q.innerHTML = '';
    if (window.QRCode)
      new QRCode(q, { text: c.id, width: 170, height: 170, colorDark: '#000', colorLight: '#fff' });
    else q.textContent = 'QR no disponible sin conexión';
    qrFor = c.id;
  }
}

// La pregunta «¿Te invitó alguien?» ya se cerró en esta sesión
let refCerrado = false;

// Código propio, conteos y pregunta de quién lo invitó
function pintarRef(r) {
  if (!r) return $('#c-ref').classList.add('hidden');
  $('#c-ref').classList.remove('hidden');
  $('#c-ref-code').textContent = r.codigo || '';
  $('#c-share').disabled = !r.codigo;
  const veces = r.compartidos || 0;
  const n = r.referidos || 0;
  $('#c-ref-stats').textContent =
    `${n === 1 ? '1 persona se unió con tu código' : `${n} personas se unieron con tu código`} · lo has compartido ${veces === 1 ? '1 vez' : `${veces} veces`}`;

  if (r.preguntar && !refCerrado) {
    $('#refq').classList.add('show');
  } else $('#refq').classList.remove('show');
}

const vecesTexto = n => (n === 1 ? '1 vez' : n + ' veces');

// Comparte el enlace; si no se puede, lo copia
$('#c-share').onclick = async () => {
  const id = Me.get();
  const codigo = $('#c-ref-code').textContent;
  if (!id || !codigo) return;
  const url = `${LINK_WEB}/?ref=${encodeURIComponent(codigo)}`;
  const texto = `Únete al Club BBQ de Puta Delicia 🍖 y gana premios en tus visitas. Usa mi código de referido: ${codigo}`;
  api('/api/compartir', { method: 'POST', body: { id } }).then(r => {
    if (r.ok)
      $('#c-ref-stats').textContent = $('#c-ref-stats').textContent.replace(
        /lo has compartido .*/,
        'lo has compartido ' + vecesTexto(r.compartidos),
      );
  });
  try {
    if (navigator.share) {
      await navigator.share({ title: 'Puta Delicia BBQ', text: texto, url });
      return;
    }
  } catch (e) {
    if (e && e.name === 'AbortError') return;
  }
  try {
    await navigator.clipboard.writeText(`${texto}\n${url}`);
    toast('Enlace copiado. ¡Pégalo en WhatsApp!');
  } catch {
    window.prompt('Copia y comparte este enlace:', `${texto} ${url}`);
  }
};

function cerrarRefq() {
  refCerrado = true;
  $('#refq').classList.remove('show');
  $('#refq-input').value = '';
  $('#refq-err').textContent = '';
}
$('#refq-x').onclick = () => {
  const id = Me.get();
  cerrarRefq();
  api('/api/referido/omitir', { method: 'POST', body: { id } });
};
$('#refq-form').addEventListener('submit', async e => {
  e.preventDefault();
  const id = Me.get();
  const codigo = $('#refq-input').value.trim().toUpperCase();
  const err = $('#refq-err');
  const btn = $('#refq-ok');
  err.textContent = '';
  if (!codigo) return (err.textContent = 'Escribe el código de quien te invitó.');
  btn.disabled = true;
  const r = await api('/api/referido', { method: 'POST', body: { id, codigo } });
  btn.disabled = false;
  if (!r.ok) return (err.textContent = r.error || 'No se pudo aplicar el código.');
  cerrarRefq();
  pintarRef(r.ref);
  toast('¡Código aplicado!');
});

// La tarjeta se inclina hacia el cursor o el dedo, y al inclinar el celular
let tocando = false;
function girar(x, y) {
  $('#c-card').style.setProperty('--giro-x', x + 'deg');
  $('#c-card').style.setProperty('--giro-y', y + 'deg');
}
function inclinar(e) {
  const t = $('#c-card');
  const r = t.parentElement.getBoundingClientRect();
  tocando = true;
  girar(
    ((e.clientY - r.top) / t.offsetHeight - 0.5) * 12,
    ((e.clientX - r.left) / t.offsetWidth - 0.5) * -16,
  );
}
$('#c-card').addEventListener('pointerdown', inclinar);
$('#c-card').addEventListener('pointermove', inclinar);
$('#c-card').addEventListener('pointerleave', () => {
  tocando = false;
  girar(0, 0);
});

// Posición de reposo: sigue despacio al celular para que la tarjeta vuelva al centro
// shortcut: pensado para el celular en vertical; cambiar los ejes si se usa acostado
let reposo = null;
window.addEventListener('deviceorientation', e => {
  if (e.beta == null || e.gamma == null || tocando) return;
  if (!$('#view-tarjeta').classList.contains('active')) return (reposo = null);
  reposo ??= { b: e.beta, g: e.gamma };
  const db = e.beta - reposo.b;
  const dg = e.gamma - reposo.g;
  reposo.b += db * 0.02;
  reposo.g += dg * 0.02;
  const tope = n => Math.max(-12, Math.min(12, n * 0.6));
  girar(tope(-db), tope(dg));
});

// iPhone solo da el sensor si el cliente lo acepta tras un toque
if (window.DeviceOrientationEvent?.requestPermission)
  $('#c-card').addEventListener('click', () => DeviceOrientationEvent.requestPermission().catch(() => {}), {
    once: true,
  });
