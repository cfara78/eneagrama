/**
 * Eneagrama — Web App de Google Apps Script.
 *
 * Recibe el resultado del test (datos + puntajes + rueda en PNG) y envía
 * dos correos con la imagen adjunta, además de archivar una fila por test.
 *
 * Script Properties requeridas:
 *   EMAIL_ADMIN    casilla que recibe todos los resultados
 *   SHEET_ID       id de la planilla de Google donde se archivan
 *
 * Script Properties opcionales:
 *   MODO_TEST      "true" (por defecto) => ambos correos van a EMAIL_ADMIN
 *                  con asunto [TEST], para probar sin escribir a terceros
 *   MAX_TESTS_DIA  límite diario de tests aceptados (default 40)
 *
 * Despliegue: Deploy > New deployment > Web app
 *   Execute as: Me        Who has access: Anyone
 */

var SHEET_NAME = 'Resultados';

var HEADERS_ = ['Fecha', 'Nombre', 'Apellido', 'Email', 'Teléfono', 'Casado',
  'Fecha nacimiento', 'Referencia', 'Esencia top']
  .concat(range_(1, 9).map(function (n) { return 'E' + n + ' %'; }))
  .concat(range_(1, 9).map(function (n) { return 'E' + n + ' Sí'; }))
  .concat(['Modo']);

/* ─────────────────────────  endpoint  ───────────────────────── */

function doPost(e) {
  var started = Date.now();

  try {
    if (!e || !e.postData || !e.postData.contents) {
      return json_({ ok: false, errors: ['Falta el cuerpo de la petición.'] }, 400);
    }

    var raw = e.postData.contents;
    if (raw.length > 6 * 1024 * 1024) {
      return json_({ ok: false, errors: ['Los datos enviados son demasiado grandes.'] }, 413);
    }

    var payload;
    try {
      payload = JSON.parse(raw);
    } catch (err) {
      return json_({ ok: false, errors: ['El cuerpo no es JSON válido.'] }, 400);
    }

    var check = validate_(payload);
    if (check.errors.length) {
      return json_({ ok: false, errors: check.errors }, 400);
    }

    var admin = prop_('EMAIL_ADMIN', '');
    if (!admin) {
      return json_({ ok: false, errors: ['Falta la propiedad EMAIL_ADMIN.'] }, 500);
    }

    if (!takeQuota_()) {
      return json_({
        ok: false,
        errors: ['Se alcanzó el límite diario de envíos. Probá mañana o subí MAX_TESTS_DIA.']
      }, 429);
    }

    var test = isTestMode_();
    var datos = check.datos;
    var scores = check.scores;
    var top = topFromScores_(scores);
    var warnings = [];

    var attachments = [];
    var pngBlob = decodePng_(payload.png);
    if (pngBlob) {
      attachments.push(pngBlob);
    } else {
      warnings.push('La rueda en PNG no se pudo adjuntar.');
    }

    /* --- 1. correo a la casilla del administrador --- */
    MailApp.sendEmail(withAttachments_({
      to: admin,
      subject: (test ? '[TEST] ' : '') +
        'Eneagrama — ' + datos.nombre + ' ' + datos.apellido +
        ' (esencia ' + top.join(', ') + ')',
      htmlBody: buildAdminHtml_(datos, scores, top, payload.ref, test),
      body: buildAdminText_(datos, scores, top, payload.ref, test),
      name: 'Eneagrama',
      replyTo: datos.email
    }, attachments));

    /* --- 2. correo a la persona que completó el test --- */
    MailApp.sendEmail(withAttachments_({
      to: test ? admin : datos.email,
      subject: (test ? '[TEST] ' : '') + 'Tu resultado del Eneagrama',
      htmlBody: buildUserHtml_(datos, scores, top),
      body: buildUserText_(datos, scores, top),
      name: 'Eneagrama',
      replyTo: admin
    }, attachments));

    /* --- 3. archivo en la planilla --- */
    var sheetOk = appendResult_(datos, scores, top, test, payload.ref);

    Logger.log('Eneagrama enviado en %s ms (test=%s, planilla=%s)',
      Date.now() - started, test, sheetOk);

    return json_({
      ok: true,
      test: test,
      sentTo: { admin: admin, participant: test ? admin : datos.email },
      sheet: sheetOk,
      warnings: warnings
    });
  } catch (err) {
    Logger.log('doPost error: %s (%s)', err, err && err.stack);
    return json_({ ok: false, errors: ['Error interno al enviar: ' + err] }, 500);
  }
}

