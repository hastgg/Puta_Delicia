'use strict';
// Panel del dueño: resumen del periodo
let rango = '7d';
let tokR = 0;

// Con menos de este valor antes, el cambio se muestra en números y no en %
const MIN_BASE_PCT = 10;

// ▲ o ▼ frente al periodo anterior
function pintarCambio(sel, c, ant, extra = '', estrellas = false) {
  const e = $(sel);
  e.className = 'dl';
  e.removeAttribute('title');
  if (!c) {
    e.textContent = '';
    return;
  }
  const sube = c.dif > 0;
  const baja = c.dif < 0;
  const flecha = sube ? '▲' : baja ? '▼' : '=';
  let t;
  if (!sube && !baja) t = 'igual que el periodo anterior';
  else if (estrellas) t = `${num(Math.abs(c.dif), 1)} ★ vs. periodo anterior`;
  else if (c.pct == null || c.previo < MIN_BASE_PCT)
    t = `${Math.abs(c.dif)} ${sube ? 'más' : 'menos'} que el periodo anterior (antes ${c.previo})`;
  else t = `${Math.round(Math.abs(c.pct) * 100)}% vs. periodo anterior`;
  e.textContent = `${flecha} ${t}${extra ? ' · ' + extra : ''}`;
  e.classList.add(sube ? 'up' : baja ? 'down' : 'eq');
  e.title = `Antes: ${estrellas ? num(c.previo, 2) : c.previo} (${fFecha(ant.ini + 'T12:00:00-05:00')} – ${fFecha(ant.fin + 'T12:00:00-05:00')})`;
}

// A quién escribirle
const filaAccion = (c, detalle) => `<button type="button" class="crow" data-id="${esc(c.id)}">
      <span class="nm">${esc(c.nombre)}<small>${esc(c.id)}</small></span><span class="rt">${esc(detalle)}</span></button>`;
function pintarAccion(a) {
  const lista = (sel, g, detalle, vacio) => {
    $(sel).innerHTML = g.lista.length
      ? g.lista.map(c => filaAccion(c, detalle(c))).join('')
      : `<p class="vacio">${vacio}</p>`;
    $(sel + '-n').textContent = g.total;
  };
  $('#x-cerca-t').textContent = 'A una visita de su siguiente premio';
  $('#x-inact-t').textContent = `Sin venir hace ${a.dias_inactivo} días o más`;
  lista(
    '#x-cerca',
    a.cerca,
    c => 'última: ' + hace(c.dias),
    'Nadie está a una visita del premio ahora mismo.',
  );
  lista('#x-inact', a.inactivos, c => hace(c.dias), 'Nadie lleva tanto tiempo sin venir. 🎉');
  const recortado = a.cerca.total > a.cerca.lista.length || a.inactivos.total > a.inactivos.lista.length;
  $('#x-sub').textContent = recortado
    ? 'Se ven los primeros de cada lista; el total va a la derecha'
    : 'Clientes a punto de ganar o que dejaron de venir';
}
$('#x-cerca').onclick = $('#x-inact').onclick = e => {
  const id = e.target.closest('.crow')?.dataset.id;
  if (id) abrirCliente(id);
};

// Mapa de calor día × hora
function pintarMapa(m, horas) {
  const caja = $('#m-mapa');
  const vacio = $('#m-vacio');
  const sub = $('#m-sub');
  const pie = $('#m-pie');
  const hr = m && rangoHoras(horas);
  caja.classList.toggle('hidden', !hr);
  vacio.classList.toggle('hidden', !!hr);
  if (!hr) {
    caja.innerHTML = '';
    sub.textContent = 'Cuándo se llena el local';
    pie.textContent = '';
    return;
  }
  const hs = Array.from({ length: hr[1] - hr[0] + 1 }, (_, i) => hr[0] + i);
  let max = 0;
  let pd = 0;
  let ph = 0;
  m.forEach((fila, d) =>
    fila.forEach((n, h) => {
      if (n > max) {
        max = n;
        pd = d;
        ph = h;
      }
    }),
  );
  const totD = m.map(f => f.reduce((a, b) => a + b, 0));
  const fuerte = totD.indexOf(Math.max(...totD));
  const calmo = totD.indexOf(Math.min(...totD));
  const celdas = m
    .map(
      (fila, d) =>
        `<span class="dn" title="${DIAS_LARGO[d]}: ${plural(totD[d], 'visita', 'visitas')}">${DIAS_CORTO[d]}</span>` +
        hs
          .map(h => {
            const n = fila[h];
            return `<span class="${n ? '' : 'c0'}${n === max && d === pd && h === ph ? ' pk' : ''}" style="${n ? `background:rgba(230,46,45,${(0.15 + (0.85 * n) / max).toFixed(2)})` : ''}" title="${DIAS_LARGO[d]} ${hora12(h)}: ${plural(n, 'visita', 'visitas')}">${n || 0}</span>`;
          })
          .join(''),
    )
    .join('');
  caja.innerHTML = `<div class="hm" role="img" aria-label="Mapa de calor de visitas por día de la semana y hora. Más lleno: ${DIAS_LARGO[pd]} ${hora12(ph)}, ${plural(max, 'visita', 'visitas')}."
      style="grid-template-columns:38px repeat(${hs.length},minmax(30px,1fr))"><span class="hd"></span>${hs.map(h => `<span class="hd">${hora12(h)}</span>`).join('')}${celdas}</div>`;
  sub.textContent = `Más lleno: ${DIAS_LARGO[pd]} ${hora12(ph)} (${plural(max, 'visita', 'visitas')})`;
  pie.innerHTML = `<span>Día más fuerte: ${DIAS_LARGO[fuerte]} (${plural(totD[fuerte], 'visita', 'visitas')}) · Más tranquilo: ${DIAS_LARGO[calmo]} (${totD[calmo]})</span>`;
}

