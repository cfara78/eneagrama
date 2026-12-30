// Mezcla Fisher–Yates con criptografía fuerte, sin sesgo.
// Se ejecuta UNA vez por sesión y el resultado se guarda en el estado,
// así el orden no cambia al navegar entre bloques.

function randomInt(max) {
  if (max <= 0) return 0;
  const array = new Uint32Array(1);
  // Se repite hasta obtener un valor dentro del rango sin sesgo apreciable.
  const limit = Math.floor(0x100000000 / max) * max;
  do {
    crypto.getRandomValues(array);
  } while (array[0] >= limit);
  return array[0] % max;
}

export function shuffle(items) {
  const result = items.slice();
  for (let i = result.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}
