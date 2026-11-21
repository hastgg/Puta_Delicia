'use strict';
/* Puta Delicia BBQ House — lógica del frontend (habla con la API del servidor) */
const GOAL = 10, $ = s => document.querySelector(s);

/* Librerías pesadas (jsQR, Chart.js): se descargan solo cuando se necesitan, desde este mismo servidor (public/vendor) */
const libs = {};
function cargarLib(src) {
  if (!libs[src]) libs[src] = new Promise((ok, no) => {
    const t = document.createElement('script');
    t.src = src; t.onload = ok; t.onerror = () => { delete libs[src]; t.remove(); no(new Error('No cargó ' + src)); };
    document.head.appendChild(t);
  });
  return libs[src];
}

/* ================= API ================= */
// Mismo servidor por defecto. Si abres el archivo con doble clic (file://) apunta a localhost:3000.
const API = window.API_URL || (location.protocol === 'file:' ? 'http://localhost:3000' : '');
async function api(ruta, { method = 'GET', body, pin } = {}) {
  try {
    const r = await fetch(API + ruta, {
      method,
      headers: { ...(body && { 'Content-Type': 'application/json' }), ...(pin && { 'x-pin': encodeURIComponent(pin) }) },
      body: body ? JSON.stringify(body) : undefined
    });
    const data = await r.json().catch(() => ({}));
    return { ...data, ok: r.ok && data.ok !== false, status: r.status };
  } catch { return { ok: false, status: 0, error: 'No hay conexión con el servidor.' }; }
}

/* ================= Sesión (solo guarda el ID del cliente y el PIN de la sesión) ================= */
const Me = {
  get() { try { return localStorage.getItem('pd_me'); } catch { return null; } },
  set(id) { try { localStorage.setItem('pd_me', id); } catch {} },
  clear() { try { localStorage.removeItem('pd_me'); } catch {} }
};
/* ================= Referidos: enlace que se comparte y código que llega en él (?ref=REF-XXXXXX) ================= */
const LINK_WEB = 'https://puta-delicia.onrender.com';
const Ref = {
  get() { try { return localStorage.getItem('pd_ref') || ''; } catch { return ''; } },
  set(c) { try { localStorage.setItem('pd_ref', c); } catch {} },
  clear() { try { localStorage.removeItem('pd_ref'); } catch {} },
};
(() => {                                                          // si llegó por el enlace de un amigo, se recuerda el código hasta que se registre o lo use
  try {
    const c = (new URLSearchParams(location.search).get('ref') || '').trim().toUpperCase();
    if (/^[A-Z0-9-]{4,20}$/.test(c)) Ref.set(c);
  } catch {}
})();
let pin = sessionStorage.getItem('pd_pin') || '', staffId = null, qrFor = null, poll = null;

/* ================= Navegación ================= */
function tab(name) {
  document.querySelectorAll('.view').forEach(v => v.classList.toggle('active', v.id === 'view-' + name));
  document.querySelectorAll('.tab').forEach(t => {
    const on = t.dataset.tab === name || (['recuperar', 'terminos'].includes(name) && t.dataset.tab === 'registro') || (name === 'admin' && t.dataset.tab === 'caja');
    t.className = 'tab flex-1 py-4 border-b-2 transition-colors font-display text-xl tracking-wider font-normal ' + (on ? 'text-white border-fire' : 'text-[#A3A3A3] border-transparent hover:text-white');
  });
  clearInterval(poll);
  document.body.classList.toggle('wide', name === 'admin');   // el panel admin usa más ancho
  document.dispatchEvent(new Event('pd:tab'));     // el escáner se apaga al cambiar de pestaña
  if (name === 'tarjeta') { renderCard(); poll = setInterval(renderCard, 8000); } // refleja visitas sumadas en caja
  if (name === 'caja') showStaff(!!pin);
  if (name === 'admin') Admin.enter();
}
document.querySelectorAll('[data-tab],[data-go]').forEach(b => b.onclick = () => tab(b.dataset.tab || b.dataset.go));

$('#btn-enter').onclick = () => {
  const s = $('#splash'); s.classList.add('opacity-0', 'pointer-events-none');
  setTimeout(() => s.classList.add('hidden'), 700);
  tab(Me.get() ? 'tarjeta' : 'registro');
};
tab('registro');

/* ================= Sellos (10 casillas: 5 + 5; las de premio, con el toro dorado) ================= */
// En qué visitas hay premio (el servidor las manda; estas son por si aún no llegan). El premio en sí NO se muestra:
// se revela con el aviso de la tarjeta cuando el cliente llega a él.
const VISITAS_PREMIO_BASE = [{ visita: 1 }, { visita: 4 }, { visita: 7 }, { visita: 10 }];
function stamps(v, premios) {
  const toro = `<svg viewBox="0 0 200 64.7" class="w-[84%]" aria-hidden="true"><use href="#toro"/></svg>`;
  const hitos = new Set((premios && premios.length ? premios : VISITAS_PREMIO_BASE).map(p => p.visita));
  return Array.from({ length: GOAL }, (_, i) => {
    const n = i + 1, on = v >= n;
    if (hitos.has(n)) return `<div class="stamp premio${on ? ' on' : ''}" role="img" aria-label="Visita ${n}: premio sorpresa${on ? ' (alcanzada)' : ''}">${toro}</div>`;
    return `<div class="stamp ${on ? 'bg-fire text-white shadow-[0_0_14px_rgba(230,46,45,.5)]' : 'border-2 border-dashed border-[#444] text-[#4a4a4a]'}">${toro}</div>`;
  }).join('');
}

/* ================= VIP Gold: el torito que crece con cada visita ================= */
// El servidor manda `vip` = { descuento, visitas, etapa, escala (0..1) }. El torito mide (escala × 100)% del espacio disponible.
const SIGUIENTE_ETAPA = [{ desde: 5, nombre: 'Novillo' }, { desde: 12, nombre: 'Toro' }, { desde: 25, nombre: 'El Putas de Putas' }];   // igual que lib/premios.js (solo para el texto «te faltan…»)
function toroVip(vip, chico) {
  const pct = Math.round(vip.escala * 100);
  return `<div class="vip-toro${chico ? ' vip-toro-sm' : ''}" role="img" aria-label="${vip.etapa}: ${vip.visitas} visitas VIP">
    <div class="vip-toro-caja">${vip.sombrero
      ? `<svg viewBox="0 0 216 88.7" style="width:${pct}%" aria-hidden="true"><use href="#toro-vip"/></svg>`          // el último nivel lleva sombrero vaquero
      : `<svg viewBox="-8 -1 216 66.7" class="sin-sombrero" style="width:${pct}%" aria-hidden="true"><use href="#toro" x="0" y="0" width="200" height="64.7"/></svg>`}</div>
    <p class="vip-etapa">${vip.etapa.toUpperCase()}</p></div>`;
}
function vipTexto(vip) {
  const sig = SIGUIENTE_ETAPA.find(e => e.desde > vip.visitas);
  return sig ? `${sig.desde - vip.visitas === 1 ? 'Te falta 1 visita' : `Te faltan ${sig.desde - vip.visitas} visitas`} para ser ${sig.nombre}` : '¡Llegaste a lo más alto! Sigue creciendo con cada visita';
}

/* ================= Registro ================= */
if (Ref.get()) { $('#reg-ref-c').textContent = Ref.get(); $('#reg-ref').classList.remove('hidden'); }
$('#form').addEventListener('submit', async e => {
  e.preventDefault();
  const f = e.target, d = new FormData(f), err = $('#form-error'), btn = f.querySelector('[type=submit]');
  err.textContent = '';
  if (!f.terms.checked) return err.textContent = 'Debes aceptar los términos y condiciones para unirte.';
  btn.disabled = true;
  const r = await api('/api/registro', { method: 'POST', body: {
    nombre: d.get('name'), whatsapp: d.get('phone'), correo: d.get('email'), fecha_nacimiento: d.get('birth'),
    acepta_terminos: f.terms.checked, acepta_notificaciones: f.consent.checked, ref: Ref.get() || undefined
  }});
  btn.disabled = false;
  if (!r.ok) return err.textContent = r.error || 'No se pudo completar el registro.';
  Me.set(r.cliente.id); refCerrado = false; Ref.clear(); $('#reg-ref').classList.add('hidden'); f.reset();
  toast('¡Bienvenido al Club BBQ!'); tab('tarjeta');
});

/* ================= Recuperar tarjeta ================= */
$('#form-recuperar').addEventListener('submit', async e => {
  e.preventDefault();
  const f = e.target, d = new FormData(f), err = $('#rec-error'), btn = f.querySelector('[type=submit]');
  err.textContent = ''; btn.disabled = true;
  const r = await api('/api/recuperar', { method: 'POST', body: { nombre: d.get('nombre'), ultimos4: d.get('ultimos4') } });
  btn.disabled = false;
  if (!r.ok) return err.textContent = r.error || 'No se pudo recuperar la tarjeta.';
  Me.set(r.cliente.id); f.reset();
  toast('¡Qué bueno verte de nuevo, ' + r.cliente.nombre.split(' ')[0] + '!'); tab('tarjeta');
});

/* ================= Tarjeta VIP ================= */
async function renderCard() {
  const id = Me.get(), vacio = $('#card-empty'), cont = $('#card-content');
  if (!id) { vacio.classList.remove('hidden'); cont.classList.add('hidden'); return; }
  const r = await api('/api/cliente/' + encodeURIComponent(id));
  if (r.status === 404) { Me.clear(); return renderCard(); }
  if (!r.ok) { if (cont.classList.contains('hidden')) toast(r.error); return; }
  const c = r.cliente;
  vacio.classList.add('hidden'); cont.classList.remove('hidden');
  $('#c-name').textContent = c.nombre;
  const vip = c.vip;
  $('#c-card').classList.toggle('vip-gold', !!vip);
  $('#c-label').textContent = vip ? 'MIEMBRO VIP GOLD' : 'MIEMBRO VIP';
  $('#c-progress').textContent = vip ? `${vip.visitas} ${vip.visitas === 1 ? 'VISITA' : 'VISITAS'} VIP` : `${c.puntos} / ${GOAL} VISITAS`;
  $('#c-stamps').innerHTML = vip ? toroVip(vip) : stamps(c.puntos, c.premios);
  $('#c-stamps').classList.toggle('stamps', !vip);
  $('#c-vip').classList.toggle('hidden', !vip);
  if (vip) { $('#c-vip-desc').textContent = `${vip.descuento}% DE DESCUENTO`; $('#c-vip-sig').textContent = vipTexto(vip); }
  $('#c-reward').classList.toggle('hidden', !c.premio_listo);
  if (c.premio_listo) $('#c-reward').textContent = c.premio ? c.premio.aviso : '¡Tu cortesía está lista! Muéstrala en caja.';
  Rate.sync(c);
  pintarRef(c.ref);
  $('#c-code').textContent = c.id;
  if (qrFor !== c.id) {
    const q = $('#qr'); q.innerHTML = '';
    if (window.QRCode) new QRCode(q, { text: c.id, width: 170, height: 170, colorDark: '#000', colorLight: '#fff' });
    else q.textContent = 'QR no disponible sin conexión';
    qrFor = c.id;
  }
}

