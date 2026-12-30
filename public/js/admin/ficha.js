'use strict';
// Panel del dueño: ficha de un cliente
const MARCA = 'Puta Delicia BBQ House';

// Mensaje sugerido según lo más importante que le pasa al cliente
function mensajeSugerido(c, hb, tj, cumple) {
  const nom = c.nombre.trim().split(/\s+/)[0];
  if (cumple && cumple.dias === 0)
    return `¡Feliz cumpleaños, ${nom}! 🎉 En ${MARCA} queremos celebrarlo contigo. ¡Te esperamos!`;
  if (cumple && cumple.dias <= 7)
    return `¡Hola ${nom}! Se acerca tu cumpleaños 🎂 y en ${MARCA} queremos celebrarlo contigo. ¡Te esperamos!`;
  if (c.vip)
    return `¡Hola ${nom}! Gracias por ser VIP Gold en ${MARCA} 🐂 Recuerda tu ${c.vip.descuento}% de descuento en cada visita. ¡Te esperamos!`;
  if (c.premio_listo || tj.listo)
    return `¡Hola ${nom}! Tienes un premio listo para canjear en ${MARCA} 🎉${c.premio ? ` (${c.premio.nombre})` : ''} ¡Te esperamos!`;
  const sig = (c.premios || []).find(p => p.visita > c.puntos);
  if (sig && sig.visita - c.puntos === 1)
    return `¡Hola ${nom}! Te falta solo 1 visita para tu ${sig.corto.toLowerCase()} en ${MARCA} 🍖 ¿Cuándo te esperamos?`;
  if (hb.estado === 'enfriando' || hb.estado === 'inactivo')
    return `¡Hola ${nom}! Te extrañamos en ${MARCA} 🍖 Te esperamos pronto.`;
  return `¡Hola ${nom}! Gracias por visitarnos en ${MARCA} 🍖`;
}

const desdeDias = d => (d === 0 ? 'desde hoy' : d === 1 ? 'desde ayer' : `desde hace ${d} días`);
const cadaDias = r => (r === 1 ? 'a diario' : `cada ${r} días`);

// Título y detalle de cada estado
const ESTADOS_CLIENTE = {
  sin_visitas: ['Aún no ha venido', () => 'Se registró, pero todavía no tiene visitas.'],
  nuevo: [
    'Cliente nuevo',
    h =>
      `${plural(h.visitas, 'visita', 'visitas')} · la última fue ${hace(h.dias_sin_venir)}. Con 3 visitas calculamos cada cuánto suele venir.`,
  ],
  activo: [
    'Al día',
    h => `Suele venir ${cadaDias(h.ritmo)} · la última visita fue ${hace(h.dias_sin_venir)}.`,
  ],
  enfriando: [
    'Se está enfriando',
    h => `Suele venir ${cadaDias(h.ritmo)} y lleva ${plural(h.dias_sin_venir, 'día', 'días')} sin venir.`,
  ],
  inactivo: [
    'Inactivo',
    h =>
      h.ritmo
        ? `Suele venir ${cadaDias(h.ritmo)} y lleva ${plural(h.dias_sin_venir, 'día', 'días')} sin venir.`
        : `Lleva ${plural(h.dias_sin_venir, 'día', 'días')} sin venir.`,
  ],
};

const filaDato = (izq, der) =>
  `<li class="flex items-baseline justify-between gap-3">${izq}<span class="text-[#A3A3A3] text-right">${der}</span></li>`;
// Visita o premio, sede y fecha
const filaVisita = x =>
  `<li class="hist">${x.tipo === 'CANJE' ? '<b>Premio canjeado</b>' : '<span>Visita</span>'}<span class="hist-s">${esc(x.sede || 'Sin sede')}</span><span class="hist-f">${fFechaHora(x.fecha)}</span></li>`;
const filaVacia = texto => `<li class="text-[#6b6b6b]">${texto}</li>`;

// Lista de 10 en 10 con paginador
function listaPaginada(sel, datos, fila, vacio) {
  const paginas = Math.max(1, Math.ceil(datos.length / 10));
  const pintar = pagina => {
    const pag = Math.min(Math.max(pagina, 1), paginas);
    $(sel.lista).innerHTML =
      datos
        .slice((pag - 1) * 10, pag * 10)
        .map(fila)
        .join('') || filaVacia(vacio);
    pintarPager($(sel.pager), { pag, paginas }, pintar);
  };
  pintar(1);
}

