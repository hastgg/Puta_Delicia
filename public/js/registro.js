'use strict';
// Formularios de registro y recuperación de tarjeta

// Aviso de que llegó invitado
if (Ref.get()) {
  $('#reg-ref-c').textContent = Ref.get();
  $('#reg-ref').classList.remove('hidden');
}

// Fecha de nacimiento: muestra el calendario al tocarla
const inBirth = $('#form').elements.birth;
inBirth.addEventListener('focus', () => {
  inBirth.type = 'date';
});
inBirth.addEventListener('blur', () => {
  inBirth.type = 'text';
});

// Registro
$('#form').addEventListener('submit', async e => {
  e.preventDefault();
  const f = e.target;
  const d = new FormData(f);
  const err = $('#form-error');
  const btn = f.querySelector('[type=submit]');
  err.textContent = '';
  if (!f.terms.checked) return (err.textContent = 'Debes aceptar los términos y condiciones para unirte.');
  btn.disabled = true;
  const r = await api('/api/registro', {
    method: 'POST',
    body: {
      nombre: d.get('name'),
      whatsapp: d.get('phone'),
      correo: d.get('email'),
      fecha_nacimiento: d.get('birth'),
      acepta_terminos: f.terms.checked,
      acepta_notificaciones: f.consent.checked,
      ref: Ref.get() || undefined,
    },
  });
  btn.disabled = false;
  if (!r.ok) return (err.textContent = r.error || 'No se pudo completar el registro.');
  Me.set(r.cliente.id);
  refCerrado = false;
  Ref.clear();
  $('#reg-ref').classList.add('hidden');
  f.reset();
  toast('¡Bienvenido al Club BBQ!');
  tab('tarjeta');
});

// Recuperar tarjeta
$('#form-recuperar').addEventListener('submit', async e => {
  e.preventDefault();
  const f = e.target;
  const d = new FormData(f);
  const err = $('#rec-error');
  const btn = f.querySelector('[type=submit]');
  err.textContent = '';
  btn.disabled = true;
  const r = await api('/api/recuperar', {
    method: 'POST',
    body: { nombre: d.get('nombre'), ultimos4: d.get('ultimos4') },
  });
  btn.disabled = false;
  if (!r.ok) return (err.textContent = r.error || 'No se pudo recuperar la tarjeta.');
  Me.set(r.cliente.id);
  f.reset();
  toast('¡Qué bueno verte de nuevo, ' + r.cliente.nombre.split(' ')[0] + '!');
  tab('tarjeta');
});

// Las 10 visitas; las de premio van doradas y con su número
$('#reg-ruta').innerHTML = Array.from({ length: GOAL }, (_, i) => {
  const premio = VISITAS_PREMIO_BASE.some(p => p.visita === i + 1);
  return `<li${premio ? ' class="premio"' : ''}><svg viewBox="0 0 200 64.7"><use href="#toro"/></svg>${premio ? i + 1 : ''}</li>`;
}).join('');
