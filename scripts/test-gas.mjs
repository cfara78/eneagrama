// Ejecuta gas/Code.gs tal cual, con los servicios de Google simulados.
// Sirve para validar la lógica de doPost sin necesidad de desplegar en Apps Script.
// Uso: npm run test:gas
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const code = readFileSync(join(__dirname, '..', 'gas', 'Code.gs'), 'utf8');

/* ───────────────  dobles de los servicios de Apps Script  ─────────────── */

function makeEnv({ props = {}, sheetRows = [] } = {}) {
  const sent = [];
  const logs = [];

  const PropertiesService = {
    getScriptProperties: () => ({
      getProperty: (k) => (k in props ? props[k] : null),
      setProperty: (k, v) => { props[k] = String(v); }
    })
  };

  const MailApp = {
    sendEmail: (opts) => { sent.push(opts); }
  };

  const ContentService = {
    MimeType: { JSON: 'application/json', TEXT: 'text/plain' },
    createTextOutput: (content) => {
      const out = {
        content,
        mime: null,
        status: 200,
        setMimeType(m) { out.mime = m; return out; },
        setResponseStatus(s) { out.status = s; return out; },
        setHeader() { return out; },
        getContent: () => out.content
      };
      return out;
    }
  };

  const Utilities = {
    base64Decode: (b64) => Buffer.from(b64, 'base64'),
    newBlob: (bytes, contentType, name) => ({ bytes, contentType, name }),
    formatDate: (date) => {
      const p = (n) => String(n).padStart(2, '0');
      return `${date.getFullYear()}${p(date.getMonth() + 1)}${p(date.getDate())}`;
    }
  };

  const Session = { getScriptTimeZone: () => 'America/Argentina/Buenos_Aires' };

  const Logger = { log: (...args) => logs.push(args.map(String).join(' ')) };

  const sheet = {
    rows: sheetRows,
    frozen: 0,
    formats: [],
    getLastRow: () => sheet.rows.length,
    appendRow: (row) => { sheet.rows.push(row); },
    setFrozenRows: (n) => { sheet.frozen = n; },
    getRange: () => ({ setNumberFormat: (f) => sheet.formats.push(f) }),
    setColumnWidth: () => {}
  };

  const SpreadsheetApp = {
    openById: () => ({
      getSheetByName: (name) => (name === 'Resultados' ? sheet : null),
      insertSheet: () => sheet
    })
  };

  const factory = new Function(
    'PropertiesService', 'MailApp', 'ContentService', 'Utilities',
    'Session', 'Logger', 'SpreadsheetApp',
    `${code}\nreturn { doPost, doOptions, pruebaDeEnvio, HEADERS_, validate_, topFromScores_ };`
  );

  const api = factory(
    PropertiesService, MailApp, ContentService, Utilities,
    Session, Logger, SpreadsheetApp
  );

  return { api, sent, logs, sheet, props };
}

/* ───────────────  fixtures  ─────────────── */

const PNG_1PX =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

function goodPayload(overrides = {}) {
  const si = [18, 23, 12, 27, 17, 15, 20, 21, 26];
  const scores = {};
  for (let n = 1; n <= 9; n++) {
    scores[n] = { si: si[n - 1], total: 30, pct: 999 }; // pct a propósito malo
  }
  return {
    datos: {
      nombre: 'Ana', apellido: 'Pérez', email: 'ana@ejemplo.com',
      telefono: '11 5555 1234', fechaNac: '1990-05-12', casado: 'no'
    },
    ref: 'link-de-prueba',
    scores,
    png: PNG_1PX,
    ...overrides
  };
}

const post = (api, payload) =>
  JSON.parse(api.doPost({ postData: { contents: JSON.stringify(payload) } }).getContent());

const fails = [];
const ok = (cond, msg) => {
  console.log(`${cond ? '  ok ' : 'FAIL '} ${msg}`);
  if (!cond) fails.push(msg);
};

/* ───────────────  casos  ─────────────── */