/* ================= Referidos en la tarjeta ================= */
let refCerrado = false;                                           // ya respondió o cerró la pregunta en esta sesión (el servidor lo recuerda para siempre)
function pintarRef(r) {
  if (!r) return $('#c-ref').classList.add('hidden');
  $('#c-ref').classList.remove('hidden');
  $('#c-ref-code').textContent = r.codigo || '';
  $('#c-share').disabled = !r.codigo;
  const veces = r.compartidos || 0, n = r.referidos || 0;
  $('#c-ref-stats').textContent = `${n === 1 ? '1 persona se unió con tu código' : `${n} personas se unieron con tu código`} · lo has compartido ${veces === 1 ? '1 vez' : `${veces} veces`}`;
  // La pregunta «¿te invitó alguien?» sale una sola vez, solo a quien se registra por primera vez, y se cierra al responder o con la X
  if (r.preguntar && !refCerrado) { $('#refq').classList.add('show'); }
  else $('#refq').classList.remove('show');
}
$('#c-share').onclick = async () => {
  const id = Me.get(), codigo = $('#c-ref-code').textContent; if (!id || !codigo) return;
  const url = `${LINK_WEB}/?ref=${encodeURIComponent(codigo)}`;
  const texto = `Únete al Club BBQ de Puta Delicia 🍖 y gana premios en tus visitas. Usa mi código de referido: ${codigo}`;
  api('/api/compartir', { method: 'POST', body: { id } }).then(r => {          // cada toque se cuenta, aunque luego cancele
    if (r.ok) $('#c-ref-stats').textContent = $('#c-ref-stats').textContent.replace(/lo has compartido .*/, `lo has compartido ${r.compartidos === 1 ? '1 vez' : `${r.compartidos} veces`}`);
  });
  try {
    if (navigator.share) { await navigator.share({ title: 'Puta Delicia BBQ', text: texto, url }); return; }
  } catch (e) { if (e && e.name === 'AbortError') return; }
  try { await navigator.clipboard.writeText(`${texto}\n${url}`); toast('Enlace copiado. ¡Pégalo en WhatsApp!'); }
  catch { window.prompt('Copia y comparte este enlace:', `${texto} ${url}`); }
};
function cerrarRefq() { refCerrado = true; $('#refq').classList.remove('show'); $('#refq-input').value = ''; $('#refq-err').textContent = ''; }
$('#refq-x').onclick = () => { const id = Me.get(); cerrarRefq(); api('/api/referido/omitir', { method: 'POST', body: { id } }); };   // «nadie me invitó»
$('#refq-form').addEventListener('submit', async e => {
  e.preventDefault();
  const id = Me.get(), codigo = $('#refq-input').value.trim().toUpperCase(), err = $('#refq-err'), btn = $('#refq-ok');
  err.textContent = '';
  if (!codigo) return err.textContent = 'Escribe el código de quien te invitó.';
  btn.disabled = true;
  const r = await api('/api/referido', { method: 'POST', body: { id, codigo } });
  btn.disabled = false;
  if (!r.ok) return err.textContent = r.error || 'No se pudo aplicar el código.';
  cerrarRefq(); pintarRef(r.ref); toast('¡Código aplicado!');
});

/* ================= Calificación (aparece cuando caja suma una visita) ================= */
const STAR = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2.5l2.9 6.1 6.6.9-4.8 4.6 1.2 6.6L12 17.4l-5.9 3.3 1.2-6.6L2.5 9.5l6.6-.9z"/></svg>';
const ETIQUETAS = ['', 'Muy mala', 'Mejorable', 'Buena', 'Muy buena', '¡Excelente!'];
const CATS = ['servicio', 'comida', 'lugar'];
// Lo que pudo comer el cliente (igual que lib/platos.js; el servidor valida la lista)
const PLATOS = [['brisket', 'Brisket'], ['pulled_pork', 'Pulled Pork'], ['pork_ribs', 'Pork Ribs'], ['neck_roast', 'Neck Roast']];
// Misma ponderación que el servidor (el servidor es quien manda; esto es solo la vista previa)
const PESOS = { servicio: 1, comida: 1, lugar: 1 };
const Rate = {
  vals: {}, comio: new Set(), id: null, descartada: false,
  // Crea 5 estrellas dentro de `box`; llama a onPick(n) al elegir. Se puede cambiar de opinión.
  build(box, onPick) {
    box.innerHTML = '';
    for (let n = 1; n <= 5; n++) {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'star'; b.innerHTML = STAR;
      b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', 'false');
      b.setAttribute('aria-label', n + (n === 1 ? ' estrella' : ' estrellas'));
      b.onclick = () => { onPick(n); box.querySelectorAll('.star').forEach((s, i) => {
        s.classList.toggle('on', i < n); s.setAttribute('aria-checked', String(i + 1 === n)); }); };
      box.append(b);
    }
  },
  // Calificación general = promedio ponderado de las 3; se recalcula al instante
  general() {
    const hechas = CATS.filter(k => this.vals[k]);
    if (hechas.length < CATS.length) return null;
    const pt = CATS.reduce((a, k) => a + PESOS[k], 0);
    return Math.round(CATS.reduce((a, k) => a + this.vals[k] * PESOS[k], 0) / pt * 10) / 10;
  },
  pintarGeneral() {
    const g = this.general();
    $('#rate-general-fill').style.width = g ? (g / 5 * 100) + '%' : '0';
    $('#rate-general-num').textContent = g ? g.toFixed(1) : '';
    $('#rate-general-label').textContent = g ? ETIQUETAS[Math.round(g)] : '';
    $('#rate-general').setAttribute('aria-label', g ? `Calificación general: ${g.toFixed(1)} de 5` : 'Calificación general: sin calificar');
    $('#rate-send').disabled = !g;
  },
  reset() {
    this.vals = {}; this.comio = new Set();
    $('#rate-platos').innerHTML = PLATOS.map(([k, n]) => `<button type="button" class="plato" data-k="${k}" aria-pressed="false">${n}</button>`).join('');
    $('#rate-comment').value = ''; $('#rate-count').textContent = '0'; $('#rate-error').textContent = '';
    for (const id of ['#rate-general .gstars-base', '#rate-general-fill']) $(id).innerHTML = STAR.repeat(5);
    this.pintarGeneral();
    document.querySelectorAll('#rate-form .stars').forEach(box => this.build(box, n => { this.vals[box.dataset.key] = n; this.pintarGeneral(); }));
  },
  open() {
    if (!$('#rate').classList.contains('show')) { this.reset(); $('#rate').classList.add('show'); }
  },
  close() { $('#rate').classList.remove('show'); },
  // Se llama cada vez que se refresca la tarjeta: muestra el formulario solo si hay una visita por calificar
  sync(c) {
    if (this.id !== c.id) { this.id = c.id; this.descartada = false; }
    const pend = !!c.calificacion_pendiente;
    $('#c-rate').classList.toggle('hidden', !(pend && this.descartada));
    if (!pend) { this.descartada = false; this.close(); return; }
    if (!this.descartada) {
      $('#rate-name').textContent = (c.nombre.split(' ')[0]) + ', tu opinión nos ayuda a mejorar';
      const v = c.calificacion_vence ? new Date(c.calificacion_vence) : null;
      $('#rate-vence').textContent = v ? 'Puedes calificar hasta las ' + v.toLocaleTimeString('es-CO', { hour: 'numeric', minute: '2-digit' }) : '';
      this.open();
    }
  }
};
$('#rate-skip').onclick = () => { Rate.descartada = true; Rate.close(); $('#c-rate').classList.remove('hidden'); };
$('#c-rate').onclick = () => { Rate.descartada = false; $('#c-rate').classList.add('hidden'); Rate.open(); };
$('#rate-platos').onclick = e => {
  const b = e.target.closest('.plato'); if (!b) return;
  const k = b.dataset.k, on = !Rate.comio.has(k);
  on ? Rate.comio.add(k) : Rate.comio.delete(k);
  b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on));
};
$('#rate-comment').oninput = e => { $('#rate-count').textContent = e.target.value.length; };
$('#rate-form').addEventListener('submit', async e => {
  e.preventDefault();
  if (Rate.general() === null) return $('#rate-error').textContent = 'Califica servicio, comida y lugar.';
  const btn = $('#rate-send'), err = $('#rate-error'); btn.disabled = true; err.textContent = '';
  const r = await api('/api/calificar', { method: 'POST', body: { id: Me.get(), servicio: Rate.vals.servicio, comida: Rate.vals.comida, lugar: Rate.vals.lugar, comio: [...Rate.comio], comentario: $('#rate-comment').value } });
  if (!r.ok && r.status !== 409) { btn.disabled = false; return err.textContent = r.error || 'No se pudo enviar. Intenta de nuevo.'; }
  Rate.close(); $('#c-rate').classList.add('hidden'); Rate.descartada = false;
  toast(r.ok ? '¡Gracias por tu opinión!' : r.error);
  renderCard();
});

/* ================= Caja / Staff ================= */
function showStaff(open) {
  $('#s-lock').classList.toggle('hidden', open);
  $('#s-main').classList.toggle('hidden', !open);
  if (open && staffId) cargarStaff(staffId);
}
$('#s-unlock').onclick = async () => {
  const p = $('#s-pin').value.trim(); if (!p) return;
  const r = await api('/api/verificar-pin', { method: 'POST', pin: p });
  if (!r.ok) return toast(r.error || 'PIN incorrecto');
  pin = p; sessionStorage.setItem('pd_pin', p); $('#s-pin').value = ''; showStaff(true);
};
function cerrarCaja() { pin = ''; staffId = null; sessionStorage.removeItem('pd_pin'); $('#s-code').value = ''; pintarStaff(null); showStaff(false); }
$('#s-close').onclick = cerrarCaja;
$('#s-pin').onkeydown = e => { if (e.key === 'Enter') $('#s-unlock').click(); };
$('#s-code').onkeydown = e => { if (e.key === 'Enter') $('#s-search').click(); };

function pintarStaff(c) {
  $('#s-results').innerHTML = '';
  $('#s-panel').classList.toggle('hidden', !c);
  $('#s-empty').classList.toggle('hidden', !!c);
  if (!c) return;
  staffId = c.id;
  $('#s-name').textContent = c.nombre;
  $('#s-contact').textContent = `${c.id} · ${c.whatsapp} · ${c.correo}`;
  const vip = c.vip;
  $('#s-panel').classList.toggle('vip-gold', !!vip);
  $('#s-visits').textContent = vip ? vip.visitas : c.puntos;
  $('#s-count').classList.toggle('hidden', !!vip);
  $('#s-vip').classList.toggle('hidden', !vip);
  if (vip) $('#s-vip-desc').textContent = `Aplicar ${vip.descuento}% de descuento en la cuenta`;
  $('#s-stamps').innerHTML = vip ? toroVip(vip, true) : stamps(c.puntos, c.premios);
  $('#s-stamps').classList.toggle('stamps', !vip); $('#s-stamps').classList.toggle('stamps-sm', !vip);
  $('#s-add').disabled = (c.puntos >= GOAL && !vip) || !!c.premio_listo;      // con un premio sin entregar, primero se canjea (el VIP siempre puede sumar)
  $('#s-redeem').disabled = !c.premio_listo;
  $('#s-redeem').textContent = vip ? 'VIP GOLD · SIN CANJES' : c.premio_listo ? `CANJEAR ${(c.premio ? c.premio.corto : 'PREMIO').toUpperCase()}` : 'CANJEAR PREMIO';
}
async function cargarStaff(id) {
  const r = await api('/api/cliente/' + encodeURIComponent(id), { pin });
  r.ok ? pintarStaff(r.cliente) : toast(r.error);
}
$('#s-search').onclick = async () => {
  const q = $('#s-code').value.trim(); if (!q) return;
  const r = await api('/api/buscar?q=' + encodeURIComponent(q), { pin });
  if (r.status === 401) { $('#s-close').click(); return toast('El PIN ya no es válido. Ingrésalo de nuevo.'); }
  if (!r.ok) return toast(r.error);
  if (!r.resultados.length) return toast('No se encontró ningún cliente');
  if (r.resultados.length === 1) return pintarStaff(r.resultados[0]);
  const lista = $('#s-results'); lista.innerHTML = '';
  r.resultados.forEach(c => {                       // varios resultados: elegir uno (textContent evita inyección HTML)
    const b = document.createElement('button');
    b.className = 'btn !text-left !font-semibold bg-ink border border-[#333] hover:border-fire !py-3 px-4';
    b.textContent = `${c.nombre} · ${c.id}`;
    b.onclick = () => pintarStaff(c);
    lista.append(b);
  });
};
/* ================= Escáner de QR con la cámara (caja) ================= */
// Usa el lector nativo del navegador (BarcodeDetector) y, si no existe, la librería jsQR.
// La cámara solo funciona con HTTPS (o localhost): es una regla del navegador.
const Scan = {
  stream: null, raf: 0, on: false, det: null, canvas: null, ultimo: 0, aviso: 0,
  msg(t) { $('#scan-msg').textContent = t || ''; },
  async open() {
    if (this.on) return;
    if (!navigator.mediaDevices?.getUserMedia) return toast('La cámara requiere conexión segura (https). Escribe el código a mano.');
    this.on = true; this.msg('');
    $('#scan').classList.add('show');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
      if (!this.on) { stream.getTracks().forEach(t => t.stop()); return; }     // lo cerraron mientras pedía permiso
      this.stream = stream;
      const v = $('#scan-video'); v.srcObject = stream; await v.play();
    } catch (e) {
      this.close();
      return toast(e.name === 'NotAllowedError' ? 'Permiso de cámara denegado. Actívalo en el navegador.' : 'No se pudo abrir la cámara.');
    }
    if ('BarcodeDetector' in window) { try { this.det = new BarcodeDetector({ formats: ['qr_code'] }); } catch { this.det = null; } }
    if (!this.det && !window.jsQR) {
      try { await cargarLib('vendor/jsQR.js'); } catch { this.close(); return toast('No se pudo cargar el lector de QR. Revisa la conexión.'); }
      if (!this.on) return;                                      // lo cerraron mientras cargaba el lector
    }
    this.loop();
  },
  close() {
    this.on = false; cancelAnimationFrame(this.raf);
    this.stream?.getTracks().forEach(t => t.stop()); this.stream = null;
    const v = $('#scan-video'); v.pause(); v.srcObject = null;
    $('#scan').classList.remove('show');
  },
  loop() {
    if (!this.on) return;
    this.raf = requestAnimationFrame(async () => {
      const v = $('#scan-video'), ahora = performance.now();
      if (v.readyState >= 2 && ahora - this.ultimo > 120) {      // ~8 lecturas por segundo
        this.ultimo = ahora;
        const texto = await this.leer(v).catch(() => '');
        if (texto && this.on) return this.encontrado(texto);
      }
      this.loop();
    });
  },
  async leer(v) {
    if (this.det) { const r = await this.det.detect(v); return r[0]?.rawValue || ''; }
    const w = v.videoWidth, h = v.videoHeight; if (!w) return '';
    const k = Math.min(1, 640 / w), cw = Math.round(w * k), ch = Math.round(h * k);
    const c = this.canvas ||= document.createElement('canvas'); c.width = cw; c.height = ch;
    const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(v, 0, 0, cw, ch);
    return window.jsQR(x.getImageData(0, 0, cw, ch).data, cw, ch, { inversionAttempts: 'dontInvert' })?.data || '';
  },
  encontrado(texto) {
    const m = /PD-[0-9A-Z]{6}/i.exec(texto);
    if (!m) {                                                   // un QR que no es de la tarjeta: se ignora y se sigue buscando
      this.msg('Ese QR no es de una tarjeta Puta Delicia');
      clearTimeout(this.aviso); this.aviso = setTimeout(() => this.msg(''), 2000);
      return this.loop();
    }
    navigator.vibrate?.(80);
    this.close();
    $('#s-code').value = m[0].toUpperCase();
    $('#s-search').click();
  }
};
$('#s-scan').onclick = () => Scan.open();
$('#scan-close').onclick = () => Scan.close();
document.addEventListener('pd:tab', () => Scan.close());
document.addEventListener('keydown', e => { if (e.key === 'Escape' && Scan.on) Scan.close(); });

