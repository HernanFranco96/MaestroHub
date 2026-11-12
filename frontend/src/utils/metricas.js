// Métricas de la página del AP: definición, valor actual, banda de lo normal y formato. Funciones puras.
// Los colores son tokens de tema.css; "series" son las claves de metricas.series del API.
export const METRICAS_AP = [
  { id: "cpu", nombre: "CPU", unidad: "%", color: "var(--color-m-cpu)", decimales: 0, series: ["cpu"] },
  { id: "trafico", nombre: "Tráfico", unidad: "Mb/s", color: "var(--color-m-trafico)", decimales: 1, series: ["dlTPut", "ulTPut"], nombres: ["Bajada", "Subida"] },
  { id: "canal", nombre: "Uso del canal", unidad: "%", color: "var(--color-m-canal)", decimales: 1, series: ["frameDl"] },
  { id: "retrans", nombre: "Retransmisión", unidad: "%", color: "var(--color-m-retrans)", decimales: 1, series: ["retransDl"] },
  { id: "gps", nombre: "GPS", unidad: "sat.", color: "var(--color-m-senal)", decimales: 0, series: ["gpsSats"] },
];

const num = (v) => typeof v === "number" && Number.isFinite(v);

export function valorActual(serie) {
  for (let i = (serie?.length ?? 0) - 1; i >= 0; i--) if (num(serie[i])) return serie[i];
  return null;
}

const coma = (n, dec) => n.toFixed(dec).replace(/\.0+$/, "").replace(/(\.\d*?)0+$/, "$1").replace(".", ",");

// Por clave de serie: tráfico llega en kbps y se muestra en Mb/s.
const FORMATOS = {
  dlTPut: (v) => `${coma(v / 1000, 1)} Mb/s`,
  ulTPut: (v) => `${coma(v / 1000, 1)} Mb/s`,
  cpu: (v) => `${coma(v, 0)} %`,
  frameDl: (v) => `${coma(v, 1)} %`,
  retransDl: (v) => `${coma(v, 1)} %`,
  gpsSats: (v) => `${coma(v, 0)} sat.`,
  dlSNR: (v) => `${coma(v, 0)} dB`,
  ulSNR: (v) => `${coma(v, 0)} dB`,
  dlRSSI: (v) => `${coma(v, 0)} dBm`,
  ulRSSI: (v) => `${coma(v, 0)} dBm`,
};

export function formatoValor(id, valor) {
  if (!num(valor)) return "sin dato";
  return FORMATOS[id] ? FORMATOS[id](valor) : coma(valor, 2);
}

const cuantil = (orden, p) => {
  const pos = (orden.length - 1) * p;
  const i = Math.floor(pos);
  return orden[i] + (orden[Math.min(i + 1, orden.length - 1)] - orden[i]) * (pos - i);
};

export const MIN_PUNTOS_BANDA = 20;

// Banda de lo habitual del propio AP en el rango mostrado: mediana y cuartiles. Con pocos datos no hay banda.
export function bandaDe(serie) {
  const orden = (serie ?? []).filter(num).sort((a, b) => a - b);
  if (orden.length < MIN_PUNTOS_BANDA) return null;
  return { mediana: cuantil(orden, 0.5), q1: cuantil(orden, 0.25), q3: cuantil(orden, 0.75) };
}

// Fuera de lo normal: más allá de 1,5 veces el rango intercuartil, con un margen mínimo del 10 % de la mediana.
export function fueraDeLoNormal(valor, banda) {
  if (!num(valor) || !banda) return false;
  const margen = Math.max(1.5 * (banda.q3 - banda.q1), 0.1 * Math.abs(banda.mediana));
  return valor > banda.q3 + margen || valor < banda.q1 - margen;
}

// Texto del valor actual y si está fuera de lo normal, para una métrica de 1..n series (`porClave`: clave -> serie).
// Con varias series: "↓ x · ↑ y" (bajada, subida); fuera si alguna lo está.
export function resumenMetrica(metrica, porClave) {
  const partes = metrica.series.map((clave) => {
    const serie = porClave?.[clave];
    const actual = valorActual(serie);
    return { texto: formatoValor(clave, actual), fuera: fueraDeLoNormal(actual, bandaDe(serie)) };
  });
  const flechas = ["↓ ", "↑ "];
  const texto = partes.length === 1 ? partes[0].texto : partes.map((p, i) => `${flechas[i] ?? ""}${p.texto}`).join(" · ");
  return { texto, fuera: partes.some((p) => p.fuera) };
}
