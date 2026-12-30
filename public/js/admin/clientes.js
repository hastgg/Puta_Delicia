'use strict';
// Panel del dueño: lista de clientes y buscador
let ordenL = 'nombre';
let pagL = 1;
let tokL = 0;
let tokB = 0;

/* ===== Lista ===== */
const filaHtml = (c, der) => `<button type="button" class="crow" data-id="${esc(c.id)}">
      <span class="nm">${esc(c.nombre)}<small>${esc(c.id)}</small></span>${der}</button>`;
const derCalif = c =>
  `<span class="rt${c.general == null ? ' none' : ''}">${c.general == null ? 'Sin calificar' : num(c.general) + ' ★'}${c.n ? `<small>(${c.n})</small>` : ''}</span>`;
// Al ordenar por visita muestra cuánto lleva sin venir
const derVisita = c =>
  `<span class="rt${c.dias == null ? ' none' : ''}">${c.dias == null ? 'Nunca ha venido' : hace(c.dias)}${c.general == null ? '' : `<small>${num(c.general)} ★</small>`}</span>`;
const filaCliente = c => filaHtml(c, derCalif(c));

async function cargarLista(pag = pagL) {
  const t = ++tokL;
  const r = await pedir(`/api/admin/clientes?pag=${pag}&orden=${ordenL}&sede=${sede}`);
  if (!r || t !== tokL) return;
  pagL = r.pag;
  $('#l-total').textContent =
    plural(r.total, 'cliente', 'clientes') + (r.paginas > 1 ? ` · página ${r.pag} de ${r.paginas}` : '');
  $('#l-lista').innerHTML = r.clientes.length
    ? r.clientes.map(c => filaHtml(c, ordenL === 'visita' ? derVisita(c) : derCalif(c))).join('')
    : `<p class="vacio">${sede ? 'Aún nadie ha venido a esta sede.' : 'Aún no hay clientes registrados.'}</p>`;
  pintarPager($('#l-pag'), r, cargarLista);
  const nota = $('#l-nota');
  nota.classList.toggle('hidden', r.total <= r.clientes.length);
  nota.textContent = `Mostrando ${rangoPag(r)} de ${r.total}. Usa la lupa para buscar a alguien en particular.`;
}
$('#l-orden').onchange = e => {
  ordenL = e.target.value;
  pagL = 1;
  cargarLista(1);
};
$('#l-lista').onclick = e => {
  const id = e.target.closest('.crow')?.dataset.id;
  if (id) abrirCliente(id);
};

/* ===== Buscador ===== */
const q = $('#a-q');
const sug = $('#a-sug');
const sugL = $('#a-sug-l');
const sugP = $('#a-sug-p');

// Abre o cierra el buscador
function lupa(abrir) {
  const caja = $('#a-searchbox');
  abrir = abrir ?? !caja.classList.contains('open');
  caja.classList.toggle('open', abrir);
  q.tabIndex = abrir ? 0 : -1;
  $('#a-lupa').setAttribute('aria-expanded', String(abrir));
  if (abrir) setTimeout(() => q.focus(), 60);
  else {
    q.value = '';
    sug.classList.add('hidden');
    sugL.innerHTML = '';
    sugP.innerHTML = '';
  }
}
$('#a-lupa').onclick = () => lupa();
q.onkeydown = e => {
  if (e.key === 'Escape') {
    lupa(false);
    $('#a-lupa').focus();
  }
  if (e.key === 'Enter') sug.querySelector('.crow')?.click();
};
q.oninput = () => {
  clearTimeout(q.t);
  const v = q.value.trim();
  if (v.length < 2) {
    sug.classList.add('hidden');
    return;
  }
  q.t = setTimeout(() => buscar(v, 1), 250);
};

async function buscar(v, pag) {
  const t = ++tokB;
  const r = await pedir(`/api/admin/clientes?q=${encodeURIComponent(v)}&pag=${pag}`);
  if (!r || t !== tokB || q.value.trim() !== v) return;
  sugL.innerHTML = r.clientes.length
    ? r.clientes.map(filaCliente).join('')
    : '<p class="vacio">No se encontró a nadie con ese dato.</p>';
  pintarPager(sugP, r, p => buscar(v, p));
  sug.classList.remove('hidden');
}
sug.onclick = e => {
  const id = e.target.closest('.crow')?.dataset.id;
  if (id) abrirCliente(id);
};