// Pide el resumen y dibuja todo
async function cargarResumen() {
  const t = ++tokR;
  $('#a-error').classList.add('hidden');
  marcarCarga('#a-resumen', true);
  const r = await pedir(`/api/admin/dashboard?rango=${rango}&sede=${sede}`);
  // Llegó una consulta más nueva: se descarta esta
  if (t !== tokR) return;
  marcarCarga('#a-resumen', false);
  if (!r) return falloCarga();
  const { periodo: p, hoy: h, calif: c } = r;
  // Cifras principales
  $('#k-total-t').textContent = sede ? 'Clientes que han venido' : 'Clientes registrados';
  $('#k-total').textContent = r.total_clientes;
  $('#k-total-s').textContent = p.registros ? `+${p.registros} en el periodo` : 'ninguno nuevo en el periodo';
  const cb = r.cambio;
  const ant = r.anterior;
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
  $('#c-resp').textContent =
    c.tasa_respuesta == null
      ? 'De 1 a 5 estrellas'
      : `De 1 a 5 · ${Math.round(c.tasa_respuesta * 100)}% de las visitas fue calificada`;

  // Registros y asistencia
  const s = r.serie;
  dibujar(
    'ch-serie',
    barras(
      s.map(x => etqBarra(x.k, r.rango.bucket)),
      [
        { label: 'Clientes nuevos', data: s.map(x => x.registros), backgroundColor: EMBER },
        { label: 'Clientes que vinieron', data: s.map(x => x.unicos), backgroundColor: FIRE },
      ],
    ),
    !s.some(x => x.registros || x.unicos),
  );

  pintarAccion(r.accion);

  // Horas y mapa de calor
  const hr = rangoHoras(r.horas);
  const pk = pico(r.horas);
  $('#h-pico').textContent = pk
    ? `Hora más llena: ${hora12(pk.h)} (${plural(pk.n, 'visita', 'visitas')})`
    : 'Visitas por hora del día';
  if (hr) {
    const hs = Array.from({ length: hr[1] - hr[0] + 1 }, (_, i) => hr[0] + i);
    dibujar(
      'ch-horas',
      barras(
        hs.map(hora12),
        [
          {
            label: 'Visitas',
            data: hs.map(x => r.horas[x]),
            backgroundColor: hs.map(x => (x === pk.h ? FIRE : 'rgba(230,46,45,.35)')),
          },
        ],
        { legend: false },
      ),
    );
  } else dibujar('ch-horas', {}, true);
  pintarMapa(r.mapa, r.horas);

  // Calificaciones y platos
  dibujar('ch-cal-pie', torta(ETQ_ESTRELLAS, c.dist.general, ESTRELLAS), !c.n);
  $('#c-medias').innerHTML = CAMPOS.map(
    ([k, nombre, col]) =>
      `<div class="avg" style="--w:${((c[k] || 0) / 5) * 100}%;--c:${col}"><span>${nombre}</span><b>${num(c[k])}</b><i></i></div>`,
  ).join('');

  $('#c-platos').innerHTML = totalPlatos(c.platos)
    ? barrasPlatos(c.platos)
    : '<p class="text-[#6b6b6b] text-sm">Aún nadie ha dicho qué comió en este periodo.</p>';
  dibujar(
    'ch-cal-bar',
    barras(
      ETQ_ESTRELLAS,
      CAMPOS.map(([k, nombre, col]) => ({ label: nombre, data: c.dist[k], backgroundColor: col })),
    ),
    !c.n,
  );
  actualizado();
}
