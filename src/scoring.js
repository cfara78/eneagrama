// Cálculo de puntajes: cada esencia tiene 30 preguntas.
// Sí = 1 punto. No o sin marcar = 0 puntos.
export const ESSENCES = [1, 2, 3, 4, 5, 6, 7, 8, 9];
export const QUESTIONS_PER_ESSENCE = 30;

export function scoreAnswers(questions, answers) {
  const scores = {};
  for (const n of ESSENCES) scores[n] = { si: 0, total: 0 };

  for (const q of questions) {
    scores[q.essence].total += 1;
    if (answers[q.id] === 'si') scores[q.essence].si += 1;
  }

  for (const n of ESSENCES) {
    const s = scores[n];
    s.pct = s.total > 0 ? Math.round((s.si / s.total) * 100) : 0;
  }

  return scores;
}

// Esencias con mayor puntaje (puede haber empate).
export function topEssences(scores) {
  const max = Math.max(...ESSENCES.map((n) => scores[n].si));
  if (max <= 0) return [];
  return ESSENCES.filter((n) => scores[n].si === max);
}

export function ranking(scores) {
  return ESSENCES
    .map((n) => ({ essence: n, ...scores[n] }))
    .sort((a, b) => b.si - a.si || a.essence - b.essence);
}
