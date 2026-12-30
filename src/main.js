import './styles.css';
import { getState, subscribe } from './state.js';
import { renderForm } from './views/form.js';
import { renderQuiz } from './views/quiz.js';
import { renderResult } from './views/result.js';

const app = document.getElementById('app');

const VIEWS = {
  form: renderForm,
  quiz: renderQuiz,
  result: renderResult
};

// Se re-renderiza solo cuando cambia la pantalla o el bloque.
// Marcar una respuesta NO debe re-renderizar: eso rompería el foco,
// saltaría al inicio de la página y dejaría los elementos viejos.
let renderedKey = null;

function render() {
  const { screen, block } = getState();
  const key = screen === 'quiz' ? `quiz:${block}` : screen;
  if (key === renderedKey) return;

  renderedKey = key;
  (VIEWS[screen] || renderForm)(app);
}

subscribe(render);
render();
