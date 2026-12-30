'use strict';
// Escáner del QR con la cámara (solo funciona con https o localhost)
const Scan = {
  stream: null,
  raf: 0,
  on: false,
  det: null,
  canvas: null,
  ultimo: 0,
  aviso: 0,
  msg(t) {
    $('#scan-msg').textContent = t || '';
  },
  async open() {
    if (this.on) return;
    if (!navigator.mediaDevices?.getUserMedia)
      return toast('La cámara requiere conexión segura (https). Escribe el código a mano.');
    this.on = true;
    this.msg('');
    $('#scan').classList.add('show');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      });
      if (!this.on) {
        stream.getTracks().forEach(t => t.stop());
        return;
      }
      this.stream = stream;
      const v = $('#scan-video');
      v.srcObject = stream;
      await v.play();
    } catch (e) {
      this.close();
      return toast(
        e.name === 'NotAllowedError'
          ? 'Permiso de cámara denegado. Actívalo en el navegador.'
          : 'No se pudo abrir la cámara.',
      );
    }
    // Lector del navegador; si no existe, usa jsQR
    if ('BarcodeDetector' in window) {
      try {
        this.det = new BarcodeDetector({ formats: ['qr_code'] });
      } catch {
        this.det = null;
      }
    }
    if (!this.det && !window.jsQR) {
      try {
        await cargarLib('vendor/jsQR.js');
      } catch {
        this.close();
        return toast('No se pudo cargar el lector de QR. Revisa la conexión.');
      }
      if (!this.on) return;
    }
    this.loop();
  },
  close() {
    this.on = false;
    cancelAnimationFrame(this.raf);
    this.stream?.getTracks().forEach(t => t.stop());
    this.stream = null;
    const v = $('#scan-video');
    v.pause();
    v.srcObject = null;
    $('#scan').classList.remove('show');
  },
  loop() {
    if (!this.on) return;
    this.raf = requestAnimationFrame(async () => {
      const v = $('#scan-video');
      const ahora = performance.now();
      if (v.readyState >= 2 && ahora - this.ultimo > 120) {
        this.ultimo = ahora;
        const texto = await this.leer(v).catch(() => '');
        if (texto && this.on) return this.encontrado(texto);
      }
      this.loop();
    });
  },
  async leer(v) {
    if (this.det) {
      const r = await this.det.detect(v);
      return r[0]?.rawValue || '';
    }
    const w = v.videoWidth;
    const h = v.videoHeight;
    if (!w) return '';
    const k = Math.min(1, 640 / w);
    const cw = Math.round(w * k);
    const ch = Math.round(h * k);
    const c = (this.canvas ||= document.createElement('canvas'));
    c.width = cw;
    c.height = ch;
    const x = c.getContext('2d', { willReadFrequently: true });
    x.drawImage(v, 0, 0, cw, ch);
    return (
      window.jsQR(x.getImageData(0, 0, cw, ch).data, cw, ch, { inversionAttempts: 'dontInvert' })?.data || ''
    );
  },
  encontrado(texto) {
    const m = /PD-[0-9A-Z]{6}/i.exec(texto);
    // Un QR ajeno se ignora y sigue buscando
    if (!m) {
      this.msg('Ese QR no es de una tarjeta Puta Delicia');
      clearTimeout(this.aviso);
      this.aviso = setTimeout(() => this.msg(''), 2000);
      return this.loop();
    }
    navigator.vibrate?.(80);
    this.close();
    $('#s-code').value = m[0].toUpperCase();
    $('#s-search').click();
  },
};

$('#s-scan').onclick = () => Scan.open();
$('#scan-close').onclick = () => Scan.close();
document.addEventListener('pd:tab', () => Scan.close());
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && Scan.on) Scan.close();
});
