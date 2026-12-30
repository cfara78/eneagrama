// Test de integración: verifica que el front le envía el resultado al
// endpoint (mock que emula Apps Script con su 302) y que la UI refleja el estado.
//
// Requisitos (dos terminales):
//   1) node scripts/mock-gas.mjs
//   2) VITE_GAS_URL=http://localhost:8787/exec npm run dev
//   3) node scripts/e2e-send.mjs
import puppeteer from 'puppeteer-core';

const MOCK = process.env.MOCK_URL || 'http://localhost:8787';
const BASE = process.env.BASE_URL || 'http://localhost:5173/';

const fails = [];
const ok = (cond, msg) => {
  console.log(`${cond ? '  ok ' : 'FAIL '} ${msg}`);
  if (!cond) fails.push(msg);
};

// 1. ¿El front está construido con la URL del mock?
// En dev, Vite transforma import.meta.env al servir /src/config.js.
const configSrc = await fetch(new URL('src/config.js', BASE)).then((r) => r.text());
const expected = MOCK.replace(/^https?:\/\//, '');
ok(configSrc.includes(expected),
  `el front tiene VITE_GAS_URL apuntando al mock (buscando "${expected}")`);

const browser = await puppeteer.launch({
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  headless: 'new',
  args: ['--no-sandbox', '--disable-gpu']
});

try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1100, height: 900 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

  await page.goto(`${BASE}?ref=integracion`, { waitUntil: 'networkidle0' });

  // Estado inicial: sin mail configurado no debería intentar nada.
  await page.evaluate(() => sessionStorage.clear());
  await page.goto(BASE, { waitUntil: 'networkidle0' });

  // ── Formulario ──
  await page.type('#f-nombre', 'Ana');
  await page.type('#f-apellido', 'Pérez');
  await page.type('#f-email', 'ana@ejemplo.com');
  await page.type('#f-telefono', '11 5555 1234');
  await page.$eval('#f-fechaNac', (n) => { n.value = '1990-05-12'; });
  await page.$eval('input[name="casado"][value="no"]', (n) => { n.checked = true; });
  await page.click('#f-consent');
  await page.click('button[type="submit"]');
  await page.waitForSelector('.question');

  // ── 9 bloques respondiendo todo ──
  for (let block = 0; block < 9; block++) {
    await page.waitForSelector('.question');
    const questions = await page.$$('.question');
    for (let i = 0; i < questions.length; i++) {
      const value = block === 8 && i % 3 === 0 ? null : (i % 2 === 0 ? 'si' : 'no');
      if (!value) continue;
      const span = await questions[i].$( `.option.${value} span` );
      if (span) await span.click();
    }
    if (block < 8) {
      await page.click('.quiz-nav .btn.primary');
      await page.waitForFunction(
        (b) => document.querySelector('.tag').textContent.includes(`Bloque ${b}`), {}, block + 2
      );
    }
  }

  page.once('dialog', (d) => d.accept());
  await page.click('.quiz-nav .btn.primary');
  await page.waitForSelector('.wheel-wrap svg');

  // ── El envío arranca solo al mostrar el resultado ──
  await page.waitForSelector('.mail-status', { timeout: 5000 });
  const firstState = await page.$eval('.mail-status', (n) => n.className);
  ok(/sending|pending|ok/.test(firstState), `el envío se dispara solo (estado: "${firstState}")`);

  // ── Espera a que termine ──
  await page.waitForFunction(
    () => {
      const n = document.querySelector('.mail-status');
      return n && (n.classList.contains('ok') || n.classList.contains('error'));
    },
    { timeout: 30000 }
  );

  const finalClass = await page.$eval('.mail-status', (n) => n.className);
  const finalText = await page.$eval('.mail-status', (n) => n.textContent.trim());
  ok(finalClass.includes('ok'), `estado final OK: "${finalText}"`);
  // En modo test ambos correos van al admin (no se escribe al participante real),
  // así que el detalle muestra la casilla del admin.
  ok(finalText.includes('crhisfara@gmail.com'), 'muestra a dónde se envió');
  ok(finalText.includes('modo test'), 'indica que fue modo test');

  // El email del participante sí debe viajar en el payload hacia Apps Script.
  const received = await fetch(`${MOCK}/count`).then((r) => r.json());
  const last = received.sent[received.sent.length - 1];
  ok(last.datos.email === 'ana@ejemplo.com', `el payload lleva el email del participante (${last.datos.email})`);
  ok(last.datos.nombre === 'Ana' && last.datos.apellido === 'Pérez', 'el payload lleva nombre y apellido');
  ok(Array.isArray(last.top) && last.top.length >= 1, `el payload lleva la esencia dominante (${last.top})`);
  ok(last.pngBytes > 100000, `el payload lleva el PNG de la rueda (${last.pngBytes} bytes)`);

  // ── Recarga: NO debe reenviar (evita correos duplicados) ──
  const before = await fetch(`${MOCK}/count`).then((r) => r.json()).catch(() => null);
  await page.reload({ waitUntil: 'networkidle0' });
  await page.waitForSelector('.mail-status', { timeout: 5000 });
  await new Promise((r) => setTimeout(r, 1500));
  const afterReload = await page.$eval('.mail-status', (n) => n.textContent.trim());
  ok(afterReload.includes('enviado'), `tras recarga muestra el estado guardado: "${afterReload}"`);
  ok(!afterReload.includes('Enviando'), 'no reintenta el envío al recargar');

  const count2 = await fetch(`${MOCK}/count`).then((r) => r.json()).catch(() => null);
  if (before && count2) {
    ok(count2.n === before.n, `sin envíos duplicados (${before.n} -> ${count2.n})`);
  }

  // ── Botón de descarga PNG ──
  // Se intercepta el click del <a> para validar el PNG generado, en lugar de
  // depender del gestor de descargas del navegador.
  const pngInfo = await page.evaluate(async () => {
    const original = HTMLAnchorElement.prototype.click;
    let captured = null;
    HTMLAnchorElement.prototype.click = function () {
      captured = { href: this.href, download: this.download };
    };
    try {
      document.querySelector('.actions .btn.primary').click();
      // Espera a que termine de generarse la imagen.
      for (let i = 0; i < 200 && !captured; i++) {
        await new Promise((r) => setTimeout(r, 50));
      }
    } finally {
      HTMLAnchorElement.prototype.click = original;
    }
    if (!captured) return { ok: false, reason: 'no se disparó la descarga' };

    const res = await fetch(captured.href);
    const buf = new Uint8Array(await res.arrayBuffer());
    const isPng = buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
    return {
      ok: true,
      isPng,
      bytes: buf.length,
      filename: captured.download,
      type: captured.href.slice(0, 30)
    };
  });

  ok(pngInfo.ok, `el botón de descarga dispara la generación (${pngInfo.reason || 'ok'})`);
  if (pngInfo.ok) {
    ok(pngInfo.isPng, `el archivo es un PNG válido (${pngInfo.bytes} bytes)`);
    ok(pngInfo.bytes > 20000, `la rueda tiene contenido real (${pngInfo.bytes} bytes)`);
    ok(pngInfo.type.startsWith('data:image/png'), `el data URL es image/png (${pngInfo.type})`);
    ok(/ana-perez.*\.png$/.test(pngInfo.filename),
      `nombre de archivo: "${pngInfo.filename}"`);
  }

  ok(errors.length === 0, errors.length ? `errores de consola: ${errors.join(' | ')}` : 'sin errores de consola');

  await page.screenshot({ path: 'e2e-envio.png', fullPage: true });
} finally {
  await browser.close();
}

if (fails.length) {
  console.error(`\n${fails.length} verificación(es) fallaron.`);
  process.exit(1);
}
console.log('\nINTEGRACIÓN OK: el front envía el resultado y la UI refleja el estado.');
