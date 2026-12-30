import { el, clear } from '../ui.js';
import { getState, setState } from '../state.js';
import questions from '../data/questions.json';

// Pantalla 2: 9 bloques de 30 preguntas, en el orden mezclado.
// Sí suma 1 punto a la esencia de la pregunta. No o sin marcar = 0.

const BY_ID = new Map(questions.map((q) => [q.id, q]));
const BLOCK_SIZE = 30;
const BLOCKS = Math.ceil(questions.length / BLOCK_SIZE); // 9

function progressRatio(answers) {
  let answered = 0;
  for (const id in answers) if (answers[id]) answered += 1;
  return { answered, total: questions.length };
}

function renderBlock(root, state) {
  clear(root);

  const { order, answers, block } = state;
  const from = block * BLOCK_SIZE;
  const ids = order.slice(from, from + BLOCK_SIZE);
  const { answered, total } = progressRatio(answers);

  const header = el('header', { class: 'quiz-head' }, [
    el('div', { class: 'quiz-meta' }, [
      el('span', { class: 'tag' }, [`Bloque ${block + 1} de ${BLOCKS}`]),
      el('span', { class: 'count' }, [`Preguntas ${from + 1}–${from + ids.length} de ${total}`])
    ]),
    el('div', { class: 'progress', role: 'progressbar',
      'aria-valuemin': 0, 'aria-valuemax': total, 'aria-valuenow': answered,
      'aria-label': 'Progreso del test' }, [
      el('div', { class: 'progress-fill', style: `width:${(answered / total) * 100}%` })
    ]),
    el('p', { class: 'answered' }, [`${answered} de ${total} respondidas`])
  ]);

  const list = el('ol', { class: 'questions' });

  ids.forEach((id, i) => {
    const q = BY_ID.get(id);
    const value = answers[id] || '';

    const options = ['si', 'no'].map((opt) =>
      el('label', { class: `option ${opt} ${value === opt ? 'on' : ''}` }, [
        el('input', {
          type: 'radio',
          name: `q-${id}`,
          value: opt,
          checked: value === opt ? true : null,
          'data-id': id,
          'data-value': opt
        }),
        el('span', {}, [opt === 'si' ? 'Sí' : 'No'])
      ])
    );

    list.append(el('li', { class: 'question', dataset: { id } }, [
      el('span', { class: 'q-num' }, [String(from + i + 1)]),
      el('p', { class: 'q-text' }, [q.text]),
      el('div', { class: 'options' }, options)
    ]));
  });

  const nav = el('footer', { class: 'quiz-nav' }, [
    el('button', {
      class: 'btn ghost',
      type: 'button',
      disabled: block === 0 ? true : null,
      onclick: () => setState({ block: Math.max(0, block - 1) })
    }, ['← Anterior']),

    block === BLOCKS - 1
      ? el('button', { class: 'btn primary', type: 'button', onclick: finish }, ['Ver resultado →'])
      : el('button', { class: 'btn primary', type: 'button',
          onclick: () => setState({ block: Math.min(BLOCKS - 1, block + 1) }) }, ['Siguiente →'])
  ]);

  // Responder marca la opción y actualiza el progreso sin perder el bloque.
  list.addEventListener('change', (event) => {
    const input = event.target.closest('input[type="radio"]');
    if (!input) return;

    const id = input.dataset.id;
    setState({ answers: { ...getState().answers, [id]: input.dataset.value } });

    const li = input.closest('.question');
    li.querySelectorAll('.option').forEach((o) => o.classList.remove('on'));
    input.closest('.option').classList.add('on');

    const { answered, total } = progressRatio(getState().answers);
    const bar = root.querySelector('.progress-fill');
    const count = root.querySelector('.answered');
    const barWrap = root.querySelector('.progress');
    if (bar) bar.style.width = `${(answered / total) * 100}%`;
    if (count) count.textContent = `${answered} de ${total} respondidas`;
    if (barWrap) barWrap.setAttribute('aria-valuenow', String(answered));
  });

  root.append(el('div', { class: 'quiz' }, [header, list, nav]));
  window.scrollTo({ top: 0 });
}

function finish() {
  const { answers, order } = getState();
  const pending = order.filter((id) => !answers[id]).length;

  if (pending > 0) {
    const ok = window.confirm(
      `Te quedan ${pending} preguntas sin responder.\n\n` +
      'Las preguntas sin marcar cuentan igual que "No" (0 puntos).\n\n' +
      '¿Querés ver el resultado igualmente?'
    );
    if (!ok) return;
  }

  setState({ screen: 'result' });
}

export function renderQuiz(root) {
  const state = getState();
  if (!state.order || !state.datos) {
    setState({ screen: 'form' });
    return;
  }
  renderBlock(root, state);
}