// Nombre, contacto y cifras principales
function pintarDatos({ cliente: c, calif: k, canjes }) {
  $('#ac-name').textContent = c.nombre;
  $('#ac-meta').textContent =
    `${c.id} · ${c.whatsapp} · ${c.correo} · miembro desde ${fFecha(c.fecha_registro)}`;
  $('#ac-vis').textContent = c.visitas_totales;
  $('#ac-vis-s').textContent = c.visitas_totales
    ? `Primera: ${fFecha(c.primera_visita)}${c.ultima_visita ? ' · Última: ' + fFecha(c.ultima_visita) : ''}`
    : 'Aún no ha venido';
  $('#ac-can').textContent = Math.max(c.canjes || 0, canjes.length);
  $('#ac-can-s').textContent = canjes.length ? `Último: ${fFecha(canjes[0])}` : 'Aún no ha canjeado';
  $('#ac-tar').innerHTML = c.vip ? 'VIP<em>Gold</em>' : `${c.puntos}<em>/ ${GOAL}</em>`;
  $('#ac-cal').innerHTML = k.general == null ? '–' : `${num(k.general)}<em>★</em>`;
  $('#ac-cal-s').textContent =
    (k.n ? plural(k.n, 'calificación', 'calificaciones') : 'sin calificaciones') +
    (k.sin_calificar ? ` · ${k.sin_calificar} sin calificar` : '');
}

// Estado, visitas por mes y hábitos
function pintarHabitos(hb) {
  const [titulo, detalle] = ESTADOS_CLIENTE[hb.estado];
  $('#ac-estado').className = 'estado e-' + hb.estado;
  $('#ac-estado-t').textContent = titulo;
  $('#ac-estado-s').textContent = detalle(hb);
  dibujar(
    'ac-mes',
    barras(
      hb.por_mes.map(x => etqBarra(x.k, 'mes')),
      [
        { label: 'Visitas', data: hb.por_mes.map(x => x.visitas), backgroundColor: FIRE },
        { label: 'Premios canjeados', data: hb.por_mes.map(x => x.canjes), backgroundColor: EMBER },
      ],
      { y: { ticks: { stepSize: 1, precision: 0 } } },
    ),
    !hb.visitas,
  );

  const fila = (nombre, valor, nota) =>
    `<div><dt>${nombre}</dt><dd>${valor}${nota ? `<small>${nota}</small>` : ''}</dd></div>`;
  const sinDato = hb.visitas < 3 ? 'Se calcula desde la 3.ª visita' : 'Sin un patrón fijo';
  const { ritmo, dia_favorito: dia, hora_favorita: hora } = hb;
  $('#ac-hab').innerHTML =
    fila('Suele venir', ritmo ? cadaDias(ritmo) : '–', ritmo ? '' : sinDato) +
    fila(
      'Día favorito',
      dia ? cap(DIAS_LARGO[dia.d]) : '–',
      dia ? `${dia.n} de ${hb.visitas} visitas` : sinDato,
    ) +
    fila('Hora favorita', hora ? hora12(hora.h) : '–', hora ? `${hora.n} de ${hb.visitas} visitas` : sinDato);
}

// Avance de la tarjeta y tiempo que tarda en llenarla
function pintarAvance({ cliente: c, tarjeta: tj, habitos: hb }) {
  const meta = c.meta || GOAL;
  const pts = Math.min(c.puntos, meta);
  const faltan = Math.max(0, meta - c.puntos);
  const premioListo = !c.vip && (c.premio_listo || c.puntos >= meta);

  const barra = $('#ac-prog');
  $('#ac-prog-b').style.width = `${c.vip ? 100 : (pts / meta) * 100}%`;
  barra.classList.toggle('listo', premioListo);
  barra.setAttribute('aria-valuemax', meta);
  barra.setAttribute('aria-valuenow', pts);

  let avance = `${pts} de ${meta} visitas · ${faltan === 1 ? 'le falta' : 'le faltan'} ${faltan}`;
  if (c.vip)
    avance = `VIP Gold: ${c.vip.descuento}% de descuento de por vida · ${plural(c.vip.visitas, 'visita VIP', 'visitas VIP')} (${c.vip.etapa})`;
  else if (premioListo)
    avance = `¡Premio listo para canjear${c.premio ? ': ' + c.premio.nombre : ''}!${tj.listo_dias != null ? ' ' + cap(desdeDias(tj.listo_dias)) + '.' : ''}`;
  $('#ac-prog-t').textContent = avance;

  let detalle = 'Aún no ha completado ninguna tarjeta.';
  if (c.vip) detalle = 'Ya completó la tarjeta de sellos: no tiene más canjes.';
  else if (tj.tarjetas_completas)
    detalle = `${plural(tj.tarjetas_completas, 'tarjeta completada', 'tarjetas completadas')} · tarda unos ${plural(tj.promedio_dias, 'día', 'días')} en llenar una.`;
  if (!c.vip && !premioListo && hb.ritmo)
    detalle += ` A su ritmo, completa la tarjeta en unos ${plural(faltan * hb.ritmo, 'día', 'días')}.`;
  $('#ac-prog-s').textContent = detalle;
}

