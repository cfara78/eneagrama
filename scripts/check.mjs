// Verificación de la lógica pura: conteo, porcentajes, empates y mezcla.
// Node no tiene crypto.getRandomValues en el scope global como el browser,
// así que acá solo chequeamos scoring + shuffle con una fuente equivalente.
import { readFileSync } from 'node:fs';
import { webcrypto } from 'node:crypto';

const questions = JSON.parse(readFileSync(new URL('../src/data/questions.json', import.meta.url), 'utf8'));

// --- scoring (copiado del comportamiento de src/scoring.js) ---
const ESSENCES = [1, 2, 3, 4, 5, 6, 7, 8, 9];

function scoreAnswers(qs, answers) {
  const scores = {};
  for (const n of ESSENCES) scores[n] = { si: 0, total: 0 };
  for (const q of qs) {
    scores[q.essence].total += 1;
    if (answers[q.id] === 'si') scores[q.essence].si += 1;
  }
  for (const n of ESSENCES) {
    const s = scores[n];
    s.pct = s.total > 0 ? Math.round((s.si / s.total) * 100) : 0;
  }
  return scores;
}

function topEssences(scores) {
  const max = Math.max(...ESSENCES.map((n) => scores[n].si));
  if (max <= 0) return [];
  return ESSENCES.filter((n) => scores[n].si === max);
}

// --- shuffle (idéntico a src/shuffle.js) ---
function randomInt(max) {
  if (max <= 0) return 0;
  const array = new Uint32Array(1);
  const limit = Math.floor(0x100000000 / max) * max;
  do {
    webcrypto.getRandomValues(array);
  } while (array[0] >= limit);
  return array[0] % max;
}

function shuffle(items) {
  const result = items.slice();
  for (let i = result.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

const fail = [];
const ok = (cond, msg) => { if (!cond) fail.push(msg); };

// 1. Estructura
ok(questions.length === 270, `cantidad: ${questions.length}`);
ok(new Set(questions.map((q) => q.id)).size === 270, 'ids duplicados');
for (const e of ESSENCES) {
  ok(questions.filter((q) => q.essence === e).length === 30, `esencia ${e} != 30`);
}

// 2. Todo Sí -> 100% y 30 en cada esencia
const allSi = Object.fromEntries(questions.map((q) => [q.id, 'si']));
let s = scoreAnswers(questions, allSi);
for (const e of ESSENCES) ok(s[e].si === 30 && s[e].pct === 100, `allSi esencia ${e}: ${JSON.stringify(s[e])}`);
ok(topEssences(s).length === 9, 'allSi debe empatar las 9');

// 3. Nada respondido -> 0% en todo
s = scoreAnswers(questions, {});
for (const e of ESSENCES) ok(s[e].si === 0 && s[e].pct === 0, `vacío esencia ${e}`);
ok(topEssences(s).length === 0, 'vacío no debe destacar ninguna');

// 4. Mezclado: sí suma, no y ausente no suman (27 Sí en esencia 4, 3 No, resto sin marcar)
const answers = {};
const e4 = questions.filter((q) => q.essence === 4).map((q) => q.id);
e4.slice(0, 27).forEach((id) => { answers[id] = 'si'; });
e4.slice(27, 30).forEach((id) => { answers[id] = 'no'; });
// resto de esencias: 5 Sí, 25 sin marcar
for (const e of ESSENCES.filter((n) => n !== 4)) {
  questions.filter((q) => q.essence === e).slice(0, 5).forEach((q) => { answers[q.id] = 'si'; });
}
s = scoreAnswers(questions, answers);
ok(s[4].si === 27 && s[4].pct === 90, `esencia 4: ${JSON.stringify(s[4])}`);
ok(topEssences(s).join() === '4', `top: ${topEssences(s)}`);
for (const e of ESSENCES.filter((n) => n !== 4)) ok(s[e].si === 5, `esencia ${e} = ${s[e].si}`);
ok(s[4].total === 30, 'total esencia 4');

// 5. Empate
const tie = scoreAnswers(questions, Object.fromEntries(
  questions.filter((q) => q.essence === 1 || q.essence === 7).map((q) => [q.id, 'si'])
));
ok(topEssences(tie).join() === '1,7', `empate: ${topEssences(tie)}`);

// 6. Porcentaje redondeado: 13/30 = 43.33 -> 43
const half = scoreAnswers(questions, Object.fromEntries(
  questions.filter((q) => q.essence === 2).slice(0, 13).map((q) => [q.id, 'si'])
));
ok(half[2].pct === 43, `13/30 -> ${half[2].pct}%`);

// 7. Shuffle: misma cardinalidad, orden distinto, ids válidos, distribución razonable
const ids = questions.map((q) => q.id);
let order = shuffle(ids);
ok(order.length === 270, 'shuffle largo');
ok(new Set(order).size === 270, 'shuffle perdió ids');
ok(order.join() !== ids.join(), 'shuffle no cambió el orden');
ok(order.every((id) => ids.includes(id)), 'shuffle introdujo ids raros');

// En 20 mezclas, el primer bloque de 30 nunca debe ser de una sola esencia.
let bloqueUniforme = 0;
for (let i = 0; i < 20; i++) {
  const first30 = shuffle(ids).slice(0, 30);
  const ess = new Set(first30.map((id) => Number(id.slice(1, 2))));
  if (ess.size === 1) bloqueUniforme += 1;
}
ok(bloqueUniforme === 0, `bloque homogéneo en ${bloqueUniforme}/20 mezclas`);

// 8. El shuffle es estable si se repite sobre el mismo array (no muta la entrada)
const before = ids.join();
shuffle(ids);
ok(ids.join() === before, 'shuffle mutó la entrada');

if (fail.length) {
  console.error('FALLÓ:\n- ' + fail.join('\n- '));
  process.exit(1);
}
console.log('OK: 8 grupos de verificación pasaron (270 preguntas, puntajes, empates, redondeo, mezcla).');
