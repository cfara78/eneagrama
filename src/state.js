// Estado de la sesión del test. Se guarda en sessionStorage para que una
// recarga o un corte de internet no borre las 270 respuestas.
// No es una base de datos: vive solo en el navegador de quien responde.

const KEY = 'eneagrama.v1';

const EMPTY = () => ({
  screen: 'form',       // form | quiz | result
  datos: null,          // { nombre, apellido, email, telefono, casado, fechaNac, ref }
  order: null,          // array de 270 ids en orden mezclado
  answers: {},          // { 'E1-01': 'si' | 'no' } — sin marcar = ausente = 0 puntos
  block: 0,             // bloque visible (0..8)
  mail: null            // { status: 'sending'|'sent'|'error', detail }
});

let state = load();

function load() {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return EMPTY();
    const parsed = JSON.parse(raw);
    return { ...EMPTY(), ...parsed };
  } catch {
    return EMPTY();
  }
}

function persist() {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    /* sessionStorage lleno o bloqueado: la app sigue funcionando en memoria */
  }
}

const listeners = new Set();

export function getState() {
  return state;
}

export function setState(patch) {
  state = { ...state, ...patch };
  persist();
  for (const fn of listeners) fn(state);
}

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function resetSession() {
  state = EMPTY();
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    /* noop */
  }
  for (const fn of listeners) fn(state);
}
