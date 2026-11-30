// Avisos de alarmas nuevas: qué avisar, título de la pestaña y preferencias del operador. Funciones puras (sin DOM).
const RANGO = { info: 0, media: 1, alta: 2, critica: 3 };
const ETIQUETA = { critica: "Crítica", alta: "Alta", media: "Media" };
const CLAVE = "vigia-avisos";
const POR_DEFECTO = { sonido: false, minimo: "alta" };
const MINIMOS = ["critica", "alta", "media"];

const rango = (g) => RANGO[g] ?? 0;

// Decide qué vistas avisar. `avisadas` recuerda los eventos ya avisados: así un evento suelto que pasa a un incidente
// no vuelve a sonar. `maximas` (id de vista -> rango) recuerda la gravedad más alta ya vista de cada una: una que oscila
// en un umbral (alta, crítica, alta, crítica) avisa una sola vez por la subida. Con previas === null (primera carga) solo
// se marca todo como avisado. No muta lo que recibe.
export function decidirAvisos({ previas, actuales, avisadas, maximas: maximasPrevias, minimo }) {
  const nuevas = new Set(avisadas);
  const maximas = new Map(maximasPrevias ?? []);
  const activas = (actuales ?? []).filter((a) => a.estado !== "cerrado");
  const recordar = (a) => maximas.set(a.id, Math.max(maximas.get(a.id) ?? -1, rango(a.gravedad)));
  if (previas === null) {
    for (const a of activas) {
      for (const e of a.eventoIds ?? []) nuevas.add(e);
      recordar(a);
    }
    return { avisar: [], avisadas: nuevas, maximas };
  }
  const umbral = rango(minimo);
  const antes = new Map((previas ?? []).map((a) => [a.id, a]));
  const avisar = [];
  for (const a of activas) {
    const eventosNuevos = (a.eventoIds ?? []).some((e) => !avisadas.has(e));
    const previa = antes.get(a.id);
    const tope = Math.max(maximas.get(a.id) ?? -1, previa ? rango(previa.gravedad) : -1);
    const subio = Boolean(previa) && rango(a.gravedad) > tope;
    if (a.gravedad !== "info" && rango(a.gravedad) >= umbral && (eventosNuevos || subio)) avisar.push(a);
    for (const e of a.eventoIds ?? []) nuevas.add(e);
    recordar(a);
  }
  return { avisar, avisadas: nuevas, maximas };
}

// Número para el título de la pestaña; null si no se pudieron leer las activas (se conserva el último).
export const contadorPestana = (activas, error = false) => (error ? null : sinReconocer(activas));

// Aviso cuando el operador pidió sonido y el navegador todavía no deja reproducirlo (hace falta un clic en la página).
// estadoAudio: el `state` del AudioContext, null si aún no se creó, "sin_audio" si el navegador no tiene audio.
export const avisoSonido = ({ sonido, estadoAudio }) =>
  (sonido && estadoAudio !== "running" && estadoAudio !== "sin_audio" ? "Sonido bloqueado: hacé clic en la página" : null);

// Activas sin reconocer (las Info no cuentan: no son una alarma a atender).
export function sinReconocer(activas) {
  return (activas ?? []).filter((a) => a.estado === "abierto" && a.gravedad !== "info").length;
}

export const tituloPestana = (n) => (n > 0 ? `(${n}) Alarmas · Vigía` : "Vigía");

// "Crítica: Torre Norte · 262 clientes"
export function textoAviso(a) {
  const base = `${ETIQUETA[a.gravedad] ?? a.gravedad}: ${a.nombre}`;
  return a.clientesPerdidos != null ? `${base} · ${a.clientesPerdidos} clientes` : base;
}

export function leerPreferenciasAviso(almacen = globalThis.localStorage) {
  try {
    const p = JSON.parse(almacen?.getItem(CLAVE) ?? "null");
    return {
      sonido: p?.sonido === true,
      minimo: MINIMOS.includes(p?.minimo) ? p.minimo : POR_DEFECTO.minimo,
    };
  } catch {
    return { ...POR_DEFECTO }; // almacén bloqueado o JSON roto
  }
}

export function guardarPreferenciasAviso(p, almacen = globalThis.localStorage) {
  try {
    almacen?.setItem(CLAVE, JSON.stringify({ sonido: p.sonido === true, minimo: p.minimo }));
  } catch {
    // sin almacén la preferencia vale solo para esta visita
  }
}