console.log('\n— envío válido (MODO_TEST=true) —');
{
  const env = makeEnv({ props: { EMAIL_ADMIN: 'crhisfara@gmail.com', SHEET_ID: 'abc', MODO_TEST: 'true' } });
  const res = post(env.api, goodPayload());

  ok(res.ok === true, `responde ok:true (recibido ${JSON.stringify(res)})`);
  ok(res.test === true, 'detecta modo test');
  ok(res.sentTo.participant === 'crhisfara@gmail.com', 'en test, el participante recibe en EMAIL_ADMIN');
  ok(res.sentTo.admin === 'crhisfara@gmail.com', 'el admin recibe en EMAIL_ADMIN');
  ok(env.sent.length === 2, `envía 2 correos (hay ${env.sent.length})`);

  const [admin, user] = env.sent;
  ok(admin.to === 'crhisfara@gmail.com', 'correo 1 dirigido al admin');
  ok(admin.subject.startsWith('[TEST] '), `asunto de prueba: "${admin.subject}"`);
  ok(admin.subject.includes('Ana Pérez'), 'asunto incluye nombre y apellido');
  ok(user.to === 'crhisfara@gmail.com', 'correo 2 en test va al admin');
  ok(user.subject.includes('Tu resultado'), `asunto al participante: "${user.subject}"`);
  ok(admin.htmlBody.includes('<table'), 'el correo trae HTML con tabla');
  ok(admin.htmlBody.includes('27 de 30'), 'la tabla muestra "27 de 30"');
  ok(admin.htmlBody.includes('90%'), 'la tabla muestra el porcentaje');
  ok(Array.isArray(admin.attachments) && admin.attachments.length === 1, 'adjunta la rueda PNG');
  ok(admin.attachments[0].contentType === 'image/png', 'el adjunto es image/png');
  ok(admin.attachments[0].name === 'rueda-eneagrama.png', 'el adjunto tiene nombre');
  ok(admin.replyTo === 'ana@ejemplo.com', 'admin puede responderle al participante');
  ok(user.replyTo === 'crhisfara@gmail.com', 'el participante puede responderle al admin');
  ok(admin.body.includes('Esencia 4'), 'texto plano incluye la esencia dominante');

  // El pct se recalcula del lado del servidor (venía 999 a propósito).
  ok(admin.htmlBody.includes('<td style="background:#FCF1D2;color:#E8931F;') === false ||
     admin.htmlBody.includes('90%'), 'el porcentaje se recalcula (999 -> 90%)');
  ok(!admin.htmlBody.includes('999'), 'no se filtra el pct del cliente');

  ok(res.sheet === true, 'escribe en la planilla');
  ok(env.sheet.rows.length === 2, `cabecera + 1 fila (hay ${env.sheet.rows.length})`);
  ok(env.sheet.rows[1].length === env.api.HEADERS_.length,
    `la fila tiene ${env.sheet.rows[1].length} columnas = ${env.api.HEADERS_.length} cabeceras`);
  ok(env.sheet.rows[1][1] === 'Ana' && env.sheet.rows[1][3] === 'ana@ejemplo.com',
    'la fila guarda nombre y email');
  ok(env.sheet.rows[1][8] === '4', 'la fila guarda la esencia dominante');
  // Fila: 9 fijas (0-8) + E1..E9 % (9-17) + E1..E9 Sí (18-26) + Modo (27)
  ok(env.sheet.rows[1][12] === 90, `columna E4 % = 90 (sale ${env.sheet.rows[1][12]})`);
  ok(env.sheet.rows[1][21] === 27, `columna E4 Sí = 27 (sale ${env.sheet.rows[1][21]})`);
  ok(env.sheet.rows[1][27] === 'TEST', 'la fila marca modo TEST');
}

