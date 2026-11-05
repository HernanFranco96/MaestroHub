// Estadística básica, pura. Ignora valores no finitos.
const limpios = (valores) => (valores ?? []).filter((v) => Number.isFinite(v));

// Percentil con interpolación lineal sobre un arreglo ya ordenado.
function percentil(orden, p) {
  if (orden.length === 1) return orden[0];
  const pos = (orden.length - 1) * p;
  const i = Math.floor(pos);
  const frac = pos - i;
  return i + 1 < orden.length ? orden[i] + (orden[i + 1] - orden[i]) * frac : orden[i];
}

export function mediana(valores) {
  const orden = limpios(valores).sort((a, b) => a - b);
  return orden.length === 0 ? null : percentil(orden, 0.5);
}

export function banda(valores) {
  const orden = limpios(valores).sort((a, b) => a - b);
  if (orden.length === 0) return { mediana: null, q1: null, q3: null, n: 0 };
  return { mediana: percentil(orden, 0.5), q1: percentil(orden, 0.25), q3: percentil(orden, 0.75), n: orden.length };
}
