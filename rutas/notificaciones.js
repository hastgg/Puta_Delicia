'use strict';
// Envío masivo de mensajes por WhatsApp o correo (dueño)
const rutas = require('express').Router();
const K = require('../lib/cripto');
const { SIMULACION } = require('../lib/config');
const { clientes } = require('../lib/db');
const { ah, fallo } = require('../lib/http');
const { soloAdmin } = require('../lib/acceso');
const { auditar } = require('../lib/registros');
const { maskWhats, maskCorreo } = require('../lib/texto');

const DIA = 86400000;
// Mensajes que salen a la vez
const LOTE_ENVIO = 5;
// Último envío y su avance (en memoria)
let envio = null;

// Aquí se conecta el proveedor de WhatsApp (Meta o Twilio)
async function enviarWhatsApp(numero, texto) {
  if (SIMULACION)
    return console.log(`[SIMULADO] WhatsApp → +${maskWhats(numero)} (${texto.length} caracteres)`);
  throw new Error('Integra aquí tu proveedor de WhatsApp (Meta/Twilio).');
}

// Aquí se conecta el proveedor de correo (Resend o Brevo)
async function enviarCorreo(correo, asunto, texto) {
  if (SIMULACION)
    return console.log(`[SIMULADO] Correo → ${maskCorreo(correo)} | ${asunto} (${texto.length} caracteres)`);
  throw new Error('Integra aquí tu proveedor de correo (Resend/Brevo).');
}

// Recorre los destinatarios por lotes
async function ejecutarEnvio(req, e, q, campo, asunto, texto) {
  const enviarUno = async c => {
    try {
      const destino = K.descifrar(c[campo], campo);
      if (!destino) throw new Error('sin ' + campo);
      const personal = texto.replaceAll('{nombre}', String(c.nombre || '').split(' ')[0]);
      e.canal === 'whatsapp'
        ? await enviarWhatsApp(destino, personal)
        : await enviarCorreo(destino, asunto, personal);
      e.enviados++;
    } catch (err) {
      e.fallidos++;
      console.error(`Fallo con ${c._id}:`, err.message);
    }
    e.procesados++;
  };
  try {
    const cursor = clientes.find(q, { projection: { nombre: 1, [campo]: 1 } });
    let lote = [];
    for await (const c of cursor) {
      lote.push(c);
      if (lote.length >= LOTE_ENVIO) {
        await Promise.all(lote.map(enviarUno));
        lote = [];
      }
    }
    if (lote.length) await Promise.all(lote.map(enviarUno));
    e.estado = 'terminado';
  } catch (err) {
    e.estado = 'error';
    console.error('Envío masivo interrumpido:', err.message);
  }
  e.fin = new Date();
  auditar(
    req,
    'ENVIO_TERMINADO',
    `${e.canal} → ${e.enviados} enviados, ${e.fallidos} fallidos de ${e.destinatarios}${e.estado === 'error' ? ' (interrumpido)' : ''}`,
  );
}

// Inicia el envío y responde sin esperar a que termine
rutas.post(
  '/api/enviar-notificacion',
  soloAdmin,
  ah(async (req, res) => {
    const {
      mensaje,
      asunto = 'Novedades de Puta Delicia BBQ House',
      canal = 'whatsapp',
      filtros = {},
    } = req.body || {};
    const texto = String(mensaje || '').trim();
    if (!texto || texto.length > 1000)
      return fallo(res, 400, 'Escribe un mensaje de máximo 1000 caracteres.');
    if (!['whatsapp', 'correo'].includes(canal))
      return fallo(res, 400, "El canal debe ser 'whatsapp' o 'correo'.");
    if (envio?.estado === 'en_curso')
      return fallo(
        res,
        409,
        'Ya hay un envío en curso. Consulta su avance en /api/enviar-notificacion/estado.',
      );

    // Solo a quienes aceptaron notificaciones
    const q = { acepta_notificaciones: true };
    if (filtros.min_puntos != null) q.puntos = { $gte: Number(filtros.min_puntos) };
    if (filtros.premio_listo != null) q.premio_listo = Boolean(filtros.premio_listo);
    if (filtros.inactivos_dias)
      q.$or = [
        { ultima_visita: null },
        { ultima_visita: { $lt: new Date(Date.now() - Number(filtros.inactivos_dias) * DIA) } },
      ];

    // Se reserva antes de consultar la base para no lanzar dos envíos a la vez
    const e = (envio = {
      estado: 'en_curso',
      canal,
      destinatarios: 0,
      procesados: 0,
      enviados: 0,
      fallidos: 0,
      inicio: new Date(),
      fin: null,
    });
    try {
      e.destinatarios = await clientes.countDocuments(q);
    } catch (err) {
      e.estado = 'error';
      e.fin = new Date();
      throw err;
    }
    auditar(req, 'ENVIAR_NOTIFICACION', `${canal} → ${e.destinatarios} destinatarios`);

    ejecutarEnvio(req, e, q, canal === 'whatsapp' ? 'whatsapp' : 'correo', asunto, texto);
    res
      .status(202)
      .json({ ok: true, simulacion: SIMULACION, canal, destinatarios: e.destinatarios, estado: e.estado });
  }),
);

// Avance del último envío
rutas.get('/api/enviar-notificacion/estado', soloAdmin, (req, res) => res.json({ ok: true, envio }));

module.exports = rutas;