console.log('\n— MODO_TEST=false (envío real) —');
{
  const env = makeEnv({ props: { EMAIL_ADMIN: 'crhisfara@gmail.com', SHEET_ID: 'abc', MODO_TEST: 'false' } });
  const res = post(env.api, goodPayload());

  ok(res.test === false, 'sale del modo test');
  ok(env.sent[0].subject.startsWith('Eneagrama — '), `asunto real: "${env.sent[0].subject}"`);
  ok(env.sent[1].to === 'ana@ejemplo.com', 'el participante recibe en su propio email');
  ok(!env.sent[1].subject.startsWith('[TEST]'), 'sin prefijo de prueba');
  ok(env.sheet.rows[1][27] === 'PROD', 'la fila marca modo PROD');
}

console.log('\n— sin SHEET_ID (la planilla es opcional) —');
{
  const env = makeEnv({ props: { EMAIL_ADMIN: 'crhisfara@gmail.com', MODO_TEST: 'true' } });
  const res = post(env.api, goodPayload());
  ok(res.ok === true, 'el envío no falla sin planilla');
  ok(res.sheet === false, 'reporta que no archivó');
  ok(env.sent.length === 2, 'igual envía los 2 correos');
}

console.log('\n— validaciones —');
{
  const base = { EMAIL_ADMIN: 'a@b.com', MODO_TEST: 'true' };

  const noNombre = makeEnv({ props: base });
  const r1 = post(noNombre.api, goodPayload({ datos: { ...goodPayload().datos, nombre: '' } }));
  ok(r1.ok === false && r1.errors.some((e) => e.includes('nombre')), `falta nombre -> ${r1.errors}`);
  ok(noNombre.sent.length === 0, 'no envía nada si la validación falla');

  const malEmail = makeEnv({ props: base });
  const r2 = post(malEmail.api, goodPayload({ datos: { ...goodPayload().datos, email: 'no-es-email' } }));
  ok(r2.ok === false && r2.errors.some((e) => e.includes('Email')), `email inválido -> ${r2.errors}`);

  const sinScores = makeEnv({ props: base });
  const p3 = goodPayload();
  delete p3.scores[7];
  const r3 = post(sinScores.api, p3);
  ok(r3.ok === false && r3.errors.some((e) => e.includes('esencia 7')), `faltan puntajes -> ${r3.errors}`);

  const casadoMal = makeEnv({ props: base });
  const r4 = post(casadoMal.api, goodPayload({ datos: { ...goodPayload().datos, casado: 'tal vez' } }));
  ok(r4.ok === false && r4.errors.some((e) => e.includes('Casado')), `casado inválido -> ${r4.errors}`);

  const fechaMal = makeEnv({ props: base });
  const r5 = post(fechaMal.api, goodPayload({ datos: { ...goodPayload().datos, fechaNac: '12/05/1990' } }));
  ok(r5.ok === false && r5.errors.some((e) => e.includes('nacimiento')), `fecha inválida -> ${r5.errors}`);

  const jsonMal = makeEnv({ props: base });
  const r6 = JSON.parse(jsonMal.api.doPost({ postData: { contents: 'esto no es json' } }).getContent());
  ok(r6.ok === false && r6.errors.some((e) => e.includes('JSON')), `json roto -> ${r6.errors}`);

  const vacio = makeEnv({ props: base });
  const r7 = JSON.parse(vacio.api.doPost(null).getContent());
  ok(r7.ok === false, 'sin cuerpo responde error');
}

