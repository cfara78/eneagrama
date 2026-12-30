// Convierte Esencias.txt en questions.json con 270 preguntas con id y esencia.
// Uso: node scripts/build-questions.mjs
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const source = join(__dirname, '..', '..', 'Esencias.txt');
const outDir = join(__dirname, '..', 'src', 'data');
const outFile = join(outDir, 'questions.json');

const raw = readFileSync(source, 'utf8');

// Limpieza de las marcas de trabajo que quedaron en el archivo origen.
const cleanText = (t) =>
  t
    .replace(/\s+/g, ' ')                 // colapsa espacios y saltos internos
    .replace(/^Original:\s*/i, '')        // "Original: " en Esencia 3
    .replace(/\(Base:\s*$/i, '')          // "(Base:" colgante en Esencia 6
    .replace(/[—–]\s*$/, '')              // guiones colgantes
    .replace(/\.\.\s*$/, '.')             // ".." final
    .replace(/\by y\b/gi, 'y')            // "y y" repetido
    .replace(/\s+([,.;:])/g, '$1')        // espacio antes de puntuación
    .replace(/^[.\s]+|[.\s]+$/g, '')
    .trim();

const questions = [];
let essence = 0;

for (const line of raw.split(/\r?\n/)) {
  const head = line.match(/^Esencia\s+(\d+)/i);
  if (head) {
    essence = Number(head[1]);
    continue;
  }

  const item = line.match(/^\s*(\d+)\.\s*(.+)$/);
  if (item && essence > 0) {
    const localNumber = Number(item[1]);
    const text = cleanText(item[2]);
    if (!text) continue;

    questions.push({
      id: `E${essence}-${String(localNumber).padStart(2, '0')}`,
      essence,
      order: localNumber,
      text
    });
  }
}

// Validaciones: 9 esencias, 30 preguntas cada una, ids únicos.
const perEssence = {};
for (const q of questions) perEssence[q.essence] = (perEssence[q.essence] || 0) + 1;

const errors = [];
if (questions.length !== 270) errors.push(`Se esperaban 270 preguntas, hay ${questions.length}`);
for (let e = 1; e <= 9; e++) {
  if (perEssence[e] !== 30) errors.push(`Esencia ${e}: ${perEssence[e] || 0} preguntas (deben ser 30)`);
}
const ids = new Set(questions.map((q) => q.id));
if (ids.size !== questions.length) errors.push('Hay IDs repetidos');

const texts = questions.map((q) => q.text.toLowerCase());
const repeated = texts.filter((t, i) => texts.indexOf(t) !== i);
if (repeated.length) errors.push(`Textos repetidos: ${repeated.join(' | ')}`);

if (errors.length) {
  console.error('ERRORES:\n- ' + errors.join('\n- '));
  process.exit(1);
}

mkdirSync(outDir, { recursive: true });
writeFileSync(outFile, JSON.stringify(questions, null, 2) + '\n', 'utf8');

console.log(`OK: ${questions.length} preguntas -> ${outFile}`);
for (let e = 1; e <= 9; e++) console.log(`  Esencia ${e}: ${perEssence[e]}`);
