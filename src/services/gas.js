// Envía el resultado al endpoint de Google Apps Script.
//
// Notas importantes:
// - Se usa Content-Type "text/plain" a propósito: es un tipo "simple" para el
//   navegador, así no dispara el preflight OPTIONS que Apps Script no maneja
//   bien. Apps Script lee el body crudo con e.postData.contents.
// - Apps Script responde con un 302 hacia script.googleusercontent.com;
//   fetch lo sigue por defecto y esa respuesta sí trae los headers CORS.
// - El PNG viaja en base64 dentro del JSON (la rueda pesa ~100-300 KB).

import { GAS_URL } from '../config.js';

const TIMEOUT_MS = 30000;

export class SendError extends Error {
  constructor(message, { retriable = true } = {}) {
    super(message);
    this.name = 'SendError';
    this.retriable = retriable;
  }
}

/**
 * @param {object} payload
 * @param {{nombre:string,apellido:string,email:string,telefono:string,fechaNac:string,casado:string,ref?:string}} payload.datos
 * @param {Record<string,{si:number,total:number,pct:number}>} payload.scores
 * @param {number[]} payload.top
 * @param {string} payload.pngDataUrl  data:image/png;base64,...
 * @returns {Promise<{ok:boolean, test:boolean, sentTo:{admin:string,participant:string}, sheet:boolean, warnings:string[]}>}
 */
export async function sendResult({ datos, scores, top, pngDataUrl }) {
  const body = {
    version: 1,
    datos: {
      nombre: datos.nombre,
      apellido: datos.apellido,
      email: datos.email,
      telefono: datos.telefono,
      fechaNac: datos.fechaNac,
      casado: datos.casado
    },
    ref: datos.ref || '',
    scores,
    top,
    png: String(pngDataUrl || '').replace(/^data:image\/png;base64,/i, ''),
    finishedAt: new Date().toISOString()
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

  let response;
  try {
    response = await fetch(GAS_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(body),
      signal: controller.signal
    });
  } catch (err) {
    clearTimeout(timer);
    if (err.name === 'AbortError') {
      throw new SendError('El servidor tardó demasiado en responder.');
    }
    // Fallas de red o CORS: el envío pudo no llegar.
    throw new SendError('No se pudo conectar con el servidor de correo.');
  }
  clearTimeout(timer);

  let data = null;
  try {
    data = await response.json();
  } catch {
    // Respuesta no JSON (página de error de Google): se trata como fallo.
  }

  if (!response.ok || !data || data.ok !== true) {
    const detail = data && Array.isArray(data.errors) && data.errors.length
      ? data.errors.join(' ')
      : `Respuesta inesperada del servidor (HTTP ${response.status}).`;
    throw new SendError(detail, { retriable: response.status >= 500 || response.status === 429 });
  }

  return data;
}
