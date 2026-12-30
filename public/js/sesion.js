'use strict';
// Datos que recuerda el navegador

// Código de la tarjeta del cliente
const Me = {
  get() {
    try {
      return localStorage.getItem('pd_me');
    } catch {
      return null;
    }
  },
  set(id) {
    try {
      localStorage.setItem('pd_me', id);
    } catch {}
  },
  clear() {
    try {
      localStorage.removeItem('pd_me');
    } catch {}
  },
};

// Código del amigo que lo invitó
const Ref = {
  get() {
    try {
      return localStorage.getItem('pd_ref') || '';
    } catch {
      return '';
    }
  },
  set(c) {
    try {
      localStorage.setItem('pd_ref', c);
    } catch {}
  },
  clear() {
    try {
      localStorage.removeItem('pd_ref');
    } catch {}
  },
};

// Guarda el código si llegó por un enlace ?ref=REF-XXXXXX
(() => {
  try {
    const c = (new URLSearchParams(location.search).get('ref') || '').trim().toUpperCase();
    if (/^[A-Z0-9-]{4,20}$/.test(c)) Ref.set(c);
  } catch {}
})();

// PIN de caja, cliente abierto en caja, QR ya dibujado y refresco de la tarjeta
// Sede del PIN; vacía si se entró con la contraseña del dueño
let sedeCaja = sessionStorage.getItem('pd_sede');
let pin = (sedeCaja != null && sessionStorage.getItem('pd_pin')) || '';
let staffId = null;
let qrFor = null;
let poll = null;
