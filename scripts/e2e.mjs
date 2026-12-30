// Test end-to-end contra la app real (dev server en :5173).
// Cubre: validación del formulario → 9 bloques → resultado con la rueda.
// Uso: npm run dev (en otra terminal) && npm run e2e
import puppeteer from 'puppeteer-core';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const fails = [];
const ok = (cond, msg) => {
  console.log(`${cond ? '  ok ' : 'FAIL '} ${msg}`);
  if (!cond) fails.push(msg);
};

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: 'new',
  args: ['--no-sandbox', '--disable-gpu']
});

try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1100, height: 900 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

  // ---------- 1. Formulario ----------
  await page.goto(BASE, { waitUntil: 'networkidle0' });
  ok(await page.$('input[name="nombre"]') !== null, 'formulario visible');

  // Envío vacío -> debe mostrar errores y NO avanzar.
  await page.click('button[type="submit"]');
  await page.waitForFunction(() => !document.getElementById('err-nombre').hidden);
  ok(true, 'valida campos obligatorios vacíos');
  ok((await page.$$('.question')).length === 0, 'no avanza con el formulario vacío');

  // Email inválido.
  await page.type('#f-nombre', 'Ana');
  await page.type('#f-apellido', 'Pérez');
  await page.type('#f-email', 'no-es-un-email');
  await page.type('#f-telefono', '11 5555 1234');
  // input[type=date]: se setea el valor directamente (no admite typeo libre).
  await page.$eval('#f-fechaNac', (n) => { n.value = '1990-05-12'; });
  // El radio está visualmente oculto, se marca por API.
  await page.$eval('input[name="casado"][value="no"]', (n) => { n.checked = true; });
  await page.click('#f-consent');
  await page.click('button[type="submit"]');
  await page.waitForFunction(() => !document.getElementById('err-email').hidden);
  ok(true, 'rechaza email inválido');

  // Corrige el email y envía.
  await page.$eval('#f-email', (n) => { n.value = ''; });
  await page.type('#f-email', 'ana@ejemplo.com');
  await page.click('button[type="submit"]');
  await page.waitForSelector('.question', { timeout: 5000 });
  ok(true, 'avanza al primer bloque tras validar');

  // ---------- 2. Los 9 bloques ----------
  const totalBlocks = 9;
  const answeredByBlock = [];

  for (let block = 0; block < totalBlocks; block++) {
    await page.waitForSelector('.question');
    const questions = await page.$$('.question');
    ok(questions.length === 30, `bloque ${block + 1}: 30 preguntas (hay ${questions.length})`);

    // Mezcla: las 30 preguntas del bloque deben venir de esencias distintas.
    const essences = await page.$$eval('.question', (nodes) =>
      nodes.map((n) => n.dataset.id.slice(1, 2))
    );
    ok(new Set(essences).size > 1, `bloque ${block + 1}: preguntas mezcladas (${new Set(essences).size} esencias distintas)`);

    // Responder: alterna Sí/No para dejar algunas sin marcar en el último bloque.
    // Nota: ElementHandle.click() NO acepta selector, hay que resolver el hijo primero.
    for (let i = 0; i < questions.length; i++) {
      const value = block === totalBlocks - 1 && i % 3 === 0 ? null : (i % 2 === 0 ? 'si' : 'no');
      if (!value) continue;
      const span = await questions[i].$( `.option.${value} span` );
      if (!span) { fails.push(`bloque ${block + 1} pregunta ${i + 1}: sin botón ${value}`); continue; }
      await span.click();
    }

    const answeredText = await page.$eval('.answered', (n) => n.textContent);
    answeredByBlock.push(answeredText);

    if (block === 0) {
      // Comprobar que el progreso se actualiza en pantalla.
      ok(answeredText === '30 de 270 respondidas', `progreso del bloque 1: "${answeredText}"`);
      // Guardamos el orden de preguntas antes de recargar.
      const orderBefore = await page.$$eval('.question', (ns) => ns.map((n) => n.dataset.id).join(','));
      // Recargar: debe conservar el orden y las respuestas (sessionStorage).
      await page.reload({ waitUntil: 'networkidle0' });
      await page.waitForSelector('.question');
      const after = await page.$eval('.answered', (n) => n.textContent);
      ok(after === answeredText, `autoguardado tras recarga: "${after}"`);
      const orderAfter = await page.$$eval('.question', (ns) => ns.map((n) => n.dataset.id).join(','));
      ok(orderBefore === orderAfter, 'el orden de preguntas se mantiene tras recargar');
      // Re-responder lo que faltó tras la recarga (el DOM se re-renderizó).
      const q0 = await page.$$('.question');
      for (let i = 0; i < q0.length; i++) {
        const value = i % 2 === 0 ? 'si' : 'no';
        const already = await q0[i].evaluate(
          (n, v) => n.querySelector(`.option.${v} input`).checked,
          value
        );
        if (already) continue;
        const span = await q0[i].$( `.option.${value} span` );
        if (span) await span.click();
      }
    }

    if (block < totalBlocks - 1) {
      await page.click('.quiz-nav .btn.primary');
      await page.waitForFunction(
        (b) => document.querySelector('.tag').textContent.includes(`Bloque ${b}`),
        {}, block + 2
      );
    }
  }

  const finalCount = await page.$eval('.answered', (n) => n.textContent);
  ok(finalCount === '260 de 270 respondidas', `respuestas finales: "${finalCount}"`);

  // ---------- 3. Resultado ----------
  page.once('dialog', (d) => d.accept());   // confirma con preguntas pendientes
  await page.click('.quiz-nav .btn.primary');
  await page.waitForSelector('.wheel-wrap svg', { timeout: 5000 });
  ok(true, 'muestra el resultado con la rueda');

  // Puede haber empate: se resaltan TODAS las esencias empatadas.
  const highlighted = await page.$$eval('.wheel-wrap svg circle', (cs) =>
    cs.filter((c) => c.getAttribute('fill') === '#FCF1D2').length
  );
  ok(highlighted >= 1, `al menos una esencia destacada (hay ${highlighted})`);

  // 1 anillo + 9 círculos + 1 anillo naranja por esencia destacada.
  const nodes = await page.$$eval('.wheel-wrap svg circle', (cs) => cs.length);
  ok(nodes === 10 + highlighted,
    `rueda: 10 base + ${highlighted} destacados = ${10 + highlighted} (hay ${nodes})`);

  // Las destacadas deben coincidir con las de mayor puntaje del ranking.
  const topRank = await page.$$eval('.ranking tbody tr', (rs) => {
    const best = Number(rs[0].querySelectorAll('.num')[0].textContent.replace('%', ''));
    return rs
      .filter((r) => Number(r.querySelectorAll('.num')[0].textContent.replace('%', '')) === best)
      .map((r) => r.querySelector('.ess-badge').textContent);
  });
  const highlightedNumbers = await page.evaluate(() =>
    [...document.querySelectorAll('.wheel-wrap svg circle')]
      .filter((c) => c.getAttribute('fill') === '#FCF1D2')
      .map((c) => c.closest('g').querySelectorAll('text')[0].textContent)
  );
  ok(highlightedNumbers.length === topRank.length &&
     highlightedNumbers.every((n) => topRank.includes(n)),
    `destaca exactamente las mayores (rueda: [${highlightedNumbers}] ranking: [${topRank}])`);

  // Formato "90% · 27" dentro del círculo.
  const labels = await page.$$eval('.wheel-wrap svg g text', (ts) =>
    ts.map((t) => t.textContent).filter((t) => t.includes('%'))
  );
  ok(labels.length === 9, `9 círculos con puntaje (hay ${labels.length})`);
  ok(labels.every((t) => /^\d{1,3}% · \d{1,2}$/.test(t)), `formato "90% · 27": ${labels[0]}`);

  // Líneas de conexión: triángulo (3) + hexagrama (6) = 9 líneas.
  const lines = await page.$$eval('.wheel-wrap svg line', (ls) => ls.length);
  ok(lines === 9, `9 líneas de conexión (hay ${lines})`);

  // Tabla de ranking: 9 filas ordenadas de mayor a menor.
  const rows = await page.$$eval('.ranking tbody tr', (rs) =>
    rs.map((r) => Number(r.querySelector('.num').textContent.replace('%', '')))
  );
  ok(rows.length === 9, `ranking con 9 esencias (hay ${rows.length})`);
  ok(rows.every((v, i) => i === 0 || rows[i - 1] >= v), `ranking ordenado: ${rows.join(', ')}`);

  // Leyenda con la esencia dominante (la del primer lugar del ranking).
  const legend = await page.$eval('.legend', (n) => n.textContent);
  ok(legend.includes(`Esencia ${topRank}`),
    `leyenda menciona la esencia dominante: "${legend.slice(0, 60)}…"`);

  // ---------- 4. Errores de consola ----------
  ok(errors.length === 0, errors.length ? `errores de consola: ${errors.join(' | ')}` : 'sin errores de consola');

  await page.screenshot({ path: 'e2e-resultado.png', fullPage: true });
} finally {
  await browser.close();
}

if (fails.length) {
  console.error(`\n${fails.length} verificación(es) fallaron.`);
  process.exit(1);
}
console.log('\nE2E OK: formulario, 9 bloques, autoguardado y resultado.');
