'use strict';
// Ayudas comunes: selector, librerías, llamadas a la API y avisos
const $ = s => document.querySelector(s);

// Descarga una librería de public/vendor solo cuando se necesita
const libs = {};
function cargarLib(src) {
  if (!libs[src])
    libs[src] = new Promise((ok, no) => {
      const t = document.createElement('script');
      t.src = src;
      t.onload = ok;
      t.onerror = () => {
        delete libs[src];
        t.remove();
        no(new Error('No cargó ' + src));
      };
      document.head.appendChild(t);
    });
  return libs[src];
}

// Mismo servidor; si se abre como archivo local usa localhost:3000
const API = window.API_URL || (location.protocol === 'file:' ? 'http://localhost:3000' : '');
async function api(ruta, { method = 'GET', body, pin } = {}) {
  try {
    const r = await fetch(API + ruta, {
      method,
      headers: {
        ...(body && { 'Content-Type': 'application/json' }),
        ...(pin && { 'x-pin': encodeURIComponent(pin) }),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await r.json().catch(() => ({}));
    return { ...data, ok: r.ok && data.ok !== false, status: r.status };
  } catch {
    return { ok: false, status: 0, error: 'No hay conexión con el servidor.' };
  }
}

// Aviso flotante
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.remove('translate-y-24');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => t.classList.add('translate-y-24'), 2300);
}
