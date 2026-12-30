import { el, clear } from '../ui.js';
import { getState, setState } from '../state.js';
import { shuffle } from '../shuffle.js';
import questions from '../data/questions.json';

// Pantalla 1: datos personales. Después de validar, genera el orden mezclado
// de las 270 preguntas y pasa al primer bloque.

const CAMPOS = [
  { name: 'nombre', label: 'Nombre', type: 'text', autocomplete: 'given-name', required: true },
  { name: 'apellido', label: 'Apellido', type: 'text', autocomplete: 'family-name', required: true },
  { name: 'email', label: 'Email', type: 'email', autocomplete: 'email', required: true,
    hint: 'Ahí recibirás tu resultado.' },
  { name: 'telefono', label: 'Teléfono', type: 'tel', autocomplete: 'tel', required: true },
  { name: 'fechaNac', label: 'Fecha de nacimiento', type: 'date', required: true }
];

function field(c) {
  const input = el('input', {
    type: c.type,
    id: `f-${c.name}`,
    name: c.name,
    autocomplete: c.autocomplete || 'off',
    required: c.required ? true : null
  });

  return el('div', { class: 'field' }, [
    el('label', { for: `f-${c.name}` }, [c.label, c.required ? el('span', { class: 'req' }, [' *']) : null]),
    input,
    c.hint ? el('p', { class: 'hint' }, [c.hint]) : null,
    el('p', { class: 'error', id: `err-${c.name}`, hidden: true })
  ]);
}

function radioGroup(name, label, options) {
  return el('fieldset', { class: 'field' }, [
    el('legend', {}, [label, el('span', { class: 'req' }, [' *'])]),
    el('div', { class: 'radios' },
      options.map((o) =>
        el('label', { class: 'radio' }, [
          el('input', { type: 'radio', name, value: o.value, required: true }),
          el('span', { class: 'radio-mark' }),
          el('span', {}, [o.label])
        ])
      )
    ),
    el('p', { class: 'error', id: `err-${name}`, hidden: true })
  ]);
}

function showError(name, message) {
  const box = document.getElementById(`err-${name}`);
  if (!box) return;
  box.textContent = message;
  box.hidden = !message;
}

function validate(data) {
  let ok = true;

  for (const c of CAMPOS) {
    const value = (data[c.name] || '').trim();
    if (!value) {
      showError(c.name, 'Este campo es obligatorio.');
      ok = false;
      continue;
    }

    if (c.name === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value)) {
      showError(c.name, 'Ingresá un email válido.');
      ok = false;
      continue;
    }

    if (c.name === 'fechaNac') {
      const date = new Date(`${value}T00:00:00`);
      const today = new Date();
      if (Number.isNaN(date.getTime()) || date > today) {
        showError(c.name, 'Ingresá una fecha válida.');
        ok = false;
        continue;
      }
      const age = today.getFullYear() - date.getFullYear();
      if (age > 120) {
        showError(c.name, 'Ingresá una fecha válida.');
        ok = false;
        continue;
      }
    }

    showError(c.name, '');
  }

  if (!data.casado) {
    showError('casado', 'Elegí una opción.');
    ok = false;
  } else {
    showError('casado', '');
  }

  if (!data.consent) {
    showError('consent', 'Marcá la casilla de autorización para continuar.');
    document.querySelector('.check')?.classList.add('invalid');
    ok = false;
  } else {
    showError('consent', '');
    document.querySelector('.check')?.classList.remove('invalid');
  }

  return ok;
}

export function renderForm(root) {
  clear(root);

  // ?ref=... permite identificar quién derivó a la persona, sin base de datos.
  const ref = new URLSearchParams(location.search).get('ref') || '';

  const form = el('form', { class: 'card form', novalidate: true });

  form.append(
    el('h1', {}, ['Eneagrama']),
    el('p', { class: 'lead' }, [
      'Completá tus datos y respondé 270 preguntas. Al finalizar verás tu resultado en la rueda del Eneagrama.'
    ])
  );

  const grid = el('div', { class: 'grid' });
  for (const c of CAMPOS) grid.append(field(c));
  form.append(grid);

  form.append(radioGroup('casado', '¿Casado/a?', [
    { value: 'si', label: 'Sí' },
    { value: 'no', label: 'No' }
  ]));

  form.append(
    el('label', { class: 'check' }, [
      el('input', { type: 'checkbox', name: 'consent', id: 'f-consent', required: true }),
      el('span', {}, [
        'Autorizo el tratamiento de mis datos personales y de mis respuestas con el único fin ',
        'de elaborar y enviar mi resultado del Eneagrama por correo electrónico.'
      ])
    ]),
    el('p', { class: 'error', id: 'err-consent', hidden: true }),

    el('button', { class: 'btn primary', type: 'submit' }, ['Comenzar el test'])
  );

  // Al marcar la casilla se borra el error al instante.
  form.querySelector('#f-consent').addEventListener('change', () => {
    showError('consent', '');
    form.querySelector('.check')?.classList.remove('invalid');
  });

  form.addEventListener('submit', (event) => {
    event.preventDefault();

    const fd = new FormData(form);
    const data = {
      nombre: String(fd.get('nombre') || '').trim(),
      apellido: String(fd.get('apellido') || '').trim(),
      email: String(fd.get('email') || '').trim(),
      telefono: String(fd.get('telefono') || '').trim(),
      fechaNac: String(fd.get('fechaNac') || ''),
      casado: String(fd.get('casado') || ''),
      consent: fd.get('consent') === 'on',
      ref
    };

    if (!validate(data)) {
      const firstError = form.querySelector('.error:not([hidden])');
      firstError?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }

    const current = getState();
    setState({
      screen: 'quiz',
      datos: data,
      // Se mezcla una sola vez por sesión y se guarda el orden.
      order: current.order && current.order.length === 270
        ? current.order
        : shuffle(questions.map((q) => q.id)),
      answers: current.order ? current.answers : {},
      block: 0
    });
  });

  root.append(form);
}
