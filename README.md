# Eneagrama — web del test

Test de 270 preguntas (9 esencias × 30) que muestra el resultado en la rueda del Eneagrama.

## Requisitos

- Node.js 20+
- Chrome instalado (lo usan los tests E2E y de capturas)

## Comandos

```bash
npm install

npm run dev        # servidor de desarrollo en http://localhost:5173
npm run build      # genera dist/ (estático, listo para cualquier hosting)

npm run questions  # regenera src/data/questions.json desde ../Esencias.txt
npm run test       # check + test:gas (la lógica de Apps Script con servicios simulados)
npm run e2e        # test end-to-end (requiere npm run dev en otra terminal)
npm run e2e:send   # integra front → Apps Script (ver "Envío por correo")
npm run shots      # capturas de pantalla en varios anchos
```

## Cómo funciona

1. **Formulario** (`src/views/form.js`): nombre, apellido, email, teléfono, casado/a,
   fecha de nacimiento y consentimiento. Valida antes de avanzar.
   El parámetro `?ref=` en la URL se guarda como referencia de quién compartió el link.
2. **9 bloques de 30 preguntas** (`src/views/quiz.js`): las 270 se mezclan **una sola vez**
   por sesión (Fisher–Yates con `crypto.getRandomValues`) y el orden se guarda en
   `sessionStorage`, así que una recarga no pierde ni el orden ni las respuestas.
   Cada pregunta lleva internamente `id` (`E1-01`…`E9-30`) y `esencia`, invisibles para quien responde.
3. **Resultado** (`src/views/result.js` + `src/wheel.js`): rueda SVG con anillo,
   triángulo 3-6-9 y hexagrama 1-4-2-8-5-7-1. Cada círculo muestra el número de esencia,
   y debajo `90% · 27` (porcentaje y cantidad de "Sí"). La esencia con mayor puntaje se
   resalta en naranja (si hay empate, todas las empatadas). Hay tabla de ranking,
   botón para descargar la rueda como PNG y **envío automático por correo**.

### Reglas de puntaje (`src/scoring.js`)

- Cada esencia tiene 30 preguntas.
- **Sí** = 1 punto. **No** o **sin marcar** = 0 puntos.
- Porcentaje = `round(sí / 30 × 100)`.
- Si hay empate, se resaltan todas las esencias empatadas.

## Estructura

```
web/
├── index.html
├── preview-wheel.html      # previsualiza la rueda con datos de ejemplo
├── preview-screens.html    # previsualiza cualquier pantalla (?screen=form|quiz|result)
├── .env.example            # plantilla de VITE_GAS_URL (copiar a .env.local)
├── gas/
│   └── Code.gs             # endpoint de Google Apps Script (doPost)
├── scripts/
│   ├── build-questions.mjs # Esencias.txt → questions.json
│   ├── check.mjs           # tests unitarios de lógica
│   ├── test-gas.mjs        # ejecuta Code.gs con servicios de Google simulados
│   ├── e2e.mjs             # flujo completo en navegador real
│   ├── e2e-send.mjs        # integra front → mock de Apps Script
│   ├── mock-gas.mjs        # emula la Web App de Apps Script en local
│   ├── overflow.mjs        # detecta scroll horizontal en mobile
│   └── shots.mjs           # capturas
└── src/
    ├── main.js             # enrutado por estado (form | quiz | result)
    ├── state.js            # estado + sessionStorage (sin base de datos)
    ├── config.js           # lee VITE_GAS_URL
    ├── shuffle.js          # mezcla sin sesgo
    ├── scoring.js          # puntajes y ranking
    ├── wheel.js            # rueda SVG + export a PNG
    ├── ui.js               # helper para crear elementos
    ├── styles.css
    ├── data/questions.json # 270 preguntas
    ├── services/gas.js     # cliente fetch hacia Apps Script
    └── views/              # form, quiz, result
```

## Envío por correo (Google Apps Script)

Al mostrar el resultado, el front genera el PNG de la rueda y hace un `POST`
con los datos, los puntajes y el PNG en base64 hacia una **Web App de Apps Script**
(`gas/Code.gs`). El endpoint:

- recalcula los puntajes del lado del servidor (no confía en el cliente);
- envía **2 correos** con el PNG adjunto: a tu casilla (`EMAIL_ADMIN`) y al
  participante (en `MODO_TEST=true` ambos van a `EMAIL_ADMIN` con asunto `[TEST]`);
- archiva una fila por test en una Planilla de Google (`SHEET_ID`);
- respeta una cuota diaria (`MAX_TESTS_DIA`, default 40).

### Despliegue

1. Crear un proyecto en [script.google.com](https://script.google.com) y pegar
   `gas/Code.gs` completo.
2. En **Project Settings → Script Properties** cargar:
   `EMAIL_ADMIN`, `MODO_TEST=true`, `SHEET_ID`.
3. Ejecutar `pruebaDeEnvio()` desde el editor para verificar los correos.
4. **Deploy → New deployment → Web app**:
   *Execute as: Me*, *Who has access: Anyone*. Copiar la URL `/exec`.
5. En el front, crear `.env.local` con `VITE_GAS_URL=<la URL>` y levantar `npm run dev`
   (o inyectarla en build: `VITE_GAS_URL=... npm run build`).
6. Cuando todo funcione: `MODO_TEST=false` y redeploy (la URL cambia).

### Pruebas en local

```bash
npm run test:gas      # Code.gs con servicios simulados (51 verificaciones)
npm run mock:gas      # terminal 1: emula Apps Script en :8787
npm run dev           # terminal 2 con VITE_GAS_URL=http://localhost:8787/exec
npm run e2e:send      # terminal 3: verifica el envío completo y que no duplica
```
