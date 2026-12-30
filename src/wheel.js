// Rueda del Eneagrama en SVG, replicando el ejemplo:
// anillo exterior + triángulo 3-6-9 + hexagrama 1-4-2-8-5-7-1,
// con 9 círculos sobre el anillo y el/los de mayor puntaje resaltados.

const NS = 'http://www.w3.org/2000/svg';

const PALETTE = {
  bg: '#F1F2F4',
  ink: '#33415C',        // azul marino del anillo y los números
  line: '#A8B4CC',       // líneas de conexión
  nodeFill: '#FFFFFF',
  hiFill: '#FCF1D2',     // relleno crema del destacado
  hiStroke: '#F0A22E',   // naranja del borde discontinuo
  hiText: '#E8931F'
};

const VIEW_W = 720;
const VIEW_H = 760;
const CX = 360;
const CY = 400;
const R = 250;           // radio del anillo
const NODE_R = 58;       // radio de cada círculo
const LINE_GAP = 6;      // separación de las líneas respecto de los círculos

const TRIANGLE = [[3, 6], [6, 9], [9, 3]];
const HEXAGRAM = [[1, 4], [4, 2], [2, 8], [8, 5], [5, 7], [7, 1]];

function svg(tag, attrs = {}, text = null) {
  const node = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined) continue;
    node.setAttribute(k, String(v));
  }
  if (text !== null) node.textContent = text;
  return node;
}

// El 9 queda arriba; el resto en sentido horario, 40° entre cada uno.
function position(essence) {
  const deg = (essence % 9) * 40;
  const rad = (deg * Math.PI) / 180;
  return {
    x: CX + R * Math.sin(rad),
    y: CY - R * Math.cos(rad)
  };
}

// Recorta una línea para que arranque y termine en el borde de los círculos.
function trimmedLine(a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  const pad = NODE_R + LINE_GAP;
  return {
    x1: a.x + ux * pad,
    y1: a.y + uy * pad,
    x2: b.x - ux * pad,
    y2: b.y - uy * pad
  };
}

function buildLine(pair) {
  const l = trimmedLine(position(pair[0]), position(pair[1]));
  return svg('line', {
    x1: l.x1, y1: l.y1, x2: l.x2, y2: l.y2,
    stroke: PALETTE.line,
    'stroke-width': 3,
    'stroke-linecap': 'round'
  });
}

function buildNode(essence, score, highlighted) {
  const { x, y } = position(essence);
  const group = svg('g');

  if (highlighted) {
    // Anillo naranja discontinuo alrededor del círculo destacado.
    group.append(svg('circle', {
      cx: x, cy: y, r: NODE_R + 9,
      fill: 'none',
      stroke: PALETTE.hiStroke,
      'stroke-width': 5,
      'stroke-dasharray': '11 9',
      'stroke-linecap': 'round'
    }));
  }

  group.append(svg('circle', {
    cx: x, cy: y, r: NODE_R,
    fill: highlighted ? PALETTE.hiFill : PALETTE.nodeFill,
    stroke: highlighted ? PALETTE.hiStroke : PALETTE.ink,
    'stroke-width': 4
  }));

  const textColor = highlighted ? PALETTE.hiText : PALETTE.ink;

  // Número de esencia, grande.
  group.append(svg('text', {
    x, y: y - 3,
    'text-anchor': 'middle',
    'dominant-baseline': 'middle',
    'font-family': "'Segoe UI', Arial, sans-serif",
    'font-size': 34,
    'font-weight': 600,
    fill: textColor
  }, String(essence)));

  // Porcentaje y cantidad de "Sí", en letra más chica.
  group.append(svg('text', {
    x, y: y + 26,
    'text-anchor': 'middle',
    'dominant-baseline': 'middle',
    'font-family': "'Segoe UI', Arial, sans-serif",
    'font-size': 17,
    fill: textColor
  }, `${score.pct}% · ${score.si}`));

  group.append(svg('title', {}, `Esencia ${essence}: ${score.pct}% (${score.si} de ${score.total})`));

  return group;
}

/**
 * Construye la rueda completa.
 * @param {Record<number, {si:number,total:number,pct:number}>} scores
 * @param {number[]} highlighted esencias con mayor puntaje
 * @param {object} [opts]
 * @param {string} [opts.title]
 * @param {boolean} [opts.withBackground]
 * @returns {SVGSVGElement}
 */
export function buildWheel(scores, highlighted = [], opts = {}) {
  const { title = 'Resultados del Eneagrama', withBackground = true } = opts;

  const root = svg('svg', {
    viewBox: `0 0 ${VIEW_W} ${VIEW_H}`,
    width: VIEW_W,
    height: VIEW_H,
    xmlns: NS,
    role: 'img',
    'aria-label': title
  });

  if (withBackground) {
    root.append(svg('rect', { x: 0, y: 0, width: VIEW_W, height: VIEW_H, fill: PALETTE.bg }));
  }

  root.append(svg('text', {
    x: CX, y: 52,
    'text-anchor': 'middle',
    'font-family': "'Segoe UI', Arial, sans-serif",
    'font-size': 30,
    'font-weight': 600,
    fill: PALETTE.ink
  }, title));

  const set = new Set(highlighted);

  // 1) anillo exterior
  root.append(svg('circle', {
    cx: CX, cy: CY, r: R,
    fill: 'none',
    stroke: PALETTE.ink,
    'stroke-width': 5
  }));

  // 2) líneas de conexión (detrás de los círculos)
  const lines = svg('g');
  for (const pair of TRIANGLE) lines.append(buildLine(pair));
  for (const pair of HEXAGRAM) lines.append(buildLine(pair));
  root.append(lines);

  // 3) los 9 círculos con su puntaje
  for (let n = 1; n <= 9; n++) {
    root.append(buildNode(n, scores[n], set.has(n)));
  }

  return root;
}

/**
 * Convierte la rueda en un PNG en data-URL, para mostrarlo o descargarlo.
 * Se dibuja a escala 2x para que quede nítida.
 */
export function wheelToPng(svgElement, scale = 2) {
  return new Promise((resolve, reject) => {
    const clone = svgElement.cloneNode(true);
    clone.setAttribute('width', VIEW_W);
    clone.setAttribute('height', VIEW_H);

    const markup = new XMLSerializer().serializeToString(clone);
    const blob = new Blob([markup], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const img = new Image();

    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = VIEW_W * scale;
        canvas.height = VIEW_H * scale;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = PALETTE.bg;
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        URL.revokeObjectURL(url);
        resolve(canvas.toDataURL('image/png'));
      } catch (err) {
        URL.revokeObjectURL(url);
        reject(err);
      }
    };

    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('No se pudo convertir la rueda a PNG'));
    };

    img.src = url;
  });
}