async function accion(ruta, mensaje) {
  if (!staffId) return;
  $('#s-add').disabled = $('#s-redeem').disabled = true;     // evita doble toque
  const r = await api(ruta, { method: 'POST', body: { id: staffId }, pin });
  if (!r.ok) { toast(r.error || 'No se pudo completar la acción'); return cargarStaff(staffId); }
  pintarStaff(r.cliente); toast(mensaje(r));
}
$('#s-add').onclick = () => accion('/api/sumar-punto', r => r.cliente.vip ? `VIP Gold: aplica ${r.cliente.vip.descuento}% de descuento · ${r.cliente.vip.etapa}` : r.premio_listo ? `¡Premio desbloqueado: ${r.cliente.premio ? r.cliente.premio.nombre : 'cortesía'}!` : 'Visita sumada');
$('#s-redeem').onclick = () => accion('/api/canjear-premio', r => (r.vip_nuevo ? `Premio canjeado. ¡Ahora es VIP Gold! (${r.cliente.vip.descuento}% de por vida)` : 'Premio canjeado'));

$('#s-delete').onclick = async () => {
  if (!staffId) return;
  if (!confirm('¿Eliminar a este cliente y todo su historial? No se puede deshacer.')) return;
  const p = prompt('Contraseña del dueño'); if (!p) return;
  const r = await api('/api/eliminar-cliente', { method: 'POST', body: { id: staffId }, pin: p });
  if (!r.ok) return toast(r.status === 401 ? 'Contraseña del dueño incorrecta' : (r.error || 'No se pudo eliminar'));
  staffId = null; pintarStaff(null); toast('Cliente eliminado');
};

$('#s-admin').onclick = () => tab('admin');

/* ================= Aviso flotante ================= */
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.remove('translate-y-24');
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.add('translate-y-24'), 2300);
}

/* ================= Acceso oculto a Caja ================= */
function mostrarCaja(on) {
  $('#tab-caja').hidden = !on;
  $('#toro-secreto').classList.toggle('text-fire', on);
$('#toro-secreto').classList.toggle('text-[#2b2b2b]', !on);
  try { on ? sessionStorage.setItem('pd_caja', '1') : sessionStorage.removeItem('pd_caja'); } catch {}   // solo mientras la pestaña siga abierta
}
$('#toro-secreto').onclick = () => {
  const estabaVisible = !$('#tab-caja').hidden;
  mostrarCaja(!estabaVisible);
  if (estabaVisible && ($('#view-caja').classList.contains('active') || $('#view-admin').classList.contains('active'))) tab('registro');
};
try { localStorage.removeItem('pd_caja'); } catch {}      // limpia el valor viejo que dejaba el torito encendido para siempre
try { mostrarCaja(sessionStorage.getItem('pd_caja') === '1'); } catch {}

