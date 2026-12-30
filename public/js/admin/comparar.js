'use strict';
// Panel del dueño: comparación entre dos periodos (A = actual, B = contra el que se mide) o entre sedes (A, B y C)
let atajo = 'semana';
let comparado = false;
let tokC = 0;
// Última respuesta: precarga las fechas de «Personalizado»
let ultimo = null;
// Sedes marcadas en «Personalizado»; sin ninguna se comparan dos fechas
let marcadas = [];
// Fechas que había antes de marcar sedes
let fechasAB = null;
const LETRAS = ['A', 'B', 'C'];
const COLORES = [FIRE, EMBER, GRIS];
const entrada = (i, borde) => $(`#a-${'abc'[i]}${borde}`);
const leerFechas = i => [entrada(i, 'i').value, entrada(i, 'f').value];
const ponerFechas = (i, [ini, fin]) => {
  entrada(i, 'i').value = ini;
  entrada(i, 'f').value = fin;
};
const juntar = a => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' y ' + a.at(-1));

// Decimales con coma
const dec = (n, d = 1) => (n == null ? '–' : Number(n).toFixed(d).replace('.', ','));
const flecha = d => (d > 0 ? '▲' : '▼');
const mas = d => (d > 0 ? '+' : '−');

// Valor como se ve en pantalla, para no llamar mejor a una diferencia invisible
const redondo = (v, tipo) =>
  v == null ? null : tipo === 'r' ? Math.round(v * 10) / 10 : tipo === 'p' ? Math.round(v * 100) : v;

// Cambio de A frente a B: [texto, clase]. Tipos: n = conteo, r = estrellas, p = porcentaje, h = sin cambio
function cambio(a, b, tipo) {
  if (tipo === 'h' || a == null || b == null) return ['', 'eq'];
  const cls = d => (d > 0 ? 'up' : 'down');
  if (tipo === 'r') {
    const d = Math.round((a - b) * 10) / 10;
    return d === 0 ? ['=', 'eq'] : [`${flecha(d)} ${mas(d)}${dec(Math.abs(d))} ★`, cls(d)];
  }
  if (tipo === 'p') {
    const d = Math.round((a - b) * 100);
    return d === 0 ? ['=', 'eq'] : [`${flecha(d)} ${mas(d)}${Math.abs(d)} pts`, cls(d)];
  }
  const d = a - b;
  if (d === 0) return ['=', 'eq'];
  if (b === 0) return [`${flecha(d)} ${mas(d)}${Math.abs(d)} (antes 0)`, cls(d)];
  return [`${flecha(d)} ${mas(d)}${Math.abs(Math.round((d / b) * 100))} % (${mas(d)}${Math.abs(d)})`, cls(d)];
}

// Posiciones del valor más alto; vacío si no hay datos
function mejores(valores) {
  const con = valores.filter(v => v != null);
  if (!con.length) return [];
  const max = Math.max(...con);
  return valores.flatMap((v, i) => (v === max ? [i] : []));
}

// Conclusión al comparar sedes: cuál tuvo más visitas y mejor calificación
function conclusionSedes(r, ps) {
  const nombres = ids => juntar(ids.map(i => SEDES[ps[i].sede]));
  const visitas = ps.map(p => p.visitas);
  const notas = ps.map(p => redondo(p.calif.general, 'r'));
  const v = mejores(visitas);
  const c = mejores(notas);
  let txt = 'Sin visitas en estos periodos';
  if (Math.max(...visitas))
    txt = `${v.length > 1 ? 'Empate en visitas' : 'Más visitas'}: ${nombres(v)} (${visitas[v[0]]})`;
  if (c.length)
    txt += ` · ${c.length > 1 ? 'Empate en calificación' : 'Mejor calificación'}: ${nombres(c)} (${dec(notas[c[0]])} ★)`;
  const dias = ps.map(p => p.dias);
  mostrarConclusion(
    txt,
    r.recortado
      ? `Comparación pareja: los primeros ${plural(r.dias, 'día', 'días')} de cada periodo.`
      : new Set(dias).size > 1
        ? `Ojo: los periodos no duran lo mismo (${juntar(dias.map((d, i) => `${LETRAS[i]}: ${plural(d, 'día', 'días')}`))}), así que las diferencias pueden engañar.`
        : '',
  );
}

function mostrarConclusion(html, nota) {
  $('#a-concl-t').innerHTML = html;
  $('#a-concl-s').textContent = nota;
  $('#a-concl-s').classList.toggle('hidden', !nota);
  $('#a-concl').classList.remove('hidden');
}