// Mensaje editable que se abre en WhatsApp
function pintarContacto({ cliente: c, habitos: hb, tarjeta: tj, cumple }) {
  const tel = String(c.whatsapp || '').replace(/\D/g, '');
  const telOk = tel.length >= 10 && tel.length <= 15;
  let textoCumple = '';
  if (cumple?.dias === 0) textoCumple = 'Cumple años hoy.';
  else if (cumple)
    textoCumple = `Cumple el ${ymd('2000-' + cumple.md, { day: 'numeric', month: 'long' })} (${cumple.dias === 1 ? 'mañana' : 'en ' + plural(cumple.dias, 'día', 'días')}).`;
  $('#ac-cont-i').textContent = [
    textoCumple,
    c.acepta_notificaciones
      ? 'Aceptó recibir promociones.'
      : 'No aceptó recibir promociones: escríbele solo por algo puntual, como avisarle de su premio.',
  ]
    .filter(Boolean)
    .join(' ');

  const mensaje = $('#ac-msg');
  const wa = $('#ac-wa');
  const enlazar = () => {
    if (telOk) wa.href = `https://wa.me/${tel}?text=${encodeURIComponent(mensaje.value.trim())}`;
    else wa.removeAttribute('href');
  };
  mensaje.value = mensajeSugerido(c, hb, tj, cumple);
  mensaje.oninput = enlazar;
  enlazar();
  wa.classList.toggle('off', !telOk);
  $('#ac-wa-n').textContent = telOk
    ? 'Se abre tu WhatsApp con este mensaje; tú decides si enviarlo.'
    : 'Este cliente no tiene un número válido para WhatsApp.';
}

// Aviso si su última calificación fue baja y reciente
function pintarAlerta({ serie, comentarios }) {
  const ult = serie.at(-1);
  const dias = ult ? Math.floor((Date.now() - new Date(ult.fecha)) / 86400000) : null;
  const alerta = ult && ult.general <= 2 && dias <= 60;
  $('#ac-alerta').classList.toggle('hidden', !alerta);
  if (!alerta) return;
  const comentario = comentarios.find(m => m.fecha === ult.fecha)?.comentario;
  $('#ac-alerta-t').textContent = `Requiere atención: su última calificación fue de ${num(ult.general)} ★`;
  $('#ac-alerta-s').textContent = `${cap(hace(dias))}${comentario ? ` · «${comentario}»` : ''}`;
}

// Sus calificaciones en el tiempo y por aspecto, frente al promedio de todos
function pintarCalificaciones(k, g) {
  const pocas = k.serie.length < 2;
  const linea = [
    {
      label: 'Su calificación',
      data: k.serie.map(x => x.general),
      borderColor: FIRE,
      backgroundColor: FIRE,
      borderWidth: 2.5,
      tension: 0.25,
      pointRadius: 4,
      fill: false,
    },
  ];
  if (g.general != null)
    linea.push({
      label: 'Promedio de todos',
      data: k.serie.map(() => g.general),
      borderColor: GRIS,
      borderDash: [6, 4],
      borderWidth: 1.5,
      pointRadius: 0,
      fill: false,
    });
  $('#ac-tiempo').classList.toggle('hidden', pocas);
  dibujar(
    'ac-hist',
    {
      type: 'line',
      data: { labels: k.serie.map(x => fCorta(x.fecha)), datasets: linea },
      options: {
        scales: ejes({ min: 1, max: 5, beginAtZero: false, ticks: { stepSize: 1, precision: 0 } }),
        plugins: { legend: { display: true, position: 'bottom' } },
      },
    },
    pocas,
  );

  const aspectos = [
    { label: 'Este cliente', data: CAMPOS.map(([key]) => k[key] ?? 0), backgroundColor: FIRE },
  ];
  if (g.n)
    aspectos.push({
      label: 'Todos los clientes',
      data: CAMPOS.map(([key]) => g[key] ?? 0),
      backgroundColor: '#525252',
    });
  $('#ac-aspecto').classList.toggle('hidden', !k.n);
  $('#ac-sincal').classList.toggle('hidden', !!k.n);
  dibujar(
    'ac-bar',
    barras(
      CAMPOS.map(([key, nombre]) => `${nombre} · ${num(k[key])}`),
      aspectos,
      { y: { max: 5, ticks: { stepSize: 1, precision: 0 } } },
    ),
    !k.n,
  );
}