/* ================= Admin / Dashboard ================= */
// Pantalla del dueño: resumen con gráficas, comparativas, ficha de cada cliente y descarga del Excel.
// Pide la CONTRASEÑA del dueño (el PIN de caja no sirve) y la guarda solo mientras la pestaña esté abierta.
const Admin = (() => {
  const TZ = 'America/Bogota';
  const FIRE = '#E62E2D', EMBER = '#F59E0B', GRIS = '#A3A3A3';
  const ESTRELLAS = ['#7F1D1D', '#E62E2D', '#F59E0B', '#FCD34D', '#FFFFFF'];     // 1★ oscuro → 5★ brillante
  const CAMPOS = [['servicio', 'Servicio', FIRE], ['comida', 'Comida', EMBER], ['lugar', 'Lugar', GRIS]];
  let pinA = sessionStorage.getItem('pd_admin') || '', modo = 'resumen', rango = '7d', atajo = 'semana';
  let tokR = 0, tokC = 0, tokB = 0, tokL = 0, comparado = false;
  let ordenL = 'nombre';                                            // orden de la lista de clientes: nombre | calif | visita
  let pagL = 1, pagB = 1, pagS = 1;                                 // página actual: clientes, búsqueda y bitácora

  /* ---------- utilidades ---------- */
  const esc = t => String(t ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = (n, d = 1) => (n == null ? '–' : Number(n).toFixed(d));
  const plural = (n, s, p) => `${n} ${n === 1 ? s : p}`;
  const hoyBogota = () => new Date().toLocaleDateString('sv-SE', { timeZone: TZ });
  const hora12 = h => `${h % 12 || 12}${h < 12 ? 'am' : 'pm'}`;
  const fFecha = iso => new Date(iso).toLocaleDateString('es-CO', { timeZone: TZ, day: 'numeric', month: 'short', year: 'numeric' });
  const fFechaHora = iso => new Date(iso).toLocaleString('es-CO', { timeZone: TZ, day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
  const ymd = (s, o) => new Date(s + 'T00:00:00Z').toLocaleDateString('es-CO', { timeZone: 'UTC', ...o });
  const corto = t => t.replace(/ de /g, ' ').replace('.', '');                      // "16 de nov" → "16 nov"
  const etqBarra = (k, bucket) => corto(bucket === 'mes' ? ymd(k + '-01', { month: 'short', year: '2-digit' }) : ymd(k, { day: 'numeric', month: 'short' }));
  const diasEnt = (ini, fin) => Math.round((new Date(fin + 'T00:00:00Z') - new Date(ini + 'T00:00:00Z')) / 86400000) + 1;
  const esFinDeMes = f => { const d = new Date(f + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + 1); return d.getUTCDate() === 1; };
  // Un rango de fechas en palabras: un día suelto, un mes completo («noviembre de 2026») o «16 nov – 22 nov 2026»
  const etqRango = (ini, fin) =>
    ini === fin ? ymd(ini, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
    : ini.endsWith('-01') && ini.slice(0, 7) === fin.slice(0, 7) && esFinDeMes(fin) ? ymd(ini, { month: 'long', year: 'numeric' })
    : corto(`${ymd(ini, { day: 'numeric', month: 'short' })} – ${ymd(fin, { day: 'numeric', month: 'short', year: 'numeric' })}`);
  // Versión corta para leyendas; lleva el año para que «1–19 nov» de dos años distintos no se confundan
  function etqCorto(ini, fin) {
    const f = (s, o) => corto(ymd(s, o)), conAnio = { day: 'numeric', month: 'short', year: '2-digit' };
    if (ini === fin) return f(ini, conAnio);
    if (ini.slice(0, 4) !== fin.slice(0, 4)) return `${f(ini, conAnio)}–${f(fin, conAnio)}`;
    return `${f(ini, ini.slice(0, 7) === fin.slice(0, 7) ? { day: 'numeric' } : { day: 'numeric', month: 'short' })}–${f(fin, conAnio)}`;
  }
  const pico = horas => { const m = Math.max(...horas); return m ? { h: horas.indexOf(m), n: m } : null; };
  // Rango de horas que vale la pena dibujar (se recortan las horas sin visitas en los extremos)
  function rangoHoras(...arrs) {
    let ini = 24, fin = -1;
    for (const a of arrs) a.forEach((v, h) => { if (v > 0) { ini = Math.min(ini, h); fin = Math.max(fin, h); } });
    if (fin < 0) return null;
    ini = Math.max(0, ini - 1); fin = Math.min(23, fin + 1);
    while (fin - ini < 5) { if (ini > 0) ini--; if (fin - ini < 5 && fin < 23) fin++; }
    return [ini, fin];
  }
  // Paginador «← Anterior · Página X de Y · Siguiente →». Se oculta si todo cabe en una página (10 por página, lo define el servidor)
  function pintarPager(el, r, ir) {
    const hay = r.paginas > 1;
    el.classList.toggle('hidden', !hay);
    el.innerHTML = hay ? `<button type="button" data-p="${r.pag - 1}"${r.pag <= 1 ? ' disabled' : ''}>← Anterior</button><span>Página ${r.pag} de ${r.paginas}</span><button type="button" data-p="${r.pag + 1}"${r.pag >= r.paginas ? ' disabled' : ''}>Siguiente →</button>` : '';
    el.onclick = e => { const b = e.target.closest('button[data-p]'); if (b && !b.disabled) ir(+b.dataset.p); };
  }
  const rangoPag = r => `${(r.pag - 1) * 10 + 1}–${Math.min(r.pag * 10, r.total)}`;
  function seg(sel, attr, fn) {                                    // grupo de botones tipo "pestañas"
    $(sel).addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      $(sel).querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
      fn(b.dataset[attr]);
    });
  }

  /* ---------- acceso y llamadas ---------- */
  const vista = abierta => { $('#a-lock').classList.toggle('hidden', abierta); $('#a-main').classList.toggle('hidden', !abierta); };
  function salir() { pinA = ''; sessionStorage.removeItem('pd_admin'); try { xlModal(false); } catch {} vista(false); }
  async function pedir(ruta) {
    const r = await api(ruta, { pin: pinA });
    if (r.status === 401) { salir(); toast('Ingresa de nuevo la contraseña del dueño'); return null; }
    if (!r.ok) { toast(r.error || 'No se pudo cargar la información'); return null; }
    return r;
  }
  $('#a-unlock').onclick = async () => {
    const p = $('#a-pin').value.trim(); if (!p) return;
    const r = await api('/api/verificar-admin', { method: 'POST', pin: p });
    if (!r.ok) return toast(r.status === 401 ? 'Contraseña del dueño incorrecta' : (r.error || 'No se pudo verificar'));
    pinA = p; sessionStorage.setItem('pd_admin', p); $('#a-pin').value = ''; entrar();
  };
  $('#a-pin').onkeydown = e => { if (e.key === 'Enter') $('#a-unlock').click(); };
  $('#a-salir').onclick = () => { salir(); tab('caja'); };


  /* ---------- Seguridad: contraseña, PIN de caja, código de recuperación y bitácora ---------- */
  const ACCIONES = {
    CAMBIO_CLAVE_ADMIN: 'Cambio de contraseña del dueño', CAMBIO_PIN_CAJA: 'Cambio del PIN de caja',
    CODIGO_RECUPERACION_NUEVO: 'Código de recuperación generado', RECUPERACION_USADA: 'Contraseña restablecida con el código',
    RECUPERACION_FALLIDA: 'Intento fallido con el código de recuperación', RESET_ADMIN_PC: 'Reinicio desde el computador (reset-admin)',
    CREDENCIALES_INICIALES: 'Claves iniciales creadas',
  };
  const msg = (sel, texto, bien = false) => { const e = $(sel); e.textContent = texto || ''; e.className = 'text-sm min-h-[1.25rem] mt-2 ' + (bien ? 'text-green-400' : 'text-fire'); };

  // Copia al portapapeles (con plan B para cuando el navegador no deja usar la API moderna)
  async function copiar(texto) {
    try { await navigator.clipboard.writeText(texto); return true; } catch {}
    try {
      const t = Object.assign(document.createElement('textarea'), { value: texto });
      t.style.cssText = 'position:fixed;opacity:0'; document.body.append(t); t.select();
      const ok = document.execCommand('copy'); t.remove(); return ok;
    } catch { return false; }
  }
  // Ventana del código: se muestra UNA vez, con botón para copiar todo de un toque; no se cierra hasta confirmar que se guardó
  function mostrarCodigo(codigo, alCerrar) {
    const m = $('#cod-modal'), btn = $('#cod-copiar');
    $('#cod-valor').textContent = codigo; $('#cod-ok').checked = false; $('#cod-listo').disabled = true; btn.textContent = 'COPIAR CÓDIGO';
    m.classList.remove('hidden'); m.classList.add('flex');
    btn.onclick = async () => { btn.textContent = (await copiar(codigo)) ? '✔ ¡COPIADO!' : 'No se pudo copiar: toca el código y cópialo a mano'; };
    $('#cod-ok').onchange = e => { $('#cod-listo').disabled = !e.target.checked; };
    $('#cod-listo').onclick = () => {
      $('#cod-valor').textContent = ''; m.classList.add('hidden'); m.classList.remove('flex'); alCerrar?.();
    };
  }

  async function cargarSeguridad(pag = pagS) {
    const r = await pedir('/api/admin/seguridad?pag=' + pag); if (!r) return;
    pagS = r.pag;
    $('#as-estado').textContent = [
      r.clave_actualizada ? 'Contraseña cambiada el ' + fFechaHora(r.clave_actualizada) : 'Contraseña sin cambios desde su creación',
      r.pin_caja_actualizado ? 'PIN de caja cambiado el ' + fFechaHora(r.pin_caja_actualizado) : null,
      r.tiene_codigo ? 'Código de recuperación creado el ' + fFechaHora(r.codigo_creado) : null,
    ].filter(Boolean).join(' · ');
    $('#as-bit').innerHTML = r.bitacora.length ? r.bitacora.map(b =>
      `<li class="bg-card border border-[#2a2a2a] rounded-xl px-3 py-2 flex flex-wrap justify-between gap-x-4"><span>${esc(ACCIONES[b.accion] || b.accion)}${b.detalle ? ` <span class="text-[#6b6b6b]">(${esc(b.detalle)})</span>` : ''}</span><span class="text-xs text-[#A3A3A3]">${esc(fFechaHora(b.fecha))} · IP ${esc(b.ip)}</span></li>`).join('')
      : '<li class="text-[#A3A3A3]">Todavía no hay eventos.</li>';
    pintarPager($('#as-pag'), r, cargarSeguridad);
    $('#as-sub').textContent = 'Cada cambio y cada uso del código, con fecha e IP' + (r.paginas > 1 ? ` · ${rangoPag(r)} de ${r.total}` : '');
  }
  function verSeguridad(on) {
    $('#a-seg').classList.toggle('hidden', !on); $('#a-home').classList.toggle('hidden', on); $('#a-cli').classList.add('hidden');
    if (on) { pagS = 1; ['#sc-actual', '#sc-nueva', '#sc-nueva2', '#sp-actual', '#sp-nuevo', '#sp-nuevo2'].forEach(i => { $(i).value = ''; }); ['#sc-msg', '#sp-msg'].forEach(i => msg(i, '')); cargarSeguridad(); }
  }
  $('#a-seg-btn').onclick = () => verSeguridad(true);
  $('#as-back').onclick = () => verSeguridad(false);

  async function enviarSeg(ruta, body, sel) {         // 401 aquí = contraseña actual mal escrita (no cierra la sesión)
    const r = await api(ruta, { method: 'POST', body });
    if (!r.ok) { msg(sel, r.error || 'No se pudo completar'); return null; }
    return r;
  }
  $('#sc-form').onsubmit = async e => {
    e.preventDefault();
    const actual = $('#sc-actual').value, nueva = $('#sc-nueva').value;
    if (!actual) return msg('#sc-msg', 'Escribe tu contraseña actual.');
    if (nueva !== $('#sc-nueva2').value) return msg('#sc-msg', 'Las dos contraseñas nuevas no coinciden.');
    if (!await enviarSeg('/api/admin/cambiar-clave', { actual, nueva }, '#sc-msg')) return;
    pinA = nueva; sessionStorage.setItem('pd_admin', nueva);        // la sesión sigue abierta con la clave nueva
    ['#sc-actual', '#sc-nueva', '#sc-nueva2'].forEach(i => { $(i).value = ''; });
    msg('#sc-msg', '✔ Contraseña cambiada.', true); cargarSeguridad();
  };
  $('#sp-form').onsubmit = async e => {
    e.preventDefault();
    const actual = $('#sp-actual').value, nuevo = $('#sp-nuevo').value.trim();
    if (!actual) return msg('#sp-msg', 'Escribe tu contraseña de dueño.');
    if (nuevo !== $('#sp-nuevo2').value.trim()) return msg('#sp-msg', 'Los dos PIN nuevos no coinciden.');
    if (!await enviarSeg('/api/admin/cambiar-pin-caja', { actual, nuevo }, '#sp-msg')) return;
    ['#sp-actual', '#sp-nuevo', '#sp-nuevo2'].forEach(i => { $(i).value = ''; });
    msg('#sp-msg', '✔ PIN de caja cambiado. Avísale al personal: el anterior ya no sirve.', true); cargarSeguridad();
  };

  /* ---------- «¿Olvidaste tu contraseña?»: restablecer con el código de recuperación ---------- */
  const verRecuperar = on => { $('#a-login').classList.toggle('hidden', on); $('#a-recup').classList.toggle('hidden', !on); $('#r-error').textContent = ''; if (on) $('#r-codigo').focus(); };
  $('#a-olvide').onclick = () => verRecuperar(true);
  $('#r-cancelar').onclick = () => verRecuperar(false);
  $('#a-ver').onchange = e => { $('#a-pin').type = e.target.checked ? 'text' : 'password'; };
  $('#a-recup').onsubmit = async e => {
    e.preventDefault();
    const codigo = $('#r-codigo').value.trim(), nueva = $('#r-nueva').value, err = t => { $('#r-error').textContent = t; };
    if (!codigo) return err('Escribe tu código de recuperación.');
    if (nueva !== $('#r-nueva2').value) return err('Las dos contraseñas nuevas no coinciden.');
    const r = await api('/api/admin/recuperar', { method: 'POST', body: { codigo, nueva } });
    if (!r.ok) return err(r.error || 'No se pudo restablecer');
    pinA = nueva; sessionStorage.setItem('pd_admin', nueva);
    ['#r-codigo', '#r-nueva', '#r-nueva2'].forEach(i => { $(i).value = ''; });
    mostrarCodigo(r.codigo, () => { verRecuperar(false); entrar(); toast('Contraseña restablecida'); });   // el código nuevo se entrega aquí, una sola vez
  };

  /* ---------- Estado de carga y botón «Actualizar» ---------- */
  // Mientras llega la respuesta, las tarjetas se atenúan (con un pequeño retraso, para que no parpadee si responde rápido).
  const marcarCarga = (sel, on) => { const e = $(sel); e.classList.toggle('cargando', on); e.setAttribute('aria-busy', String(on)); };
  const horaAct = () => new Date().toLocaleTimeString('es-CO', { timeZone: TZ, hour: 'numeric', minute: '2-digit' });
  function actualizado() { $('#a-act').textContent = 'Actualizado a las ' + horaAct(); $('#a-error').classList.add('hidden'); }
  function falloCarga() { if (pinA) $('#a-error').classList.remove('hidden'); }          // si la sesión venció, salir() ya avisó
  let refrescando = false;
  async function refrescar() {
    if (refrescando) return;
    refrescando = true;
    const b = $('#a-refrescar'); b.disabled = true; b.classList.add('girando');
    try { await (modo === 'comparar' ? cargarComparar() : Promise.all([cargarResumen(), cargarLista()])); }
    finally { refrescando = false; b.disabled = false; b.classList.remove('girando'); }
  }
  $('#a-refrescar').onclick = refrescar;
  $('#a-reintentar').onclick = refrescar;

  /* ---------- gráficas (Chart.js) ---------- */
  const charts = {};
  let listo = false;
  function preparar() {
    if (listo || !window.Chart) return;
    listo = true;
    const D = Chart.defaults;
    D.color = GRIS; D.font.family = 'Inter, sans-serif'; D.borderColor = '#262626'; D.maintainAspectRatio = false;
    D.plugins.legend.labels.boxWidth = 12; D.plugins.legend.labels.boxHeight = 12;
    Object.assign(D.plugins.tooltip, { backgroundColor: '#1A1A1A', borderColor: '#333', borderWidth: 1, padding: 10 });
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) D.animation = false;
  }
  function dibujar(id, cfg, vacio) {                               // vacio = true → muestra el aviso "sin datos"
    const cv = $('#' + id), caja = cv.parentElement, aviso = caja.querySelector('.chart-empty');
    charts[id]?.destroy(); delete charts[id];
    if (!vacio && !window.Chart) {                                   // primera vez: se descarga Chart.js y luego se dibuja
      cargarLib('vendor/chart.umd.min.js').then(() => dibujar(id, cfg, vacio)).catch(() => {
        aviso.textContent = 'No se pudieron cargar las gráficas. Revisa tu conexión.'; caja.classList.add('is-empty');
      });
      return;
    }
    preparar();
    caja.classList.toggle('is-empty', !!vacio);
    if (!vacio) charts[id] = new Chart(cv, cfg);
  }
  const ejes = (y = {}) => ({ x: { grid: { display: false }, ticks: { maxRotation: 0, autoSkip: true } }, y: { beginAtZero: true, ticks: { precision: 0 }, ...y } });
  const barras = (labels, datasets, { y, legend = true } = {}) => ({
    type: 'bar',
    data: { labels, datasets: datasets.map(d => ({ borderRadius: 4, maxBarThickness: 38, ...d })) },
    options: { scales: ejes(y), plugins: { legend: { display: legend, position: 'bottom' } } },
  });
  const torta = (labels, data, colores) => ({
    type: 'doughnut',
    data: { labels, datasets: [{ data, backgroundColor: colores, borderColor: '#121212', borderWidth: 2 }] },
    options: { cutout: '55%', plugins: { legend: { position: 'bottom' }, tooltip: { callbacks: { label: c => {
      const t = c.dataset.data.reduce((a, b) => a + b, 0); return ` ${c.label}: ${c.parsed} (${t ? Math.round(c.parsed / t * 100) : 0}%)`; } } } } },
  });
  const ETQ_ESTRELLAS = [1, 2, 3, 4, 5].map(n => n + ' ★');
  const sumaDe = a => a.reduce((x, y) => x + y, 0);
  const tortaEstrellas = id => (dist, n) => dibujar(id, torta(ETQ_ESTRELLAS, dist, ESTRELLAS), !n);

  /* ---------- Cambio frente al periodo anterior y listas de acción ---------- */
  // ▲ / ▼ junto a cada cifra. Con estrellas (promedio) se muestra la diferencia; con conteos, el porcentaje.
  function pintarCambio(sel, c, ant, extra = '', estrellas = false) {
    const e = $(sel);
    e.className = 'dl'; e.removeAttribute('title');
    if (!c) { e.textContent = ''; return; }                          // sin periodo anterior, o sin dato en alguno de los dos
    const sube = c.dif > 0, baja = c.dif < 0;
    const flecha = sube ? '▲' : baja ? '▼' : '=';
    let t;
    if (!sube && !baja) t = 'igual que el periodo anterior';
    else if (estrellas) t = `${num(Math.abs(c.dif), 1)} ★ vs. periodo anterior`;
    else if (c.pct == null) t = `${Math.abs(c.dif)} vs. periodo anterior (antes 0)`;
    else t = `${Math.round(Math.abs(c.pct) * 100)}% vs. periodo anterior`;
    e.textContent = `${flecha} ${t}${extra ? ' · ' + extra : ''}`;
    e.classList.add(sube ? 'up' : baja ? 'down' : 'eq');
    e.title = `Antes: ${estrellas ? num(c.previo, 2) : c.previo} (${fFecha(ant.ini + 'T12:00:00-05:00')} – ${fFecha(ant.fin + 'T12:00:00-05:00')})`;
  }
  const hace = d => (d == null ? 'sin visitas' : d === 0 ? 'hoy' : d === 1 ? 'ayer' : `hace ${d} días`);
  const filaAccion = (c, detalle) => `<button type="button" class="crow" data-id="${esc(c.id)}">
      <span class="nm">${esc(c.nombre)}<small>${esc(c.id)}</small></span><span class="rt">${esc(detalle)}</span></button>`;
  function pintarAccion(a) {
    const lista = (sel, g, detalle, vacio) => {
      $(sel).innerHTML = g.lista.length ? g.lista.map(c => filaAccion(c, detalle(c))).join('') : `<p class="vacio">${vacio}</p>`;
      $(sel + '-n').textContent = g.total;
    };
    $('#x-cerca-t').textContent = 'A una visita de su siguiente premio';
    $('#x-inact-t').textContent = `Sin venir hace ${a.dias_inactivo} días o más`;
    lista('#x-cerca', a.cerca, c => 'última: ' + hace(c.dias), 'Nadie está a una visita del premio ahora mismo.');
    lista('#x-inact', a.inactivos, c => hace(c.dias), 'Nadie lleva tanto tiempo sin venir. 🎉');
    const recortado = a.cerca.total > a.cerca.lista.length || a.inactivos.total > a.inactivos.lista.length;
    $('#x-sub').textContent = recortado ? 'Se ven los primeros de cada lista; el total va a la derecha' : 'Clientes a punto de ganar o que dejaron de venir';
  }
  $('#x-cerca').onclick = $('#x-inact').onclick = e => { const id = e.target.closest('.crow')?.dataset.id; if (id) abrirCliente(id); };

  /* ---------- Mapa de calor día × hora ---------- */
  const DIAS_C = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
  const DIAS_L = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];
  function pintarMapa(m, horas) {
    const caja = $('#m-mapa'), vacio = $('#m-vacio'), sub = $('#m-sub'), pie = $('#m-pie');
    const hr = m && rangoHoras(horas);                               // mismas horas recortadas que la gráfica de horas
    caja.classList.toggle('hidden', !hr); vacio.classList.toggle('hidden', !!hr);
    if (!hr) { caja.innerHTML = ''; sub.textContent = 'Cuándo se llena el local'; pie.textContent = ''; return; }
    const hs = Array.from({ length: hr[1] - hr[0] + 1 }, (_, i) => hr[0] + i);
    let max = 0, pd = 0, ph = 0;
    m.forEach((fila, d) => fila.forEach((n, h) => { if (n > max) { max = n; pd = d; ph = h; } }));
    const totD = m.map(f => f.reduce((a, b) => a + b, 0));
    const fuerte = totD.indexOf(Math.max(...totD)), calmo = totD.indexOf(Math.min(...totD));
    const celdas = m.map((fila, d) => `<span class="dn" title="${DIAS_L[d]}: ${plural(totD[d], 'visita', 'visitas')}">${DIAS_C[d]}</span>` + hs.map(h => {
      const n = fila[h];
      return `<span class="${n ? '' : 'c0'}${n === max && d === pd && h === ph ? ' pk' : ''}" style="${n ? `background:rgba(230,46,45,${(.15 + .85 * n / max).toFixed(2)})` : ''}" title="${DIAS_L[d]} ${hora12(h)}: ${plural(n, 'visita', 'visitas')}">${n || 0}</span>`;
    }).join('')).join('');
    caja.innerHTML = `<div class="hm" role="img" aria-label="Mapa de calor de visitas por día de la semana y hora. Más lleno: ${DIAS_L[pd]} ${hora12(ph)}, ${plural(max, 'visita', 'visitas')}."
      style="grid-template-columns:38px repeat(${hs.length},minmax(30px,1fr))"><span class="hd"></span>${hs.map(h => `<span class="hd">${hora12(h)}</span>`).join('')}${celdas}</div>`;
    sub.textContent = `Más lleno: ${DIAS_L[pd]} ${hora12(ph)} (${plural(max, 'visita', 'visitas')})`;
    pie.innerHTML = `<span>Día más fuerte: ${DIAS_L[fuerte]} (${plural(totD[fuerte], 'visita', 'visitas')}) · Más tranquilo: ${DIAS_L[calmo]} (${totD[calmo]})</span>`;
  }

  /* ---------- Resumen ---------- */
  async function cargarResumen() {
    const t = ++tokR;
    $('#a-error').classList.add('hidden'); marcarCarga('#a-resumen', true);
    const r = await pedir('/api/admin/dashboard?rango=' + rango);
    if (t !== tokR) return;                                         // llegó una petición más nueva: ella se encarga
    marcarCarga('#a-resumen', false);
    if (!r) return falloCarga();
    const { periodo: p, hoy: h, calif: c } = r;
    $('#k-total').textContent = r.total_clientes;
    $('#k-total-s').textContent = p.registros ? `+${p.registros} en el periodo` : 'ninguno nuevo en el periodo';
    const cb = r.cambio, ant = r.anterior;                         // cb es null en «Todo»: no hay un periodo anterior con el cual comparar
    pintarCambio('#k-total-d', cb?.registros, ant, 'nuevos');
    pintarCambio('#k-vis-d', cb?.visitas, ant);
    pintarCambio('#k-canj-d', cb?.canjes, ant);
    pintarCambio('#k-cal-d', cb?.general, ant, '', true);
    $('#k-hoy').textContent = h.visitas;
    $('#k-hoy-s').textContent = plural(h.unicos, 'cliente distinto', 'clientes distintos');
    $('#k-vis').textContent = p.visitas;
    $('#k-vis-s').textContent = plural(p.unicos, 'cliente distinto', 'clientes distintos');
    $('#k-canj').textContent = p.canjes;
    $('#k-cal').innerHTML = c.general == null ? '–' : `${num(c.general)}<em>★</em>`;
    $('#k-cal-s').textContent = c.n ? plural(c.n, 'calificación', 'calificaciones') : 'sin calificaciones';
    $('#c-resp').textContent = c.tasa_respuesta == null ? 'De 1 a 5 estrellas' : `De 1 a 5 · ${Math.round(c.tasa_respuesta * 100)}% de las visitas fue calificada`;

    // Clientes nuevos y clientes que vinieron, por día (o por mes en periodos largos)
    const s = r.serie;
    dibujar('ch-serie', barras(s.map(x => etqBarra(x.k, r.rango.bucket)), [
      { label: 'Clientes nuevos', data: s.map(x => x.registros), backgroundColor: EMBER },
      { label: 'Clientes que vinieron', data: s.map(x => x.unicos), backgroundColor: FIRE },
    ]), !s.some(x => x.registros || x.unicos));

    pintarAccion(r.accion);

    // Horas pico
    const hr = rangoHoras(r.horas), pk = pico(r.horas);
    $('#h-pico').textContent = pk ? `Hora más llena: ${hora12(pk.h)} (${plural(pk.n, 'visita', 'visitas')})` : 'Visitas por hora del día';
    if (hr) {
      const hs = Array.from({ length: hr[1] - hr[0] + 1 }, (_, i) => hr[0] + i);
      dibujar('ch-horas', barras(hs.map(hora12), [{ label: 'Visitas', data: hs.map(x => r.horas[x]), backgroundColor: hs.map(x => (x === pk.h ? FIRE : 'rgba(230,46,45,.35)')) }], { legend: false }));
    } else dibujar('ch-horas', {}, true);
    pintarMapa(r.mapa, r.horas);

    // Calificaciones: general (torta) y por aspecto (barras + promedios)
    tortaEstrellas('ch-cal-pie')(c.dist.general, c.n);
    $('#c-medias').innerHTML = CAMPOS.map(([k, nombre, col]) =>
      `<div class="avg" style="--w:${(c[k] || 0) / 5 * 100}%;--c:${col}"><span>${nombre}</span><b>${num(c[k])}</b><i></i></div>`).join('');
    const totP = PLATOS.reduce((t, [k]) => t + (c.platos?.[k] || 0), 0), maxP = Math.max(1, ...PLATOS.map(([k]) => c.platos?.[k] || 0));
    $('#c-platos').innerHTML = totP ? PLATOS.map(([k, n]) => `<div class="plato-fila"><span>${n}</span><i style="--w:${(c.platos?.[k] || 0) / maxP * 100}%"></i><b>${c.platos?.[k] || 0}</b></div>`).join('')
      : '<p class="text-[#6b6b6b] text-sm">Aún nadie ha dicho qué comió en este periodo.</p>';
    dibujar('ch-cal-bar', barras(ETQ_ESTRELLAS, CAMPOS.map(([k, nombre, col]) => ({ label: nombre, data: c.dist[k], backgroundColor: col }))), !c.n);
    actualizado();
  }

  /* ---------- Lista de clientes y lupa ---------- */
  const filaHtml = (c, der) => `<button type="button" class="crow" data-id="${esc(c.id)}">
      <span class="nm">${esc(c.nombre)}<small>${esc(c.id)}</small></span>${der}</button>`;
  const derCalif = c => `<span class="rt${c.general == null ? ' none' : ''}">${c.general == null ? 'Sin calificar' : num(c.general) + ' ★'}${c.n ? `<small>(${c.n})</small>` : ''}</span>`;
  // Ordenada por última visita: lo importante es cuánto lleva sin venir (la calificación queda como dato pequeño)
  const derVisita = c => `<span class="rt${c.dias == null ? ' none' : ''}">${c.dias == null ? 'Nunca ha venido' : hace(c.dias)}${c.general == null ? '' : `<small>${num(c.general)} ★</small>`}</span>`;
  const filaCliente = c => filaHtml(c, derCalif(c));                // lupa: siempre con calificación
  async function cargarLista(pag = pagL) {
    const t = ++tokL;
    const r = await pedir(`/api/admin/clientes?pag=${pag}&orden=${ordenL}`);
    if (!r || t !== tokL) return;
    pagL = r.pag;                                                   // el servidor ajusta la página si ya no existe
    $('#l-total').textContent = plural(r.total, 'cliente', 'clientes') + (r.paginas > 1 ? ` · página ${r.pag} de ${r.paginas}` : '');
    $('#l-lista').innerHTML = r.clientes.length ? r.clientes.map(c => filaHtml(c, ordenL === 'visita' ? derVisita(c) : derCalif(c))).join('') : '<p class="vacio">Aún no hay clientes registrados.</p>';
    pintarPager($('#l-pag'), r, cargarLista);
    const nota = $('#l-nota');
    nota.classList.toggle('hidden', r.total <= r.clientes.length);
    nota.textContent = `Mostrando ${rangoPag(r)} de ${r.total}. Usa la lupa para buscar a alguien en particular.`;
  }
  $('#l-orden').onchange = e => { ordenL = e.target.value; pagL = 1; cargarLista(1); };      // cambiar el orden vuelve a la página 1
  $('#l-lista').onclick = e => { const id = e.target.closest('.crow')?.dataset.id; if (id) abrirCliente(id); };

  const q = $('#a-q'), sug = $('#a-sug'), sugL = $('#a-sug-l'), sugP = $('#a-sug-p');
  function lupa(abrir) {
    const caja = $('#a-searchbox');
    abrir = abrir ?? !caja.classList.contains('open');
    caja.classList.toggle('open', abrir); q.tabIndex = abrir ? 0 : -1;
    $('#a-lupa').setAttribute('aria-expanded', String(abrir));
    if (abrir) setTimeout(() => q.focus(), 60); else { q.value = ''; sug.classList.add('hidden'); sugL.innerHTML = ''; sugP.innerHTML = ''; }
  }
  $('#a-lupa').onclick = () => lupa();
  q.onkeydown = e => {
    if (e.key === 'Escape') { lupa(false); $('#a-lupa').focus(); }
    if (e.key === 'Enter') sug.querySelector('.crow')?.click();
  };
  q.oninput = () => {
    clearTimeout(q.t);
    const v = q.value.trim();
    if (v.length < 2) { sug.classList.add('hidden'); return; }
    q.t = setTimeout(() => buscar(v, 1), 250);
  };
  async function buscar(v, pag) {                                   // resultados de la lupa: también de 10 en 10
    const t = ++tokB;
    const r = await pedir(`/api/admin/clientes?q=${encodeURIComponent(v)}&pag=${pag}`);
    if (!r || t !== tokB || q.value.trim() !== v) return;
    sugL.innerHTML = r.clientes.length ? r.clientes.map(filaCliente).join('') : '<p class="vacio">No se encontró a nadie con ese dato.</p>';
    pintarPager(sugP, r, p => buscar(v, p));
    sug.classList.remove('hidden');
  }
  sug.onclick = e => { const id = e.target.closest('.crow')?.dataset.id; if (id) abrirCliente(id); };

  /* ---------- Ficha de un cliente ---------- */
  const cap = t => t[0].toUpperCase() + t.slice(1);
  // Mensaje sugerido para escribirle al cliente, según lo más importante que le pasa ahora (el dueño puede editarlo antes de enviarlo)
  const MARCA = 'Puta Delicia BBQ House';
  function mensajeSugerido(c, hb, tj, cumple) {
    const nom = c.nombre.trim().split(/\s+/)[0];
    if (cumple && cumple.dias === 0) return `¡Feliz cumpleaños, ${nom}! 🎉 En ${MARCA} queremos celebrarlo contigo. ¡Te esperamos!`;
    if (cumple && cumple.dias <= 7) return `¡Hola ${nom}! Se acerca tu cumpleaños 🎂 y en ${MARCA} queremos celebrarlo contigo. ¡Te esperamos!`;
    if (c.vip) return `¡Hola ${nom}! Gracias por ser VIP Gold en ${MARCA} 🐂 Recuerda tu ${c.vip.descuento}% de descuento en cada visita. ¡Te esperamos!`;
    if (c.premio_listo || tj.listo) return `¡Hola ${nom}! Tienes un premio listo para canjear en ${MARCA} 🎉${c.premio ? ` (${c.premio.nombre})` : ''} ¡Te esperamos!`;
    const sig = (c.premios || []).find(p => p.visita > c.puntos);
    if (sig && sig.visita - c.puntos === 1) return `¡Hola ${nom}! Te falta solo 1 visita para tu ${sig.corto.toLowerCase()} en ${MARCA} 🍖 ¿Cuándo te esperamos?`;
    if (hb.estado === 'enfriando' || hb.estado === 'inactivo') return `¡Hola ${nom}! Te extrañamos en ${MARCA} 🍖 Te esperamos pronto.`;
    return `¡Hola ${nom}! Gracias por visitarnos en ${MARCA} 🍖`;
  }
  const desdeDias = d => (d === 0 ? 'desde hoy' : d === 1 ? 'desde ayer' : `desde hace ${d} días`);
  const fCorta = iso => corto(new Date(iso).toLocaleDateString('es-CO', { timeZone: TZ, day: 'numeric', month: 'short' }));
  const haceDias = d => (d === 0 ? 'hoy' : d === 1 ? 'ayer' : `hace ${d} días`);
  const cadaDias = r => (r === 1 ? 'a diario' : `cada ${r} días`);
  // Título y detalle de la franja de estado de la ficha del cliente
  const ESTADOS_CLIENTE = {
    sin_visitas: ['Aún no ha venido', () => 'Se registró, pero todavía no tiene visitas.'],
    nuevo: ['Cliente nuevo', h => `${plural(h.visitas, 'visita', 'visitas')} · la última fue ${haceDias(h.dias_sin_venir)}. Con 3 visitas calculamos cada cuánto suele venir.`],
    activo: ['Al día', h => `Suele venir ${cadaDias(h.ritmo)} · la última visita fue ${haceDias(h.dias_sin_venir)}.`],
    enfriando: ['Se está enfriando', h => `Suele venir ${cadaDias(h.ritmo)} y lleva ${plural(h.dias_sin_venir, 'día', 'días')} sin venir.`],
    inactivo: ['Inactivo', h => (h.ritmo ? `Suele venir ${cadaDias(h.ritmo)} y lleva ${plural(h.dias_sin_venir, 'día', 'días')} sin venir.` : `Lleva ${plural(h.dias_sin_venir, 'día', 'días')} sin venir.`)],
  };
  async function abrirCliente(id) {
    const r = await pedir('/api/admin/cliente/' + encodeURIComponent(id));
    if (!r) return;
    const c = r.cliente, k = r.calif;
    lupa(false);
    $('#a-home').classList.add('hidden'); $('#a-seg').classList.add('hidden'); $('#a-cli').classList.remove('hidden');
    $('#ac-name').textContent = c.nombre;
    $('#ac-meta').textContent = `${c.id} · ${c.whatsapp} · ${c.correo} · miembro desde ${fFecha(c.fecha_registro)}`;
    $('#ac-vis').textContent = c.visitas_totales;
    $('#ac-vis-s').textContent = c.visitas_totales ? `Primera: ${fFecha(c.primera_visita)}${c.ultima_visita ? ' · Última: ' + fFecha(c.ultima_visita) : ''}` : 'Aún no ha venido';
    const canjes = Math.max(c.canjes || 0, r.canjes.length);
    $('#ac-can').textContent = canjes;
    $('#ac-can-s').textContent = r.canjes.length ? `Último: ${fFecha(r.canjes[0])}` : 'Aún no ha canjeado';
    $('#ac-tar').innerHTML = c.vip ? 'VIP<em>Gold</em>' : `${c.puntos}<em>/ ${GOAL}</em>`;
    $('#ac-cal').innerHTML = k.general == null ? '–' : `${num(k.general)}<em>★</em>`;
    $('#ac-cal-s').textContent = (k.n ? plural(k.n, 'calificación', 'calificaciones') : 'sin calificaciones') + (k.sin_calificar ? ` · ${k.sin_calificar} sin calificar` : '');
    // De 10 en 10, igual que el historial
    const pintarCanjes = pag => {
      const paginas = Math.max(1, Math.ceil(r.canjes.length / 10));
      pag = Math.min(Math.max(pag, 1), paginas);
      $('#ac-canjes').innerHTML = r.canjes.slice((pag - 1) * 10, pag * 10).map(f => `<li class="flex items-baseline justify-between gap-3"><span>Premio canjeado</span><span class="text-[#A3A3A3] text-right">${fFechaHora(f)}</span></li>`).join('')
        || '<li class="text-[#6b6b6b]">Aún no ha canjeado ningún premio.</li>';
      pintarPager($('#ac-canjes-p'), { pag, paginas }, pintarCanjes);
    };
    pintarCanjes(1);

    // Estado frente a su propio ritmo, visitas por mes y hábitos (todo calculado en el servidor a partir de sus fechas)
    const hb = r.habitos;
    const [tit, det] = ESTADOS_CLIENTE[hb.estado];
    $('#ac-estado').className = 'estado e-' + hb.estado;
    $('#ac-estado-t').textContent = tit; $('#ac-estado-s').textContent = det(hb);
    const pm = hb.por_mes;
    dibujar('ac-mes', barras(pm.map(x => etqBarra(x.k, 'mes')), [
      { label: 'Visitas', data: pm.map(x => x.visitas), backgroundColor: FIRE },
      { label: 'Premios canjeados', data: pm.map(x => x.canjes), backgroundColor: EMBER },
    ], { y: { ticks: { stepSize: 1, precision: 0 } } }), !hb.visitas);
    const fila = (nombre, valor, nota) => `<div><dt>${nombre}</dt><dd>${valor}${nota ? `<small>${nota}</small>` : ''}</dd></div>`;
    const sinDato = hb.visitas < 3 ? 'Se calcula desde la 3.ª visita' : 'Sin un patrón fijo';
    $('#ac-hab').innerHTML =
      fila('Suele venir', hb.ritmo ? cadaDias(hb.ritmo) : '–', hb.ritmo ? '' : sinDato) +
      fila('Día favorito', hb.dia_favorito ? cap(DIAS_LARGO[hb.dia_favorito.d]) : '–', hb.dia_favorito ? `${hb.dia_favorito.n} de ${hb.visitas} visitas` : sinDato) +
      fila('Hora favorita', hb.hora_favorita ? hora12(hb.hora_favorita.h) : '–', hb.hora_favorita ? `${hb.hora_favorita.n} de ${hb.visitas} visitas` : sinDato);
    // Su tarjeta de fidelidad: progreso, si ya tiene un premio listo (y desde cuándo) y cuánto tarda en llenar una
    const tj = r.tarjeta, meta = c.meta || GOAL, pts = Math.min(c.puntos, meta), listo = !c.vip && (c.premio_listo || c.puntos >= meta), faltan = Math.max(0, meta - c.puntos);
    $('#ac-prog-b').style.width = `${c.vip ? 100 : pts / meta * 100}%`;
    $('#ac-prog').classList.toggle('listo', listo); $('#ac-prog').setAttribute('aria-valuemax', meta); $('#ac-prog').setAttribute('aria-valuenow', pts);
    $('#ac-prog-t').textContent = c.vip
      ? `VIP Gold: ${c.vip.descuento}% de descuento de por vida · ${plural(c.vip.visitas, 'visita VIP', 'visitas VIP')} (${c.vip.etapa})`
      : listo
      ? `¡Premio listo para canjear${c.premio ? ': ' + c.premio.nombre : ''}!${tj.listo_dias != null ? ' ' + cap(desdeDias(tj.listo_dias)) + '.' : ''}`
      : `${pts} de ${meta} visitas · ${faltan === 1 ? 'le falta' : 'le faltan'} ${faltan}`;
    $('#ac-prog-s').textContent = c.vip ? 'Ya completó la tarjeta de sellos: no tiene más canjes.' : (tj.tarjetas_completas
      ? `${plural(tj.tarjetas_completas, 'tarjeta completada', 'tarjetas completadas')} · tarda unos ${plural(tj.promedio_dias, 'día', 'días')} en llenar una.`
      : 'Aún no ha completado ninguna tarjeta.')
      + (!c.vip && !listo && hb.ritmo ? ` A su ritmo, completa la tarjeta en unos ${plural(faltan * hb.ritmo, 'día', 'días')}.` : '');

    // Escribirle: enlace de WhatsApp (abre tu WhatsApp con el mensaje escrito; no hace falta WhatsApp Business) y aviso de si aceptó promociones
    const tel = String(c.whatsapp || '').replace(/\D/g, ''), telOk = tel.length >= 10 && tel.length <= 15;
    const cumple = r.cumple;
    $('#ac-cont-i').textContent = [
      cumple ? (cumple.dias === 0 ? 'Cumple años hoy.' : `Cumple el ${ymd('2000-' + cumple.md, { day: 'numeric', month: 'long' })} (${cumple.dias === 1 ? 'mañana' : 'en ' + plural(cumple.dias, 'día', 'días')}).`) : '',
      c.acepta_notificaciones ? 'Aceptó recibir promociones.' : 'No aceptó recibir promociones: escríbele solo por algo puntual, como avisarle de su premio.',
    ].filter(Boolean).join(' ');
    const msg = $('#ac-msg'), wa = $('#ac-wa');
    msg.value = mensajeSugerido(c, hb, tj, cumple);
    const enlace = () => { if (telOk) wa.href = `https://wa.me/${tel}?text=${encodeURIComponent(msg.value.trim())}`; else wa.removeAttribute('href'); };
    msg.oninput = enlace; enlace();
    wa.classList.toggle('off', !telOk);
    $('#ac-wa-n').textContent = telOk ? 'Se abre tu WhatsApp con este mensaje; tú decides si enviarlo.' : 'Este cliente no tiene un número válido para WhatsApp.';

    // Alerta: su última calificación fue baja y reciente
    const ult = k.serie.at(-1), hace = ult ? Math.floor((Date.now() - new Date(ult.fecha)) / 86400000) : null;
    const alerta = ult && ult.general <= 2 && hace <= 60;
    $('#ac-alerta').classList.toggle('hidden', !alerta);
    if (alerta) {
      const coment = k.comentarios.find(m => m.fecha === ult.fecha)?.comentario;
      $('#ac-alerta-t').textContent = `Requiere atención: su última calificación fue de ${num(ult.general)} ★`;
      $('#ac-alerta-s').textContent = `${cap(haceDias(hace))}${coment ? ` · «${coment}»` : ''}`;
    }

    // Sus calificaciones en el tiempo (línea), con el promedio de todos como referencia
    const g = r.global, sr = k.serie;
    $('#ac-tiempo').classList.toggle('hidden', sr.length < 2);
    dibujar('ac-hist', { type: 'line', data: { labels: sr.map(x => fCorta(x.fecha)), datasets: [
      { label: 'Su calificación', data: sr.map(x => x.general), borderColor: FIRE, backgroundColor: FIRE, borderWidth: 2.5, tension: .25, pointRadius: 4, fill: false },
      ...(g.general != null ? [{ label: 'Promedio de todos', data: sr.map(() => g.general), borderColor: GRIS, borderDash: [6, 4], borderWidth: 1.5, pointRadius: 0, fill: false }] : []),
    ] }, options: { scales: ejes({ min: 1, max: 5, beginAtZero: false, ticks: { stepSize: 1, precision: 0 } }), plugins: { legend: { display: true, position: 'bottom' } } } }, sr.length < 2);

    // Historial de visitas y canjes
    $('#ac-historial-t').textContent = `Historial · ${plural(c.visitas_totales, 'visita', 'visitas')}`;
    // De 10 en 10, con el mismo paginador de las otras listas (el servidor manda los últimos 200 movimientos)
    const filaHist = x => (x.tipo === 'CANJE'
      ? `<li class="flex items-baseline justify-between gap-3"><b>Premio canjeado</b><span class="text-[#A3A3A3] text-right">${fFechaHora(x.fecha)}</span></li>`
      : `<li class="flex items-baseline justify-between gap-3"><span>Visita</span><span class="text-[#A3A3A3] text-right">${fFechaHora(x.fecha)}</span></li>`);
    const pintarHistorial = pag => {
      const paginas = Math.max(1, Math.ceil(r.historial.length / 10));
      pag = Math.min(Math.max(pag, 1), paginas);
      $('#ac-historial-l').innerHTML = r.historial.slice((pag - 1) * 10, pag * 10).map(filaHist).join('')
        || '<li class="text-[#6b6b6b]">Aún no hay movimientos.</li>';
      pintarPager($('#ac-historial-p'), { pag, paginas }, pintarHistorial);
    };
    pintarHistorial(1);
    const mas = r.historial_total - r.historial.length;
    $('#ac-historial-n').textContent = mas > 0 ? `Se muestran los últimos ${r.historial.length}; hay ${plural(mas, 'movimiento anterior', 'movimientos anteriores')}.` : '';
    $('#ac-historial-n').classList.toggle('hidden', mas <= 0);

    // Sin calificaciones: un solo aviso, no un panel vacío
    $('#ac-aspecto').classList.toggle('hidden', !k.n); $('#ac-sincal').classList.toggle('hidden', !!k.n);
    dibujar('ac-bar', barras(CAMPOS.map(([key, nombre]) => `${nombre} · ${num(k[key])}`), [
      { label: 'Este cliente', data: CAMPOS.map(([key]) => k[key] ?? 0), backgroundColor: FIRE },
      ...(g.n ? [{ label: 'Todos los clientes', data: CAMPOS.map(([key]) => g[key] ?? 0), backgroundColor: '#525252' }] : []),
    ], { y: { max: 5, ticks: { stepSize: 1, precision: 0 } } }), !k.n);

    // Referidos: quién lo refirió, a quiénes refirió y cuántas veces compartió
    const rf = r.referidos || {}, lista = rf.lista || [], via = v => (v === 'link' ? 'por enlace' : v === 'codigo' ? 'por código' : '');
    $('#ac-ref-por').textContent = rf.por ? `Lo refirió ${rf.por.nombre} (${rf.por.id})${via(rf.por.via) ? ' ' + via(rf.por.via) : ''}` : 'No llegó referido por nadie.';
    $('#ac-ref-s').textContent = `Código ${rf.codigo || '–'} · ha compartido ${plural(rf.compartidos || 0, 'vez', 'veces')} · ha referido a ${plural(lista.length, 'persona', 'personas')}.`;
    $('#ac-ref-l').innerHTML = lista.map(m => `<li class="flex items-baseline justify-between gap-3"><span>${esc(m.nombre)} <small class="text-[#A3A3A3]">${esc(m.id)}</small></span><span class="text-[#A3A3A3] text-right">${m.fecha ? fFechaHora(m.fecha) : ''}</span></li>`).join('');

    // Lo que ha comido: cuántas veces cada plato, el favorito y lo de cada visita (solo si marcó alguno)
    const comidas = r.comidas || [], cuenta = k.platos || {}, tot = PLATOS.reduce((t, [p]) => t + (cuenta[p] || 0), 0), mx = Math.max(1, ...PLATOS.map(([p]) => cuenta[p] || 0));
    const nomPlato = x => (PLATOS.find(p => p[0] === x) || [0, x])[1];
    $('#ac-platos').classList.toggle('hidden', !tot);
    $('#ac-platos-b').innerHTML = PLATOS.map(([p, n]) => `<div class="plato-fila"><span>${n}</span><i style="--w:${(cuenta[p] || 0) / mx * 100}%"></i><b>${cuenta[p] || 0}</b></div>`).join('');
    const fav = PLATOS.map(([p, n]) => [n, cuenta[p] || 0]).sort((x, y) => y[1] - x[1])[0];
    $('#ac-platos-s').textContent = tot ? `Su favorito: ${fav[0]} (${plural(fav[1], 'vez', 'veces')}). Marcó lo que comió en ${plural(comidas.length, 'visita', 'visitas')}.` : '';
    $('#ac-platos-l').innerHTML = comidas.slice(0, 10).map(m => `<li class="flex items-baseline justify-between gap-3"><span>${m.comio.map(nomPlato).join(', ')}</span><span class="text-[#A3A3A3] text-right">${fFechaHora(m.fecha)}</span></li>`).join('');

    // Comentarios: la sección arranca cerrada y solo se muestran si el dueño la abre
    $('#ac-com').open = false;
    const n = k.comentarios.length;
    $('#ac-com-t').textContent = n ? `Comentarios (${n})` : 'Sin comentarios';
    $('#ac-com-l').innerHTML = k.comentarios.map(m => `<li><small>${fFechaHora(m.fecha)} · ${num(m.general)} ★ (servicio ${m.servicio} · comida ${m.comida} · lugar ${m.lugar})${(m.comio || []).length ? ' · Comió: ' + m.comio.map(x => (PLATOS.find(p => p[0] === x) || [0, x])[1]).join(', ') : ''}</small><p>${esc(m.comentario)}</p></li>`).join('');
    window.scrollTo({ top: 0 });
  }
  $('#ac-back').onclick = () => {
    $('#a-cli').classList.add('hidden'); $('#a-home').classList.remove('hidden');
    Object.values(charts).forEach(c => c.resize());
  };

  /* ---------- Comparar ---------- */
  const DIAS_LARGO = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];
  const DIAS_CORTO = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
  const dec = (n, d = 1) => (n == null ? '–' : Number(n).toFixed(d).replace('.', ','));      // 0,3 (coma decimal, como se escribe en Colombia)
  const flecha = d => (d > 0 ? '▲' : '▼');
  const mas = d => (d > 0 ? '+' : '−');
  let ultimo = null;                                               // última respuesta: sirve para precargar las fechas del modo «Personalizado»

  /* Cambio de A frente a B → [texto, clase].
     'n' conteos: porcentaje y cantidad a la vez («▲ +100 % (+2)»); si B era 0 no hay porcentaje: «▲ +4 (antes 0)».
     'r' estrellas: diferencia en ★. 'p' proporción (tasa de respuesta): diferencia en puntos porcentuales. 'h': sin cambio que mostrar. */
  function cambio(a, b, tipo) {
    if (tipo === 'h' || a == null || b == null) return ['', 'eq'];
    const cls = d => (d > 0 ? 'up' : 'down');
    if (tipo === 'r') { const d = Math.round((a - b) * 10) / 10; return d === 0 ? ['=', 'eq'] : [`${flecha(d)} ${mas(d)}${dec(Math.abs(d))} ★`, cls(d)]; }
    if (tipo === 'p') { const d = Math.round((a - b) * 100); return d === 0 ? ['=', 'eq'] : [`${flecha(d)} ${mas(d)}${Math.abs(d)} pts`, cls(d)]; }
    const d = a - b;
    if (d === 0) return ['=', 'eq'];
    if (b === 0) return [`${flecha(d)} ${mas(d)}${Math.abs(d)} (antes 0)`, cls(d)];
    return [`${flecha(d)} ${mas(d)}${Math.abs(Math.round(d / b * 100))} % (${mas(d)}${Math.abs(d)})`, cls(d)];
  }

  /* La conclusión en una línea, visible sin abrir nada: «Visitas ▲ 18 % (+12), pero calificación ▼ 0,3 ★». */
  function conclusion(r) {
    const A = r.a, B = r.b, cl = d => (d > 0 ? 'up' : d < 0 ? 'down' : '');
    const span = (txt, d) => `<span class="${cl(d)}">${txt}</span>`;
    const dv = A.visitas - B.visitas;
    let vis;
    if (!A.visitas && !B.visitas) vis = 'Sin visitas en estos periodos';
    else if (dv === 0) vis = 'Visitas iguales';
    else if (B.visitas === 0) vis = `Visitas ${span(`${flecha(dv)} ${mas(dv)}${dv > 0 ? dv : -dv} (antes 0)`, dv)}`;
    else vis = `Visitas ${span(`${flecha(dv)} ${Math.abs(Math.round(dv / B.visitas * 100))} % (${mas(dv)}${Math.abs(dv)})`, dv)}`;
    let txt = vis;
    const ga = A.calif.general, gb = B.calif.general;
    if (ga != null && gb != null) {
      const dc = Math.round((ga - gb) * 10) / 10;
      const union = (dv !== 0 && dc !== 0 && Math.sign(dv) !== Math.sign(dc)) ? ', pero ' : ' y ';
      txt += union + (dc === 0 ? 'calificación igual' : `calificación ${span(`${flecha(dc)} ${dec(Math.abs(dc))} ★`, dc)}`);
    }
    $('#a-concl-t').innerHTML = txt;
    // Segunda línea: qué se está comparando exactamente, o el aviso si la comparación no es pareja
    let nota = '';
    if (r.recortado) nota = `Comparación pareja: los primeros ${plural(r.dias, 'día', 'días')} de cada periodo.`;
    else if (!r.igualar && (A.en_curso || B.en_curso) && A.dias !== B.dias)
      nota = `Ojo: A tiene ${plural(A.dias, 'día', 'días')} y B ${plural(B.dias, 'día', 'días')}, así que las diferencias pueden engañar. Enciende «Igualar días transcurridos».`;
    $('#a-concl-s').textContent = nota; $('#a-concl-s').classList.toggle('hidden', !nota);
    $('#a-concl').classList.remove('hidden');
  }

  // «16 nov – 22 nov 2026 · 2 de 7 días (en curso)»: el rango pedido y cuánto de él se está comparando
  function rotulo(P) {
    const total = diasEnt(P.ini, P.fin_pedido);
    return etqRango(P.ini, P.fin_pedido) + (P.dias < total ? ` · ${P.dias} de ${total} días${P.en_curso ? ' (en curso)' : ' (recortado)'}` : P.en_curso ? ' (en curso)' : '');
  }

  // Línea por día con A y B superpuestos: lunes contra lunes, martes contra martes
  function lineaDias(r) {
    const A = r.a, B = r.b, n = Math.max(A.serie.length, B.serie.length);
    const labels = Array.from({ length: n }, (_, i) =>
      r.bucket === 'mes' ? `Mes ${i + 1}` : atajo === 'semana' ? DIAS_CORTO[i] ?? `Día ${i + 1}` : atajo === 'custom' ? `Día ${i + 1}` : String(i + 1));
    const nA = 'A · ' + etqCorto(A.ini, A.fin), nB = 'B · ' + etqCorto(B.ini, B.fin);
    const fecha = s => (s ? (r.bucket === 'mes' ? etqBarra(s.k, 'mes') : corto(ymd(s.k, { weekday: 'short', day: 'numeric', month: 'short' }))) : null);
    const serie = (P, col, nombre) => ({
      label: nombre, data: P.serie.map(x => x.visitas), borderColor: col, backgroundColor: col,
      borderWidth: 2.5, tension: .25, pointRadius: n > 31 ? 0 : 3, pointHoverRadius: 5, fill: false,
    });
    $('#a-dia-sub').textContent = r.bucket === 'mes' ? 'Visitas de A y B, mes contra mes'
      : atajo === 'semana' ? 'Visitas de A y B: lunes contra lunes, martes contra martes' : 'Visitas de A y B, día contra día';
    const cfg = {
      type: 'line',
      data: { labels, datasets: [serie(A, FIRE, nA), serie(B, EMBER, nB)] },
      options: {
        interaction: { mode: 'index', intersect: false }, scales: ejes(),
        plugins: {
          legend: { display: true, position: 'bottom' },
          tooltip: { callbacks: {
            title: items => { const i = items[0].dataIndex; return [fecha(A.serie[i]) && 'A: ' + fecha(A.serie[i]), fecha(B.serie[i]) && 'B: ' + fecha(B.serie[i])].filter(Boolean); },
            label: c => ` ${c.dataset.label.split(' · ')[0]}: ${plural(c.parsed.y, 'visita', 'visitas')}`,
          } },
        },
      },
    };
    dibujar('ch-cmp-dia', cfg, !sumaDe(A.serie.map(x => x.visitas)) && !sumaDe(B.serie.map(x => x.visitas)));
  }

  // Lee la selección y arma la consulta; null si faltan fechas o están al revés (el motivo se muestra bajo las fechas)
  function consulta() {
    const ig = `&igualar=${$('#a-igualar').checked ? 1 : 0}`;
    $('#a-cerr').textContent = '';
    if (atajo !== 'custom') return `atajo=${atajo}${ig}`;
    const v = ['#a-ai', '#a-af', '#a-bi', '#a-bf'].map(x => $(x).value);
    if (v.some(x => !x)) return null;
    if (v[0] > v[1] || v[2] > v[3]) { $('#a-cerr').textContent = 'En cada periodo, «Desde» no puede ser posterior a «Hasta».'; return null; }
    return `a_ini=${v[0]}&a_fin=${v[1]}&b_ini=${v[2]}&b_fin=${v[3]}${ig}`;
  }

  async function cargarComparar() {
    const q = consulta();
    if (!q) return;
    const t = ++tokC;
    $('#a-error').classList.add('hidden'); marcarCarga('#a-comparar', true);
    const r = await pedir('/api/admin/comparar?' + q);
    if (t !== tokC) return;
    marcarCarga('#a-comparar', false);
    if (!r) return falloCarga();
    ultimo = r;
    const A = r.a, B = r.b;
    $('#a-ta').textContent = rotulo(A);
    $('#a-tb').textContent = rotulo(B);
    conclusion(r);

    const horaTxt = e => { const p = pico(e.horas); return p ? `${hora12(p.h)} (${p.n})` : '–'; };
    const diaTxt = e => (e.dia_fuerte ? `${DIAS_LARGO[e.dia_fuerte.d][0].toUpperCase() + DIAS_LARGO[e.dia_fuerte.d].slice(1)} (${e.dia_fuerte.n})` : '–');
    const filas = [
      ['Clientes nuevos', e => e.registros, 'n'], ['Visitas', e => e.visitas, 'n'], ['Clientes distintos', e => e.unicos, 'n'],
      ['Premios canjeados', e => e.canjes, 'n'], ['Calificación general', e => e.calif.general, 'r'],
      ['Servicio', e => e.calif.servicio, 'r'], ['Comida', e => e.calif.comida, 'r'], ['Lugar', e => e.calif.lugar, 'r'],
      ['Tasa de respuesta', e => e.calif.tasa_respuesta, 'p'],
      ['Hora más llena', horaTxt, 'h'], ['Día más fuerte', diaTxt, 'h'],
    ];
    const ver = (v, tipo) => (tipo === 'r' ? (v == null ? '–' : dec(v) + ' ★') : tipo === 'p' ? (v == null ? '–' : Math.round(v * 100) + ' %') : v);
    $('#a-tabla').innerHTML = filas.map(([nombre, f, tipo]) => {
      const va = f(A), vb = f(B), [txt, cls] = cambio(va, vb, tipo);
      return `<tr><td>${nombre}</td><td>${ver(va, tipo)}</td><td>${ver(vb, tipo)}</td><td class="dl ${cls}">${txt}</td></tr>`;
    }).join('');

    const nA = 'A · ' + etqCorto(A.ini, A.fin), nB = 'B · ' + etqCorto(B.ini, B.fin);
    const dos = (fa, fb, col = [FIRE, EMBER]) => [{ label: nA, data: fa, backgroundColor: col[0] }, { label: nB, data: fb, backgroundColor: col[1] }];
    lineaDias(r);
    const act = e => [e.registros, e.visitas, e.unicos, e.canjes];
    dibujar('ch-cmp-act', barras(['Nuevos', 'Visitas', 'Distintos', 'Canjes'], dos(act(A), act(B))), !sumaDe(act(A)) && !sumaDe(act(B)));
    const cal = e => ['general', 'servicio', 'comida', 'lugar'].map(k => e.calif[k] ?? 0);
    dibujar('ch-cmp-cal', barras(['General', 'Servicio', 'Comida', 'Lugar'], dos(cal(A), cal(B)), { y: { max: 5, ticks: { stepSize: 1, precision: 0 } } }), !A.calif.n && !B.calif.n);
    const hr = rangoHoras(A.horas, B.horas);
    if (hr) {
      const hs = Array.from({ length: hr[1] - hr[0] + 1 }, (_, i) => hr[0] + i);
      dibujar('ch-cmp-hor', barras(hs.map(hora12), dos(hs.map(x => A.horas[x]), hs.map(x => B.horas[x]))));
    } else dibujar('ch-cmp-hor', {}, true);
    actualizado();
  }
    function fijarAtajo(a) {
    atajo = a; comparado = true;
    $('#a-atajo-sel').value = a;
    $('#a-atajos').querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', String(x.dataset.atajo === a)));
    const custom = a === 'custom';
    $('#a-ca').classList.toggle('hidden', !custom); $('#a-cb').classList.toggle('hidden', !custom);
    if (!custom) return cargarComparar();
    // Personalizado: arranca con los periodos que ya se estaban viendo (sin recargar) y el dueño ajusta las fechas
    const hoy = hoyBogota(), mover = n => { const d = new Date(hoy + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
    const A = ultimo?.a, B = ultimo?.b;
    $('#a-ai').value = A?.ini ?? mover(-6); $('#a-af').value = A?.fin_pedido ?? hoy;
    $('#a-bi').value = B?.ini ?? mover(-13); $('#a-bf').value = B?.fin_pedido ?? mover(-7);
    $('#a-cerr').textContent = '';
  }
  seg('#a-atajos', 'atajo', fijarAtajo);
  $('#a-atajo-sel').onchange = e => fijarAtajo(e.target.value);
  ['#a-ai', '#a-af', '#a-bi', '#a-bf'].forEach(x => { $(x).onchange = cargarComparar; });
  $('#a-igualar').onchange = cargarComparar;

  /* ---------- Paneles desplegables ---------- */
  // Las gráficas dentro de un panel cerrado miden 0: al abrirlo se vuelven a medir.
  const ambito = b => (b.dataset.acc === '#a-resumen' && modo === 'comparar' ? '#a-comparar' : b.dataset.acc);
  const paneles = b => [...document.querySelectorAll(ambito(b) + ' details.acc')];
  function rotuloTodo() {
    document.querySelectorAll('.acc-all').forEach(b => {
      const p = paneles(b); b.textContent = p.length && p.every(d => d.open) ? 'Contraer todo' : 'Expandir todo';
    });
  }
  document.querySelectorAll('.acc-all').forEach(b => b.onclick = () => {
    const p = paneles(b), abrir = !p.every(d => d.open);
    p.forEach(d => { d.open = abrir; });
    rotuloTodo();
  });
  document.addEventListener('toggle', e => {                         // «toggle» no burbujea: se escucha en captura
    if (!e.target.matches?.('details.acc')) return;
    if (e.target.open) e.target.querySelectorAll('canvas').forEach(cv => charts[cv.id]?.resize());
    rotuloTodo();
  }, true);

  /* ---------- Modos y arranque ---------- */
  function setModo(m) {
    modo = m;
    rotuloTodo();
    $('#a-resumen').classList.toggle('hidden', m !== 'resumen');
    $('#a-comparar').classList.toggle('hidden', m !== 'comparar');
    $('#a-rangos').classList.toggle('hidden', m !== 'resumen');
    if (m === 'resumen') { cargarResumen(); cargarLista(); }
    else if (!comparado) fijarAtajo(atajo); else cargarComparar();
  }
  seg('#a-modos', 'modo', setModo);
  seg('#a-rangos', 'rango', r => { rango = r; cargarResumen(); });

  function entrar() {
    cargarLib('vendor/chart.umd.min.js').catch(() => {});
    if (!pinA) { vista(false); $('#a-pin').focus(); return; }
    vista(true);
    $('#a-act').textContent = ''; $('#a-error').classList.add('hidden');       // nada de horas viejas de otra sesión
    $('#a-cli').classList.add('hidden'); $('#a-seg').classList.add('hidden'); $('#a-home').classList.remove('hidden');
    setModo(modo);
  }

  /* ---------- Excel (dueño): ahora vive dentro del panel ---------- */
  // Por defecto el Excel sale con los datos de contacto ocultos; «Excel completo» los incluye y pide el código de recuperación (queda anotado en la bitácora)
  async function bajarExcel(completo, codigo = '') {
    try {
      const r = await fetch(API + '/api/descargar-excel' + (completo ? '?completo=1' : ''), {
        headers: { 'x-pin': encodeURIComponent(pinA), ...(completo && { 'x-codigo': encodeURIComponent(codigo) }) } });
      if (r.status === 401) { salir(); toast('Ingresa de nuevo la contraseña del dueño'); return 'sesion'; }
      if (r.status === 403) return 'codigo';
      if (r.status === 429) { toast('Demasiados intentos. Intenta más tarde.'); return 'limite'; }
      if (!r.ok) { toast('No se pudo descargar'); return 'error'; }
      const url = URL.createObjectURL(await r.blob());
      const a = Object.assign(document.createElement('a'), { href: url, download: completo ? 'clientes_putadelicia_COMPLETO.xlsx' : 'clientes_putadelicia.xlsx' });
      document.body.append(a); a.click(); a.remove(); URL.revokeObjectURL(url);
      return 'ok';
    } catch { toast('No hay conexión con el servidor.'); return 'error'; }
  }
  const xlModal = on => {
    const m = $('#xl-modal'); m.classList.toggle('hidden', !on); m.classList.toggle('flex', on);
    $('#xl-codigo').value = ''; $('#xl-error').textContent = ''; if (on) $('#xl-codigo').focus();
  };
  $('#a-excel').onclick = () => bajarExcel(false);
  $('#a-excel-full').onclick = () => {
    if (confirm('Este Excel incluye nombre, WhatsApp, correo y fecha de nacimiento completos de tus clientes. Guárdalo en un lugar seguro y no lo envíes por chat. ¿Continuar?')) xlModal(true);
  };
  $('#xl-cancelar').onclick = () => xlModal(false);
  $('#xl-form').onsubmit = async e => {
    e.preventDefault();
    const codigo = $('#xl-codigo').value.trim();
    if (!codigo) return $('#xl-error').textContent = 'Escribe tu código de recuperación.';
    const r = await bajarExcel(true, codigo);
    if (r === 'codigo') $('#xl-error').textContent = 'Código incorrecto.'; else xlModal(false);
  };

  return { enter: entrar, salir, activa: () => !!pinA };
})();

/* ================= Cierre automático de sesión por inactividad =================
   Aplica a clientes, caja (staff) y panel del dueño (admin).
   · A los 30 min sin actividad aparece el aviso «¿Sigues ahí?».
   · Si en 2 min no se pulsa «Extender sesión», se cierran todas las sesiones.
   Se usa la hora real (no un contador) para que funcione aunque la pestaña esté en segundo plano
   o el equipo se haya suspendido, y se comparte entre pestañas con localStorage. */
const Inactividad = (() => {
  const LIMITE_MS = 10 * 60 * 1000;      // tiempo sin actividad antes del aviso
  const AVISO_MS = 2 * 60 * 1000;        // tiempo para responder al aviso
  const CLAVE = 'pd_activo';
  let ultimo = Date.now(), escrito = 0, avisando = false;

  const haySesion = () => !!(Me.get() || pin || Admin.activa());
  const leer = () => { try { return Math.max(ultimo, +localStorage.getItem(CLAVE) || 0); } catch { return ultimo; } };
  function marcar(forzar) {
    const ahora = Date.now(); ultimo = ahora;
    if (forzar || ahora - escrito > 2000) { escrito = ahora; try { localStorage.setItem(CLAVE, String(ahora)); } catch {} }
  }
  function aviso(on) {
    const m = $('#idle-modal'); avisando = on;
    m.classList.toggle('hidden', !on); m.classList.toggle('flex', on);
    if (on) $('#idle-extender').focus();
  }
  function cerrarTodo(conAviso) {
    const habia = haySesion();
    // Cliente
    Me.clear(); qrFor = null; Rate.close(); Rate.id = null; $('#qr').innerHTML = '';
    // Caja y dueño
    cerrarCaja(); Admin.salir();
    aviso(false);
    if ($('#view-tarjeta').classList.contains('active')) tab('registro'); else renderCard();
    if (habia && conAviso) toast('Sesión cerrada por inactividad');
  }
  function fmt(ms) { const t = Math.max(0, Math.ceil(ms / 1000)); return Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0'); }
  function revisar() {
    if (!haySesion()) { if (avisando) aviso(false); return; }
    const inactivo = Date.now() - leer();
    if (inactivo >= LIMITE_MS + AVISO_MS) return cerrarTodo(true);
    if (inactivo >= LIMITE_MS) {
      if (!avisando) aviso(true);
      $('#idle-tiempo').textContent = fmt(LIMITE_MS + AVISO_MS - inactivo);
    } else if (avisando) aviso(false);     // se extendió desde otra pestaña
  }
  function extender() { marcar(true); aviso(false); toast('Sesión extendida'); }

  // Cualquier interacción real cuenta como actividad (salvo mientras el aviso está abierto: ahí hay que pulsar el botón)
  ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart', 'scroll'].forEach(ev =>
    document.addEventListener(ev, () => { if (!avisando) marcar(); }, { capture: true, passive: true }));
  $('#idle-extender').onclick = extender;
  $('#idle-salir').onclick = () => cerrarTodo(false);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) revisar(); });
  window.addEventListener('storage', e => { if (e.key === CLAVE) revisar(); });

  // Al abrir la página: si ya pasó el tiempo completo mientras estaba cerrada, no se restaura la sesión
  revisar();
  setInterval(revisar, 1000);
  return { extender };
})();