// Conclusión en una línea
function conclusion(r) {
  const A = r.a;
  const B = r.b;
  const cl = d => (d > 0 ? 'up' : d < 0 ? 'down' : '');
  const span = (txt, d) => `<span class="${cl(d)}">${txt}</span>`;
  const dv = A.visitas - B.visitas;
  let vis;
  if (!A.visitas && !B.visitas) vis = 'Sin visitas en estos periodos';
  else if (dv === 0) vis = 'Visitas iguales';
  else if (B.visitas === 0)
    vis = `Visitas ${span(`${flecha(dv)} ${mas(dv)}${dv > 0 ? dv : -dv} (antes 0)`, dv)}`;
  else
    vis = `Visitas ${span(`${flecha(dv)} ${Math.abs(Math.round((dv / B.visitas) * 100))} % (${mas(dv)}${Math.abs(dv)})`, dv)}`;
  let txt = vis;
  const ga = A.calif.general;
  const gb = B.calif.general;
  if (ga != null && gb != null) {
    const dc = Math.round((ga - gb) * 10) / 10;
    const union = dv !== 0 && dc !== 0 && Math.sign(dv) !== Math.sign(dc) ? ', pero ' : ' y ';
    txt +=
      union +
      (dc === 0 ? 'calificación igual' : `calificación ${span(`${flecha(dc)} ${dec(Math.abs(dc))} ★`, dc)}`);
  }
  // Qué se compara, o aviso si los periodos no son parejos
  let nota = '';
  if (r.recortado)
    nota = `Comparación pareja: los primeros ${plural(r.dias, 'día', 'días')} de cada periodo.`;
  else if (!r.igualar && (A.en_curso || B.en_curso) && A.dias !== B.dias)
    nota = `Ojo: A tiene ${plural(A.dias, 'día', 'días')} y B ${plural(B.dias, 'día', 'días')}, así que las diferencias pueden engañar. Enciende «Igualar días transcurridos».`;
  mostrarConclusion(txt, nota);
}

// Rango pedido y cuánto de él se compara
function rotulo(P) {
  const total = diasEnt(P.ini, P.fin_pedido);
  return (
    etqRango(P.ini, P.fin_pedido) +
    (P.dias < total
      ? ` · ${P.dias} de ${total} días${P.en_curso ? ' (en curso)' : ' (recortado)'}`
      : P.en_curso
        ? ' (en curso)'
        : '')
  );
}

// Visitas de cada periodo, día contra día
function lineaDias(r, ps, nombres) {
  const n = Math.max(...ps.map(p => p.serie.length));
  // Con las mismas fechas se muestra el día real
  const mismas = new Set(ps.map(p => p.ini)).size === 1;
  const letras = juntar(LETRAS.slice(0, ps.length));
  const labels = Array.from({ length: n }, (_, i) =>
    mismas
      ? etqBarra(ps.find(p => p.serie[i]).serie[i].k, r.bucket)
      : r.bucket === 'mes'
        ? `Mes ${i + 1}`
        : atajo === 'semana'
          ? (DIAS_CORTO[i] ?? `Día ${i + 1}`)
          : atajo === 'custom'
            ? `Día ${i + 1}`
            : String(i + 1),
  );
  const fecha = s =>
    s
      ? r.bucket === 'mes'
        ? etqBarra(s.k, 'mes')
        : corto(ymd(s.k, { weekday: 'short', day: 'numeric', month: 'short' }))
      : null;
  const serie = (P, col, nombre) => ({
    label: nombre,
    data: P.serie.map(x => x.visitas),
    borderColor: col,
    backgroundColor: col,
    borderWidth: 2.5,
    tension: 0.25,
    pointRadius: n > 31 ? 0 : 3,
    pointHoverRadius: 5,
    fill: false,
  });
  $('#a-dia-sub').textContent =
    r.bucket === 'mes'
      ? `Visitas de ${letras}, mes contra mes`
      : atajo === 'semana'
        ? 'Visitas de A y B: lunes contra lunes, martes contra martes'
        : `Visitas de ${letras}, día contra día`;
  const cfg = {
    type: 'line',
    data: { labels, datasets: ps.map((p, i) => serie(p, COLORES[i], nombres[i])) },
    options: {
      interaction: { mode: 'index', intersect: false },
      scales: ejes(),
      plugins: {
        legend: { display: true, position: 'bottom' },
        tooltip: {
          callbacks: {
            title: items => {
              const i = items[0].dataIndex;
              return ps.flatMap((p, j) => (p.serie[i] ? `${LETRAS[j]}: ${fecha(p.serie[i])}` : []));
            },
            label: c => ` ${c.dataset.label.split(' · ')[0]}: ${plural(c.parsed.y, 'visita', 'visitas')}`,
          },
        },
      },
    },
  };
  dibujar('ch-cmp-dia', cfg, !ps.some(p => p.visitas));
}