// Visitas y premios canjeados
function pintarHistorial({ cliente: c, canjes, historial, historial_total }) {
  listaPaginada(
    { lista: '#ac-canjes', pager: '#ac-canjes-p' },
    canjes,
    f => filaDato('<span>Premio canjeado</span>', fFechaHora(f)),
    'Aún no ha canjeado ningún premio.',
  );
  $('#ac-historial-t').textContent = `Historial · ${plural(c.visitas_totales, 'visita', 'visitas')}`;
  listaPaginada(
    { lista: '#ac-historial-l', pager: '#ac-historial-p' },
    historial,
    filaVisita,
    'Aún no hay movimientos.',
  );
  const anteriores = historial_total - historial.length;
  $('#ac-historial-n').textContent =
    anteriores > 0
      ? `Se muestran los últimos ${historial.length}; hay ${plural(anteriores, 'movimiento anterior', 'movimientos anteriores')}.`
      : '';
  $('#ac-historial-n').classList.toggle('hidden', anteriores <= 0);
}

// Quién lo refirió y a quiénes refirió
function pintarReferidos({ por, lista = [], codigo, compartidos } = {}) {
  const via = { link: ' por enlace', codigo: ' por código' };
  $('#ac-ref-por').textContent = por
    ? `Lo refirió ${por.nombre} (${por.id})${via[por.via] || ''}`
    : 'No llegó referido por nadie.';
  $('#ac-ref-s').textContent =
    `Código ${codigo || '–'} · ha compartido ${plural(compartidos || 0, 'vez', 'veces')} · ha referido a ${plural(lista.length, 'persona', 'personas')}.`;
  $('#ac-ref-l').innerHTML = lista
    .map(m =>
      filaDato(
        `<span>${esc(m.nombre)} <small class="text-[#A3A3A3]">${esc(m.id)}</small></span>`,
        m.fecha ? fFechaHora(m.fecha) : '',
      ),
    )
    .join('');
}

// Platos que marcó al calificar
function pintarComidas(comidas = [], cuenta = {}) {
  const total = totalPlatos(cuenta);
  const [favorito, veces] = PLATOS.map(([p, n]) => [n, cuenta[p] || 0]).sort((x, y) => y[1] - x[1])[0];
  $('#ac-platos').classList.toggle('hidden', !total);
  $('#ac-platos-b').innerHTML = barrasPlatos(cuenta);
  $('#ac-platos-s').textContent = total
    ? `Su favorito: ${favorito} (${plural(veces, 'vez', 'veces')}). Marcó lo que comió en ${plural(comidas.length, 'visita', 'visitas')}.`
    : '';
  $('#ac-platos-l').innerHTML = comidas
    .slice(0, 10)
    .map(m => filaDato(`<span>${nombresPlatos(m.comio)}</span>`, fFechaHora(m.fecha)))
    .join('');
}

// Comentarios: siempre arrancan cerrados
function pintarComentarios(comentarios) {
  $('#ac-com').open = false;
  $('#ac-com-t').textContent = comentarios.length ? `Comentarios (${comentarios.length})` : 'Sin comentarios';
  $('#ac-com-l').innerHTML = comentarios
    .map(m => {
      const comio = (m.comio || []).length ? ' · Comió: ' + nombresPlatos(m.comio) : '';
      return `<li><small>${fFechaHora(m.fecha)} · ${num(m.general)} ★ (servicio ${m.servicio} · comida ${m.comida} · lugar ${m.lugar})${comio}</small><p>${esc(m.comentario)}</p></li>`;
    })
    .join('');
}

// Pide los datos y dibuja la ficha
async function abrirCliente(id) {
  const r = await pedir('/api/admin/cliente/' + encodeURIComponent(id));
  if (!r) return;
  lupa(false);
  $('#a-home').classList.add('hidden');
  $('#a-seg').classList.add('hidden');
  $('#a-cli').classList.remove('hidden');
  pintarDatos(r);
  pintarHabitos(r.habitos);
  pintarAvance(r);
  pintarContacto(r);
  pintarAlerta(r.calif);
  pintarCalificaciones(r.calif, r.global);
  pintarHistorial(r);
  pintarReferidos(r.referidos);
  pintarComidas(r.comidas, r.calif.platos);
  pintarComentarios(r.calif.comentarios);
  window.scrollTo({ top: 0 });
}

$('#ac-back').onclick = () => {
  $('#a-cli').classList.add('hidden');
  $('#a-home').classList.remove('hidden');
  Object.values(charts).forEach(c => c.resize());
};
