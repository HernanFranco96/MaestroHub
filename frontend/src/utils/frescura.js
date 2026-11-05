// Frescura del último dato. Hasta 45 s vigente, hasta 90 s demorado, más es sin datos.
// Con el socket caído no llegan rondas nuevas: lo que pasa de 45 s ya no se presenta como "demorado" sino como sin datos.
export const VIGENTE_MS = 45000;
export const DEMORADO_MS = 90000;

export function estadoFrescura(ultimaTs, ahora, conectado = true) {
  const ts = typeof ultimaTs === "string" ? Date.parse(ultimaTs) : ultimaTs;
  if (typeof ts !== "number" || !Number.isFinite(ts)) return "sin_datos";
  const edad = Math.max(0, ahora - ts);
  if (edad <= VIGENTE_MS) return "vigente";
  if (!conectado) return "sin_datos";
  return edad <= DEMORADO_MS ? "demorado" : "sin_datos";
}

export function edadSegundos(ultimaTs, ahora) {
  const ts = typeof ultimaTs === "string" ? Date.parse(ultimaTs) : ultimaTs;
  if (typeof ts !== "number" || !Number.isFinite(ts)) return null;
  return Math.max(0, Math.floor((ahora - ts) / 1000));
}