// Arma la consulta; null si faltan fechas o están al revés
function consulta() {
  const ig = `&igualar=${$('#a-igualar').checked ? 1 : 0}`;
  $('#a-cerr').textContent = '';
  if (atajo !== 'custom') return `atajo=${atajo}${ig}&sede=${sede}`;
  if (marcadas.length === 1) {
    $('#a-cerr').textContent = 'Marca al menos dos sedes para compararlas.';
    return null;
  }
  const v = Array.from({ length: marcadas.length || 2 }, (_, i) => leerFechas(i));
  if (v.flat().some(x => !x)) return null;
  if (v.some(([ini, fin]) => ini > fin)) {
    $('#a-cerr').textContent = 'En cada periodo, «Desde» no puede ser posterior a «Hasta».';
    return null;
  }
  const fechas = v.map(([ini, fin], i) => `${'abc'[i]}_ini=${ini}&${'abc'[i]}_fin=${fin}`).join('&');
  return fechas + ig + (marcadas.length ? `&sedes=${marcadas.join(',')}` : `&sede=${sede}`);
}

// Pide la comparación y dibuja tabla y gráficas
async function cargarComparar() {
  const q = consulta();
  if (!q) return;
  const t = ++tokC;
  $('#a-error').classList.add('hidden');
  marcarCarga('#a-comparar', true);
  const r = await pedir('/api/admin/comparar?' + q);
  if (t !== tokC) return;
  marcarCarga('#a-comparar', false);
  if (!r) return falloCarga();
  ultimo = r;
  const A = r.a;
  const B = r.b;
  const entreSedes = !!r.sedes;
  const ps = r.c ? [A, B, r.c] : [A, B];
  ps.forEach((p, i) => {
    $('#a-t' + 'abc'[i]).textContent = rotulo(p);
  });
  if (entreSedes) conclusionSedes(r, ps);
  else conclusion(r);

  // Tabla
  const horaTxt = e => {
    const p = pico(e.horas);
    return p ? `${hora12(p.h)} (${p.n})` : '–';
  };
  const diaTxt = e => (e.dia_fuerte ? `${cap(DIAS_LARGO[e.dia_fuerte.d])} (${e.dia_fuerte.n})` : '–');
  const filas = [
    ['Clientes nuevos', e => e.registros, 'n'],
    ['Visitas', e => e.visitas, 'n'],
    ['Clientes distintos', e => e.unicos, 'n'],
    ['Premios canjeados', e => e.canjes, 'n'],
    ['Calificación general', e => e.calif.general, 'r'],
    ['Servicio', e => e.calif.servicio, 'r'],
    ['Comida', e => e.calif.comida, 'r'],
    ['Lugar', e => e.calif.lugar, 'r'],
    ['Tasa de respuesta', e => e.calif.tasa_respuesta, 'p'],
    ['Hora más llena', horaTxt, 'h'],
    ['Día más fuerte', diaTxt, 'h'],
  ];
  const ver = (v, tipo) =>
    tipo === 'r'
      ? v == null
        ? '–'
        : dec(v) + ' ★'
      : tipo === 'p'
        ? v == null
          ? '–'
          : Math.round(v * 100) + ' %'
        : v;
  // Entre sedes no hay un antes y un después: se dice cuál va mejor
  const mejor = (vals, tipo) => {
    if (tipo === 'h') return ['', 'eq'];
    const ids = mejores(vals.map(v => redondo(v, tipo)));
    if (!ids.length) return ['', 'eq'];
    return ids.length === ps.length ? ['=', 'eq'] : [juntar(ids.map(i => LETRAS[i])), 'up'];
  };
  $('#a-tabla-h').innerHTML =
    '<th aria-label="Métrica"></th>' +
    ps
      .map(
        (p, i) =>
          `<th class="c${'abc'[i]}">${LETRAS[i]}${entreSedes ? `<small>${SEDES[p.sede]}</small>` : ''}</th>`,
      )
      .join('') +
    `<th>${entreSedes ? 'Mejor' : 'Cambio'}</th>`;
  $('#a-tabla-sub').textContent = entreSedes
    ? `Todas las cifras de ${juntar(ps.map(p => SEDES[p.sede]))}`
    : 'Todas las cifras de A frente a B';
  $('#a-tabla').innerHTML = filas
    .map(([nombre, f, tipo]) => {
      const vals = ps.map(f);
      const [txt, cls] = entreSedes ? mejor(vals, tipo) : cambio(vals[0], vals[1], tipo);
      return `<tr><td>${nombre}</td>${vals.map(v => `<td>${ver(v, tipo)}</td>`).join('')}<td class="dl ${cls}">${txt}</td></tr>`;
    })
    .join('');

  // Gráficas
  const nombres = ps.map((p, i) => `${LETRAS[i]} · ${entreSedes ? SEDES[p.sede] : etqCorto(p.ini, p.fin)}`);
  const porPeriodo = f => ps.map((p, i) => ({ label: nombres[i], data: f(p), backgroundColor: COLORES[i] }));
  lineaDias(r, ps, nombres);
  const act = e => [e.registros, e.visitas, e.unicos, e.canjes];
  dibujar(
    'ch-cmp-act',
    barras(['Nuevos', 'Visitas', 'Distintos', 'Canjes'], porPeriodo(act)),
    !ps.some(p => sumaDe(act(p))),
  );
  const cal = e => ['general', 'servicio', 'comida', 'lugar'].map(k => e.calif[k] ?? 0);
  dibujar(
    'ch-cmp-cal',
    barras(['General', 'Servicio', 'Comida', 'Lugar'], porPeriodo(cal), {
      y: { max: 5, ticks: { stepSize: 1, precision: 0 } },
    }),
    !ps.some(p => p.calif.n),
  );
  const hr = rangoHoras(...ps.map(p => p.horas));
  if (hr) {
    const hs = Array.from({ length: hr[1] - hr[0] + 1 }, (_, i) => hr[0] + i);
    dibujar(
      'ch-cmp-hor',
      barras(
        hs.map(hora12),
        porPeriodo(p => hs.map(x => p.horas[x])),
      ),
    );
  } else dibujar('ch-cmp-hor', {}, true);
  actualizado();
}