console.log('\n— casos borde —');
{
  // Sin EMAIL_ADMIN no se puede enviar.
  const sinAdmin = makeEnv({ props: { MODO_TEST: 'true' } });
  const r = post(sinAdmin.api, goodPayload());
  ok(r.ok === false && r.errors.some((e) => e.includes('EMAIL_ADMIN')), `falta EMAIL_ADMIN -> ${r.errors}`);
  ok(sinAdmin.sent.length === 0, 'no envía sin admin');

  // PNG inválido: se avisa pero el correo sale igual.
  const pngMal = makeEnv({ props: { EMAIL_ADMIN: 'a@b.com', MODO_TEST: 'true' } });
  const r2 = post(pngMal.api, goodPayload({ png: 'xxxx' }));
  ok(r2.ok === true, 'el envío no falla con PNG inválido');
  ok(r2.warnings.length === 1 && r2.warnings[0].includes('PNG'), `avisa del PNG -> ${r2.warnings}`);
  ok(pngMal.sent[0].attachments === undefined, 'no adjunta nada si el PNG falla');

  // Sin PNG también funciona.
  const sinPng = makeEnv({ props: { EMAIL_ADMIN: 'a@b.com', MODO_TEST: 'true' } });
  const p3 = goodPayload();
  delete p3.png;
  const r3 = post(sinPng.api, p3);
  ok(r3.ok === true && sinPng.sent.length === 2, 'envía sin PNG');

  // Los puntajes se recortan al rango válido.
  const rango = makeEnv({ props: { EMAIL_ADMIN: 'a@b.com', MODO_TEST: 'true' } });
  const p4 = goodPayload();
  p4.scores[4] = { si: 999, total: 30, pct: 0 };
  p4.scores[5] = { si: -5, total: 30, pct: 0 };
  post(rango.api, p4);
  const body = rango.sent[0].htmlBody;
  ok(body.includes('30 de 30'), 'si=999 se recorta a 30');
  ok(body.includes('0 de 30'), 'si=-5 se recorta a 0');

  // Escapado de HTML en los datos del participante.
  const inyect = makeEnv({ props: { EMAIL_ADMIN: 'a@b.com', MODO_TEST: 'true' } });
  post(inyect.api, goodPayload({
    datos: { ...goodPayload().datos, nombre: '<script>alert(1)</script>' }
  }));
  ok(!inyect.sent[0].htmlBody.includes('<script>'), 'escapa el HTML del nombre');
  ok(inyect.sent[0].htmlBody.includes('&lt;script&gt;'), 'el HTML queda escapado');

  // Cuota diaria.
  const cuota = makeEnv({ props: { EMAIL_ADMIN: 'a@b.com', MODO_TEST: 'true', MAX_TESTS_DIA: '2' } });
  post(cuota.api, goodPayload());
  post(cuota.api, goodPayload());
  const rCuota = post(cuota.api, goodPayload());
  ok(rCuota.ok === false && rCuota.errors[0].includes('límite diario'), 'respeta MAX_TESTS_DIA');
  // Cada test envía 2 correos, así que 3 intentos con cuota 2 = 4 correos.
  ok(cuota.sent.length === 4, `no envía de más al agotar la cuota (hay ${cuota.sent.length} correos)`);

  // El empate resalta todas las esencias empatadas.
  const empate = makeEnv({ props: { EMAIL_ADMIN: 'a@b.com', MODO_TEST: 'true' } });
  const p5 = goodPayload();
  for (let n = 1; n <= 9; n++) p5.scores[n] = { si: 10, total: 30, pct: 0 };
  const r5 = post(empate.api, p5);
  ok(r5.ok === true, 'acepta empate general');
  const legend = (empate.sent[0].htmlBody.split('Tus mayores puntajes son')[1] || '');
  const mencionadas = [1, 2, 3, 4, 5, 6, 7, 8, 9].filter((n) => legend.includes(`Esencia ${n}`));
  ok(mencionadas.length === 9, `con empate general la leyenda nombra las 9 (sale ${mencionadas.length})`);

  // El endpoint no revela detalles internos en errores.
  const errs = makeEnv({ props: { EMAIL_ADMIN: 'a@b.com', MODO_TEST: 'true' } });
  const spy = errs.api.doPost({ postData: { contents: '{"datos":{},"scores":{}}' } });
  const parsed = JSON.parse(spy.getContent());
  ok(parsed.ok === false && !JSON.stringify(parsed).includes('at '), 'los errores no filtran stack traces');
}

if (fails.length) {
  console.error(`\n${fails.length} verificación(es) fallaron.`);
  process.exit(1);
}
console.log('\nGAS OK: doPost validado con servicios simulados.');
