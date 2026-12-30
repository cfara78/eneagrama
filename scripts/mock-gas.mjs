// Emula el comportamiento de una Web App de Apps Script para probar el front
// en local: acepta POST con text/plain, responde con el mismo 302 que hace
// Google (hacia script.googleusercontent.com) y devuelve JSON con CORS.
//
// Uso: node scripts/mock-gas.mjs [puerto]
import { createServer } from 'node:http';

const PORT = Number(process.argv[2] || 8787);
const sent = [];

function cors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
}

function json(res, status, body) {
  cors(res);
  res.statusCode = status;
  res.end(JSON.stringify(body));
}

const server = createServer((req, res) => {
  // Cuántos envíos se registraron (lo usa el test para detectar duplicados).
  if (req.method === 'GET' && req.url.startsWith('/count')) {
    return json(res, 200, { n: sent.length, sent });
  }

  // Preflight (no debería llegar con text/plain, pero queda cubierto).
  if (req.method === 'OPTIONS') {
    cors(res);
    res.statusCode = 204;
    return res.end();
  }

  if (req.method !== 'GET' || !req.url.startsWith('/redirect')) {
    if (req.method !== 'POST') {
      return json(res, 404, { ok: false, errors: ['No encontrado.'] });
    }

    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      let payload;
      try {
        payload = JSON.parse(raw);
      } catch {
        return json(res, 400, { ok: false, errors: ['El cuerpo no es JSON válido.'] });
      }

      const d = payload.datos || {};
      const errors = [];
      if (!d.nombre) errors.push('Falta el nombre.');
      if (!d.email || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(d.email)) errors.push('Email inválido.');
      if (errors.length) return json(res, 400, { ok: false, errors });

      sent.push({ at: Date.now(), datos: d, top: payload.top, pngBytes: (payload.png || '').length });

      // Apps Script responde con un 302; el front debe seguirlo.
      // El 302 también lleva CORS: Chrome valida la cadena de redirección.
      cors(res);
      res.statusCode = 302;
      res.setHeader('Location', `/redirect?n=${sent.length}`);
      res.end();
    });
    return;
  }

  // Es el destino del redirect: acá sí llega el JSON con CORS.
  json(res, 200, {
    ok: true,
    test: process.env.MOCK_TEST !== 'false',
    sentTo: { admin: 'crhisfara@gmail.com', participant: d0(sent) },
    sheet: true,
    warnings: [],
    mockCount: sent.length
  });
});

function d0(list) {
  const last = list[list.length - 1];
  return last && last.datos && last.datos.email ? last.datos.email : 'ana@ejemplo.com';
}

server.listen(PORT, () => {
  console.log(`Mock de Apps Script escuchando en http://localhost:${PORT}/exec`);
  console.log('Registrando envíos; CTRL+C para salir.');
});

process.on('SIGINT', () => {
  console.log(`\n${sent.length} envío(s) recibido(s).`);
  for (const s of sent) {
    console.log(`  - ${s.datos.nombre} ${s.datos.apellido} <${s.datos.email}> top=${s.top} png=${s.pngBytes}b`);
  }
  server.close();
  process.exit(0);
});