// Botones de sedes y nombre de cada periodo
function pintarSedes() {
  $('#a-csedes').classList.toggle('hidden', atajo !== 'custom' || !!sede);
  $('#a-csedes-b')
    .querySelectorAll('button')
    .forEach(b => b.setAttribute('aria-pressed', String(marcadas.includes(b.dataset.sede))));
  LETRAS.forEach((l, i) => {
    $('#a-n' + 'abc'[i]).textContent = marcadas.length
      ? `${l} · ${marcadas[i] ? 'Sede ' + SEDES[marcadas[i]] : 'elige otra sede'}`
      : 'Periodo ' + l;
  });
  $('#a-pc').classList.toggle('hidden', marcadas.length < 3);
  // Con una sola sede aún no hay nada que comparar
  $('#a-res').classList.toggle('hidden', marcadas.length === 1);
  $('#a-intro').textContent = marcadas.length
    ? 'Elige qué comparar. Cada letra es una sede.'
    : 'Elige qué comparar. A es el periodo actual y B es contra el que se mide.';
}

// Vuelve a comparar dos fechas, las que había antes de marcar sedes
function quitarSedes() {
  if (fechasAB) fechasAB.forEach((f, i) => ponerFechas(i, f));
  fechasAB = null;
  marcadas = [];
  pintarSedes();
}

// Agrega o quita una sede; cada una conserva sus fechas y las nuevas empiezan con las de A
$('#a-csedes-b').onclick = e => {
  const s = e.target.closest('button')?.dataset.sede;
  if (!s) return;
  const nuevas = Object.keys(SEDES).filter(x => (x === s) !== marcadas.includes(x));
  if (!nuevas.length) quitarSedes();
  else {
    fechasAB ??= [leerFechas(0), leerFechas(1)];
    const base = leerFechas(0);
    const suyas = new Map(marcadas.map((x, i) => [x, leerFechas(i)]));
    marcadas = nuevas;
    LETRAS.forEach((_, i) => ponerFechas(i, suyas.get(marcadas[i]) ?? base));
    pintarSedes();
  }
  cargarComparar();
};

// Cambia el atajo; «Personalizado» arranca con las fechas que se estaban viendo
function fijarAtajo(a) {
  atajo = a;
  comparado = true;
  $('#a-atajo-sel').value = a;
  $('#a-atajos')
    .querySelectorAll('button')
    .forEach(x => x.setAttribute('aria-pressed', String(x.dataset.atajo === a)));
  const custom = a === 'custom';
  $('#a-ca').classList.toggle('hidden', !custom);
  $('#a-cb').classList.toggle('hidden', !custom);
  quitarSedes();
  if (!custom) return cargarComparar();

  const hoy = hoyBogota();
  const mover = n => {
    const d = new Date(hoy + 'T00:00:00Z');
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  };
  const A = ultimo?.a;
  const B = ultimo?.b;
  $('#a-ai').value = A?.ini ?? mover(-6);
  $('#a-af').value = A?.fin_pedido ?? hoy;
  $('#a-bi').value = B?.ini ?? mover(-13);
  $('#a-bf').value = B?.fin_pedido ?? mover(-7);
  $('#a-cerr').textContent = '';
}
seg('#a-atajos', 'atajo', fijarAtajo);
$('#a-atajo-sel').onchange = e => fijarAtajo(e.target.value);
['#a-ai', '#a-af', '#a-bi', '#a-bf', '#a-ci', '#a-cf'].forEach(x => {
  $(x).onchange = cargarComparar;
});
$('#a-igualar').onchange = cargarComparar;