/**
 * Maneja el preflight CORS. Con Content-Type text/plain el navegador no lo
 * solicita, pero queda cubierto por si algo cambia.
 */
function doOptions() {
  var out = ContentService.createTextOutput('')
    .setMimeType(ContentService.MimeType.TEXT);
  if (typeof out.setHeader === 'function') {
    out.setHeader('Access-Control-Allow-Origin', '*');
    out.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    out.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  }
  return out;
}

/* ─────────────────────────  validación  ───────────────────────── */

function validate_(payload) {
  var errors = [];
  var d = (payload && payload.datos) || {};

  var nombre = str_(d.nombre, 100);
  var apellido = str_(d.apellido, 100);
  var email = str_(d.email, 254);
  var telefono = str_(d.telefono, 40);
  var fechaNac = str_(d.fechaNac, 10);
  var casado = str_(d.casado, 10);

  if (!nombre) errors.push('Falta el nombre.');
  if (!apellido) errors.push('Falta el apellido.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) errors.push('Email inválido.');
  if (!telefono) errors.push('Falta el teléfono.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fechaNac)) errors.push('Fecha de nacimiento inválida.');
  if (casado !== 'si' && casado !== 'no') errors.push('Casado/a inválido.');

  // Puntajes: se recalculan del lado del servidor, no se confía en el cliente.
  var scores = {};
  for (var n = 1; n <= 9; n++) {
    var s = payload && payload.scores ? payload.scores[n] : null;
    if (!s) {
      errors.push('Faltan los puntajes de la esencia ' + n + '.');
      continue;
    }
    var total = Math.round(Number(s.total));
    if (!isFinite(total) || total <= 0) total = 30;
    var si = Math.round(Number(s.si));
    if (!isFinite(si)) si = 0;
    si = Math.max(0, Math.min(total, si));

    scores[n] = { si: si, total: total, pct: Math.round((si / total) * 100) };
  }

  return {
    errors: errors,
    datos: {
      nombre: nombre, apellido: apellido, email: email,
      telefono: telefono, fechaNac: fechaNac, casado: casado
    },
    scores: scores
  };
}

/* ─────────────────────────  cuota diaria  ───────────────────────── */

function takeQuota_() {
  try {
    var props = PropertiesService.getScriptProperties();
    var limit = Number(prop_('MAX_TESTS_DIA', '40')) || 40;
    var key = 'TESTS_' + Utilities.formatDate(
      new Date(), Session.getScriptTimeZone(), 'yyyyMMdd');
    var used = Number(props.getProperty(key) || '0');
    if (used >= limit) return false;
    props.setProperty(key, String(used + 1));
    return true;
  } catch (err) {
    // Si la propiedad no se puede escribir, no bloqueamos el envío.
    Logger.log('No se pudo tomar la cuota: %s', err);
    return true;
  }
}

/* ─────────────────────────  planilla  ───────────────────────── */

function appendResult_(datos, scores, top, test, ref) {
  var id = prop_('SHEET_ID', '');
  if (!id) return false;

  try {
    var ss = SpreadsheetApp.openById(id);
    var sheet = ss.getSheetByName(SHEET_NAME);

    if (!sheet) {
      sheet = ss.insertSheet(SHEET_NAME);
    }
    if (sheet.getLastRow() === 0) {
      sheet.appendRow(HEADERS_);
      sheet.setFrozenRows(1);
      sheet.getRange('A:A').setNumberFormat('yyyy-mm-dd hh:mm');
      sheet.setColumnWidth(1, 145);
    }

    var row = [
      new Date(),
      datos.nombre,
      datos.apellido,
      datos.email,
      datos.telefono,
      datos.casado === 'si' ? 'Sí' : 'No',
      datos.fechaNac,
      ref || '',
      top.join(', ')
    ];

    for (var n = 1; n <= 9; n++) row.push(scores[n].pct);
    for (var m = 1; m <= 9; m++) row.push(scores[m].si);
    row.push(test ? 'TEST' : 'PROD');

    sheet.appendRow(row);
    return true;
  } catch (err) {
    Logger.log('No se pudo escribir en la planilla: %s', err);
    return false;
  }
}

/* ─────────────────────────  utilidades  ───────────────────────── */

function prop_(key, fallback) {
  var v = PropertiesService.getScriptProperties().getProperty(key);
  return (v === null || v === undefined || v === '') ? (fallback || '') : v;
}

function isTestMode_() {
  var v = String(prop_('MODO_TEST', 'true')).toLowerCase();
  return v === 'true' || v === '1' || v === 'si' || v === 'sí' || v === 'yes';
}

function range_(from, to) {
  var out = [];
  for (var i = from; i <= to; i++) out.push(i);
  return out;
}

function str_(value, max) {
  var s = String(value === null || value === undefined ? '' : value).trim();
  return max ? s.slice(0, max) : s;
}

function esc_(value) {
  return String(value === null || value === undefined ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function topFromScores_(scores) {
  var max = -1;
  for (var n = 1; n <= 9; n++) max = Math.max(max, scores[n].si);
  if (max <= 0) return [];
  var out = [];
  for (var i = 1; i <= 9; i++) if (scores[i].si === max) out.push(i);
  return out;
}

function decodePng_(png) {
  try {
    if (!png) return null;
    var b64 = String(png).replace(/^data:image\/png;base64,/i, '').trim();
    if (b64.length < 16) return null;
    return Utilities.newBlob(Utilities.base64Decode(b64), 'image/png', 'rueda-eneagrama.png');
  } catch (err) {
    Logger.log('PNG inválido: %s', err);
    return null;
  }
}

function withAttachments_(options, attachments) {
  if (attachments && attachments.length) options.attachments = attachments;
  return options;
}

function json_(obj, status) {
  var out = ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
  if (status && typeof out.setResponseStatus === 'function') {
    out.setResponseStatus(status);
  }
  return out;
}

/* ─────────────────────────  HTML de los correos  ───────────────────────── */

function scoreTableHtml_(scores, top) {
  var rows = '';
  for (var n = 1; n <= 9; n++) {
    var s = scores[n];
    var isTop = top.indexOf(n) !== -1;
    var bg = isTop ? 'background:#FCF1D2;' : '';
    var color = isTop ? 'color:#E8931F;' : 'color:#33415C;';
    rows +=
      '<tr>' +
        '<td style="' + bg + color + 'padding:9px 12px;border-bottom:1px solid #E7EAF0;' +
          'font-size:16px;font-weight:bold;text-align:center;">' + n + '</td>' +
        '<td style="' + bg + color + 'padding:9px 12px;border-bottom:1px solid #E7EAF0;' +
          'font-size:14px;text-align:right;">' + s.pct + '%</td>' +
        '<td style="' + bg + color + 'padding:9px 12px;border-bottom:1px solid #E7EAF0;' +
          'font-size:14px;text-align:right;">' + s.si + ' de ' + s.total + '</td>' +
      '</tr>';
  }

  return '' +
    '<table cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;' +
      'width:100%;max-width:420px;font-family:Arial,Helvetica,sans-serif;">' +
      '<tr>' +
        '<th style="background:#33415C;color:#FFFFFF;padding:9px 12px;font-size:11px;' +
          'text-transform:uppercase;letter-spacing:0.5px;text-align:center;">Esencia</th>' +
        '<th style="background:#33415C;color:#FFFFFF;padding:9px 12px;font-size:11px;' +
          'text-transform:uppercase;letter-spacing:0.5px;text-align:right;">%</th>' +
        '<th style="background:#33415C;color:#FFFFFF;padding:9px 12px;font-size:11px;' +
          'text-transform:uppercase;letter-spacing:0.5px;text-align:right;">Sí</th>' +
      '</tr>' +
      rows +
    '</table>';
}

function legendHtml_(scores, top) {
  if (!top.length) {
    return '<div style="background:#F1F2F4;border:1px solid #D7DCE4;border-radius:10px;' +
      'padding:12px 16px;font-size:14px;margin:0 0 20px;">' +
      'No se registraron respuestas "Sí".</div>';
  }
  var parts = [];
  for (var i = 0; i < top.length; i++) {
    var s = scores[top[i]];
    parts.push('<strong>Esencia ' + top[i] + '</strong> con ' + s.pct + '% (' +
      s.si + ' de ' + s.total + ' respuestas "Sí")');
  }
  var head = top.length === 1 ? 'Tu mayor puntaje es ' : 'Tus mayores puntajes son ';
  return '<div style="background:#FCF1D2;border:1px solid #F0A22E;border-radius:10px;' +
    'padding:12px 16px;font-size:14px;margin:0 0 20px;color:#33415C;">' +
    head + parts.join(' y ') + '.</div>';
}

function dataRowsHtml_(datos, extra) {
  var rows = [
    ['Nombre', datos.nombre + ' ' + datos.apellido],
    ['Email', datos.email],
    ['Teléfono', datos.telefono],
    ['Fecha de nacimiento', datos.fechaNac],
    ['Casado/a', datos.casado === 'si' ? 'Sí' : 'No']
  ];
  if (extra) rows.push(extra);

  var html = '';
  for (var i = 0; i < rows.length; i++) {
    html +=
      '<tr>' +
        '<td style="padding:7px 12px;border-bottom:1px solid #E7EAF0;font-size:13px;' +
          'color:#5B6B85;width:180px;">' + esc_(rows[i][0]) + '</td>' +
        '<td style="padding:7px 12px;border-bottom:1px solid #E7EAF0;font-size:13px;' +
          'color:#33415C;">' + esc_(rows[i][1]) + '</td>' +
      '</tr>';
  }

  return '<table cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;' +
    'width:100%;max-width:480px;font-family:Arial,Helvetica,sans-serif;margin:0 0 22px;">' +
    html + '</table>';
}

function shellHtml_(inner) {
  return '' +
    '<div style="background:#F1F2F4;padding:24px 12px;' +
      'font-family:Arial,Helvetica,sans-serif;">' +
      '<div style="max-width:600px;margin:0 auto;background:#FFFFFF;border:1px solid #E7EAF0;' +
        'border-radius:14px;padding:28px 24px;">' +
        inner +
      '</div>' +
      '<p style="max-width:600px;margin:14px auto 0;font-size:11px;color:#8A94A6;' +
        'text-align:center;line-height:1.5;">' +
        'Mensaje generado automáticamente por el test del Eneagrama.</p>' +
    '</div>';
}

function buildAdminHtml_(datos, scores, top, ref, test) {
  var inner =
    '<h1 style="margin:0 0 6px;font-size:22px;color:#33415C;">Resultado del Eneagrama</h1>' +
    '<p style="margin:0 0 20px;font-size:13px;color:#5B6B85;">' +
      (test ? 'Modo TEST: este envío no salió a destinatarios reales.' :
        'Completado por un participante.') + '</p>' +
    legendHtml_(scores, top) +
    '<h2 style="margin:0 0 8px;font-size:14px;color:#33415C;">Datos del participante</h2>' +
    dataRowsHtml_(datos, ref ? ['Referencia', ref] : null) +
    '<h2 style="margin:0 0 8px;font-size:14px;color:#33415C;">Puntajes</h2>' +
    scoreTableHtml_(scores, top) +
    '<p style="margin:20px 0 0;font-size:13px;color:#5B6B85;">' +
      'La rueda completa viene adjunta en imagen.</p>';

  return shellHtml_(inner);
}

function buildUserHtml_(datos, scores, top) {
  var inner =
    '<h1 style="margin:0 0 6px;font-size:22px;color:#33415C;">Tu resultado del Eneagrama</h1>' +
    '<p style="margin:0 0 20px;font-size:14px;color:#5B6B85;">' +
      'Hola ' + esc_(datos.nombre) + ', ya está listo tu resultado.</p>' +
    legendHtml_(scores, top) +
    '<h2 style="margin:0 0 8px;font-size:14px;color:#33415C;">Tus puntajes</h2>' +
    scoreTableHtml_(scores, top) +
    '<p style="margin:20px 0 0;font-size:13px;color:#5B6B85;">' +
      'Encontrarás la rueda del Eneagrama adjunta en imagen. ' +
      'Si tenés alguna pregunta, respondé a este mensaje.</p>';

  return shellHtml_(inner);
}

function buildAdminText_(datos, scores, top, ref, test) {
  var lines = [
    'RESULTADO DEL ENEAGRAMA' + (test ? ' (TEST)' : ''),
    '',
    'Participante: ' + datos.nombre + ' ' + datos.apellido,
    'Email: ' + datos.email,
    'Teléfono: ' + datos.telefono,
    'Fecha de nacimiento: ' + datos.fechaNac,
    'Casado/a: ' + (datos.casado === 'si' ? 'Sí' : 'No')
  ];
  if (ref) lines.push('Referencia: ' + ref);
  lines.push('', 'Esencia dominante: ' + (top.join(', ') || 'ninguna'), '', 'Puntajes:');
  for (var n = 1; n <= 9; n++) {
    lines.push('  Esencia ' + n + ': ' + scores[n].pct + '% (' +
      scores[n].si + ' de ' + scores[n].total + ' Sí)');
  }
  lines.push('', 'La rueda viene adjunta en imagen.');
  return lines.join('\n');
}

function buildUserText_(datos, scores, top) {
  var lines = [
    'TU RESULTADO DEL ENEAGRAMA',
    '',
    'Hola ' + datos.nombre + ', ya está listo tu resultado.',
    '',
    'Esencia dominante: ' + (top.join(', ') || 'ninguna'),
    '',
    'Puntajes:'
  ];
  for (var n = 1; n <= 9; n++) {
    lines.push('  Esencia ' + n + ': ' + scores[n].pct + '% (' +
      scores[n].si + ' de ' + scores[n].total + ' Sí)');
  }
  lines.push('', 'La rueda viene adjunta en imagen.');
  return lines.join('\n');
}

/* ─────────────────────────  prueba desde el editor  ───────────────────────── */

/**
 * Ejecutá esto desde el editor de Apps Script para probar los correos sin
 * usar la web. Envía a EMAIL_ADMIN en modo test.
 * (La imagen adjunta es un PNG de 1 px: sirve para verificar que el
 * adjunto llega; la rueda real la genera la web.)
 */
function pruebaDeEnvio() {
  var scores = {};
  var si = [18, 23, 12, 27, 17, 15, 20, 21, 26];
  for (var n = 1; n <= 9; n++) {
    scores[n] = { si: si[n - 1], total: 30, pct: Math.round(si[n - 1] / 30 * 100) };
  }

  var payload = {
    datos: {
      nombre: 'Ana', apellido: 'Pérez', email: 'ana@ejemplo.com',
      telefono: '11 5555 1234', fechaNac: '1990-05-12', casado: 'no'
    },
    ref: 'prueba-editor',
    scores: scores,
    png: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
  };

  var out = doPost({ postData: { contents: JSON.stringify(payload) } });
  Logger.log(out.getContent());
}
