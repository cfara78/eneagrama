import { el, clear } from '../ui.js';
import { getState, setState, resetSession } from '../state.js';
import { scoreAnswers, topEssences, ranking } from '../scoring.js';
import { buildWheel, wheelToPng } from '../wheel.js';
import { isEmailConfigured } from '../config.js';
import { sendResult, SendError } from '../services/gas.js';
import questions from '../data/questions.json';

// Pantalla 3: rueda con los puntajes + ranking + descarga del PNG + envío por email.
// El envío se hace UNA sola vez por sesión: si la página se recarga, no se reenvía.

function fmtDate(iso) {
  if (!iso) return '—';
  const [y, m, d] = iso.split('-').map(Number);
  if (!y || !m || !d) return iso;
  return new Date(y, m - 1, d).toLocaleDateString('es-AR');
}

export function renderResult(root) {
  clear(root);

  const state = getState();
  if (!state.datos || !state.order) {
    location.reload();
    return;
  }

  const scores = scoreAnswers(questions, state.answers);
  const tops = topEssences(scores);
  const ranked = ranking(scores);
  const wheel = buildWheel(scores, tops, { title: 'Resultados del Eneagrama' });
  const datos = state.datos;

  // Se genera una vez y se reutiliza para la descarga y para el correo.
  let pngPromise = null;
  const getPng = () => (pngPromise ||= wheelToPng(wheel, 2));

  const header = el('header', { class: 'result-head' }, [
    el('h1', {}, ['Resultado del Eneagrama']),
    el('p', { class: 'who' }, [
      `${datos.nombre} ${datos.apellido}`,
      el('span', { class: 'muted' }, [
        ` · ${fmtDate(datos.fechaNac)}` + (datos.email ? ` · ${datos.email}` : '')
      ])
    ])
  ]);

  const legend = tops.length
    ? el('p', { class: 'legend' }, [
        el('strong', {}, [tops.length === 1 ? `Esencia ${tops[0]}` : `Esencias ${tops.join(' y ')}`]),
        tops.length === 1
          ? ` es tu mayor puntaje con ${scores[tops[0]].pct}% (${scores[tops[0]].si} de ${scores[tops[0]].total} respuestas "Sí").`
          : ' empatan en el mayor puntaje.'
      ])
    : el('p', { class: 'legend' }, ['No hay respuestas "Sí" registradas.']);

  const mailBox = el('div', { class: 'mail-box', 'aria-live': 'polite' });
  const table = el('table', { class: 'ranking' }, [
    el('thead', {}, [
      el('tr', {}, [
        el('th', { scope: 'col' }, ['Esencia']),
        el('th', { scope: 'col', class: 'bar-cell' }, ['Puntaje']),
        el('th', { scope: 'col' }, ['% ']),
        el('th', { scope: 'col' }, ['Sí'])
      ])
    ]),
    el('tbody', {}, ranked.map((r) =>
      el('tr', { class: tops.includes(r.essence) ? 'top' : '' }, [
        el('td', {}, [el('span', { class: 'ess-badge' }, [String(r.essence)])]),
        el('td', { class: 'bar-cell' }, [
          el('div', { class: 'bar' }, [
            el('div', { class: 'bar-fill', style: `width:${r.pct}%` })
          ])
        ]),
        el('td', { class: 'num' }, [`${r.pct}%`]),
        el('td', { class: 'num' }, [`${r.si}/${r.total}`])
      ])
    ))
  ]);

  const downloadBtn = el('button', { class: 'btn primary', type: 'button' }, ['Descargar resultado (PNG)']);

  downloadBtn.addEventListener('click', async () => {
    downloadBtn.disabled = true;
    const original = downloadBtn.textContent;
    downloadBtn.textContent = 'Generando…';
    try {
      const dataUrl = await getPng();
      const a = document.createElement('a');
      a.href = dataUrl;
      // Se normaliza para que los acentos no se pierdan: "Pérez" -> "perez".
      a.download = `eneagrama-${datos.nombre}-${datos.apellido}`
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '') + '.png';
      a.click();
    } catch (err) {
      window.alert(`No se pudo generar la imagen: ${err.message}`);
    } finally {
      downloadBtn.disabled = false;
      downloadBtn.textContent = original;
    }
  });

  root.append(el('div', { class: 'result' }, [
    header,
    legend,
    mailBox,
    el('div', { class: 'wheel-wrap' }, [wheel]),
    el('div', { class: 'actions' }, [
      downloadBtn,
      el('button', { class: 'btn ghost', type: 'button', onclick: () => {
        if (window.confirm('¿Empezar un test nuevo? Se borrarán las respuestas actuales.')) {
          resetSession();
        }
      } }, ['Nuevo test'])
    ]),
    el('p', { class: 'hint' }, ['Guardá o compartí tu resultado en imagen.']),
    table
  ]));

  renderMailState(mailBox, { box: mailBox, scores, tops, datos, getPng });

  window.scrollTo({ top: 0 });
}

/* ─────────────────────────  estado del envío  ───────────────────────── */

function renderMailState(box, ctx) {
  clear(box);

  const mail = getState().mail;

  if (!isEmailConfigured()) {
    box.append(el('p', { class: 'mail-status muted' }, [
      'El envío por correo no está configurado en esta build.'
    ]));
    return;
  }

  if (mail && mail.status === 'sent') {
    box.append(el('div', { class: 'mail-status ok' }, [
      el('strong', {}, ['Resultado enviado. ']),
      mail.detail
    ]));
    return;
  }

  if (mail && mail.status === 'sending') {
    // Un reload a mitad de envío: no se reintenta solo para evitar duplicados.
    box.append(el('div', { class: 'mail-status pending' }, [
      el('span', { class: 'spinner' }),
      el('span', {}, [' Hay un envío pendiente. ']),
      el('button', {
        class: 'link-btn', type: 'button',
        onclick: () => doSend(ctx)
      }, ['Reintentar ahora'])
    ]));
    return;
  }

  if (mail && mail.status === 'error') {
    box.append(el('div', { class: 'mail-status error' }, [
      el('strong', {}, ['No se pudo enviar el correo. ']),
      mail.detail,
      ' ',
      el('button', { class: 'link-btn', type: 'button', onclick: () => doSend(ctx) }, ['Reintentar'])
    ]));
    return;
  }

  doSend(ctx);
}

async function doSend(ctx) {
  if (getState().mail && getState().mail.status === 'sending') return;

  setState({ mail: { status: 'sending' } });
  renderMailState(ctx.box, ctx);

  try {
    const pngDataUrl = await ctx.getPng();
    const result = await sendResult({
      datos: ctx.datos,
      scores: ctx.scores,
      top: ctx.tops,
      pngDataUrl
    });

    const testNote = result.test ? ' (modo test)' : '';
    const detail = result.test
      ? `Se envió una copia de prueba a ${result.sentTo.admin}.`
      : `Se envió a ${ctx.datos.email} con copia a ${result.sentTo.admin}.`;

    setState({
      mail: {
        status: 'sent',
        detail: `${detail}${testNote}` + (result.sheet ? '' : ' No se pudo archivar en la planilla.')
      }
    });
  } catch (err) {
    const message = err instanceof SendError ? err.message : `Error inesperado: ${err.message || err}`;
    setState({ mail: { status: 'error', detail: message } });
  }

  renderMailState(ctx.box, ctx);
}
