'use strict';
// Panel del dueño: entrar, salir y recuperar la contraseña
let pinA = sessionStorage.getItem('pd_admin') || '';

const vista = abierta => {
  $('#a-lock').classList.toggle('hidden', abierta);
  $('#a-main').classList.toggle('hidden', !abierta);
};

function salir() {
  pinA = '';
  sessionStorage.removeItem('pd_admin');
  xlModal(false);
  fijarSede('');
  vista(false);
}

// Consulta con la contraseña del dueño; null si falla
async function pedir(ruta) {
  const r = await api(ruta, { pin: pinA });
  if (r.status === 401) {
    salir();
    toast('Ingresa de nuevo la contraseña del dueño');
    return null;
  }
  if (!r.ok) {
    toast(r.error || 'No se pudo cargar la información');
    return null;
  }
  return r;
}

// Entrar
$('#a-unlock').onclick = async () => {
  const p = $('#a-pin').value.trim();
  if (!p) return;
  const r = await api('/api/verificar-admin', { method: 'POST', pin: p });
  if (!r.ok)
    return toast(r.status === 401 ? 'Contraseña del dueño incorrecta' : r.error || 'No se pudo verificar');
  pinA = p;
  sessionStorage.setItem('pd_admin', p);
  $('#a-pin').value = '';
  entrar();
};
$('#a-pin').onkeydown = e => {
  if (e.key === 'Enter') $('#a-unlock').click();
};
$('#a-salir').onclick = () => {
  salir();
  tab('caja');
};
$('#a-ver').onchange = e => {
  $('#a-pin').type = e.target.checked ? 'text' : 'password';
};

/* ===== Recuperar la contraseña con el código ===== */
async function copiar(texto) {
  try {
    await navigator.clipboard.writeText(texto);
    return true;
  } catch {}
  try {
    const t = Object.assign(document.createElement('textarea'), { value: texto });
    t.style.cssText = 'position:fixed;opacity:0';
    document.body.append(t);
    t.select();
    const ok = document.execCommand('copy');
    t.remove();
    return ok;
  } catch {
    return false;
  }
}

// Muestra el código una sola vez; no se cierra hasta confirmar que se guardó
function mostrarCodigo(codigo, alCerrar) {
  const m = $('#cod-modal');
  const btn = $('#cod-copiar');
  $('#cod-valor').textContent = codigo;
  $('#cod-ok').checked = false;
  $('#cod-listo').disabled = true;
  btn.textContent = 'COPIAR CÓDIGO';
  m.classList.remove('hidden');
  m.classList.add('flex');
  btn.onclick = async () => {
    btn.textContent = (await copiar(codigo))
      ? '✔ ¡COPIADO!'
      : 'No se pudo copiar: toca el código y cópialo a mano';
  };
  $('#cod-ok').onchange = e => {
    $('#cod-listo').disabled = !e.target.checked;
  };
  $('#cod-listo').onclick = () => {
    $('#cod-valor').textContent = '';
    m.classList.add('hidden');
    m.classList.remove('flex');
    alCerrar?.();
  };
}

const verRecuperar = on => {
  $('#a-login').classList.toggle('hidden', on);
  $('#a-recup').classList.toggle('hidden', !on);
  $('#r-error').textContent = '';
  if (on) $('#r-codigo').focus();
};
$('#a-olvide').onclick = () => verRecuperar(true);
$('#r-cancelar').onclick = () => verRecuperar(false);
$('#a-recup').onsubmit = async e => {
  e.preventDefault();
  const codigo = $('#r-codigo').value.trim();
  const nueva = $('#r-nueva').value;
  const err = t => {
    $('#r-error').textContent = t;
  };
  if (!codigo) return err('Escribe tu código de recuperación.');
  if (nueva !== $('#r-nueva2').value) return err('Las dos contraseñas nuevas no coinciden.');
  const r = await api('/api/admin/recuperar', { method: 'POST', body: { codigo, nueva } });
  if (!r.ok) return err(r.error || 'No se pudo restablecer');
  pinA = nueva;
  sessionStorage.setItem('pd_admin', nueva);
  ['#r-codigo', '#r-nueva', '#r-nueva2'].forEach(i => {
    $(i).value = '';
  });
  mostrarCodigo(r.codigo, () => {
    verRecuperar(false);
    entrar();
    toast('Contraseña restablecida');
  });
};
