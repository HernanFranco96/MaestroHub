import { almacenLocal } from "./almacen.js";
import { DEMORADO_MS, VIGENTE_MS } from "./frescura.js";
// Avisos de alarmas nuevas: qué avisar, título de la pestaña y preferencias del operador. Funciones puras (sin DOM).
const RANGO = { info: 0, media: 1, alta: 2, critica: 3 };
const ETIQUETA = { critica: "Crítica", alta: "Alta", media: "Media" };
const CLAVE = "vigia-avisos";
const POR_DEFECTO = { sonido: false, minimo: "alta", contacto: false };
const MINIMOS = ["critica", "alta", "media"];

const rango = (g) => RANGO[g] ?? 0;
// Cuántos eventos ya avisados se recuerdan: sin tope la memoria crecería con las semanas de la pestaña abierta.
export const TOPE_AVISADAS = 1000;

// Decide qué vistas avisar. `avisadas` recuerda los eventos ya avisados: así un evento suelto que pasa a un incidente
// no vuelve a sonar. `maximas` (id de vista -> rango) recuerda la gravedad más alta ya vista de cada una: una que oscila
// en un umbral (alta, crítica, alta, crítica) avisa una sola vez por la subida. Con previas === null (primera carga) solo
// se marca todo como avisado. `maximas` solo conserva las alarmas activas de ahora y `avisadas` tiene tope (se descartan las
// más viejas que no sean de una alarma activa). No muta lo que recibe.
export function decidirAvisos({ previas, actuales, avisadas, maximas: maximasPrevias, minimo }) {
  const nuevas = new Set(avisadas);
  const activas = (actuales ?? []).filter((a) => a.estado !== "cerrado");
  // Las que ya no están activas se olvidan: una que vuelve a aparecer parte de cero (para subir hace falta una `previa`).
  const idsActivos = new Set(activas.map((a) => a.id));
  const maximas = new Map([...(maximasPrevias ?? [])].filter(([id]) => idsActivos.has(id)));
  const recordar = (a) => maximas.set(a.id, Math.max(maximas.get(a.id) ?? -1, rango(a.gravedad)));
  // Nunca se descartan los eventos de alarmas activas: una de larga vida volvería a sonar al olvidarse sus ids.
  const enUso = new Set(activas.flatMap((a) => a.eventoIds ?? []));
  const recortar = () => { for (const e of [...nuevas]) { if (nuevas.size <= TOPE_AVISADAS) break; if (!enUso.has(e)) nuevas.delete(e); } };
  if (previas === null) {
    for (const a of activas) {
      for (const e of a.eventoIds ?? []) nuevas.add(e);
      recordar(a);
    }
    recortar();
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
  recortar();
  return { avisar, avisadas: nuevas, maximas };
}

// Aviso visual: qué alarmas marcar en pantalla. Va aparte del sonido porque no depende de la gravedad mínima elegida
// (solo se dejan afuera las Info). Mismos datos que decidirAvisos; devuelve [{ id, tipo: "nueva" | "empeoro" }].
export function decidirDestacadas(datos) {
  const antes = new Set((datos.previas ?? []).map((a) => a.id));
  return decidirAvisos({ ...datos, minimo: "media" }).avisar.map((a) => ({ id: a.id, tipo: antes.has(a.id) ? "empeoro" : "nueva" }));
}

// Número para el título de la pestaña; null si no se pudieron leer las activas (se conserva el último).
export const contadorPestana = (activas, error = false) => (error ? null : sinReconocer(activas));

// Aviso cuando el operador pidió sonido y el navegador todavía no deja reproducirlo (hace falta un clic en la página), pero
// solo si hay una alarma que debería estar sonando (hayAlarma): sin alarmas el bloqueo no hace falta mostrarlo.
// estadoAudio: el `state` del AudioContext, null si aún no se creó, "sin_audio" si el navegador no tiene audio.
export const avisoSonido = ({ sonido, estadoAudio, hayAlarma = true }) =>
  (sonido && hayAlarma && estadoAudio !== "running" && estadoAudio !== "sin_audio" ? "Sonido bloqueado: hacé clic en la página" : null);

// Hay una alarma abierta (sin reconocer) que alcanza la gravedad mínima elegida: de las que suenan.
export const deberiaSonar = (activas, minimo) =>
  (activas ?? []).some((a) => a.estado === "abierto" && a.gravedad !== "info" && rango(a.gravedad) >= rango(minimo));

// Pérdida de contacto con cnMaestro: más de 90 s sin una lectura buena, el mismo límite que la barra de frescura.
export const CONFIRMA_CONTACTO_MS = 15000; // margen para que un equipo que vuelve de la suspensión se reconecte antes de sonar
export const PAUSA_CONTACTO_MS = 300000; // un contacto que va y viene suena una vez cada 5 minutos como máximo
const CONTACTO_INICIAL = { desde: null, perdido: false, avisado: false, ultimoAviso: null };

// Se llama cada pocos segundos. `estado` es lo que devolvió la llamada anterior (null la primera). ultimaTs null: el servidor
// arrancó y todavía no tuvo una lectura buena; recién cuenta como pérdida si sigue así 90 s. Suena una vez por pérdida y
// se vuelve a armar cuando los datos están vigentes. Si ya estaba perdido al abrir la página no suena: la barra lo muestra.
export function decidirContacto(estado, ultimaTs, ahora) {
  const e = estado ?? CONTACTO_INICIAL;
  const hayTs = Number.isFinite(ultimaTs);
  const edad = hayTs ? ahora - ultimaTs : null;
  if (hayTs && edad <= DEMORADO_MS) {
    return { avisar: false, estado: { ...e, desde: null, perdido: false, avisado: e.avisado && edad > VIGENTE_MS } };
  }
  const desde = e.desde ?? ahora;
  const perdido = ahora - desde >= (hayTs ? CONFIRMA_CONTACTO_MS : DEMORADO_MS);
  const avisado = e.avisado || (estado == null && hayTs);
  const avisar = perdido && !avisado && (e.ultimoAviso == null || ahora - e.ultimoAviso >= PAUSA_CONTACTO_MS);
  return { avisar, estado: { desde, perdido, avisado: avisado || avisar, ultimoAviso: avisar ? ahora : e.ultimoAviso } };
}

// Activas sin reconocer (las Info no cuentan: no son una alarma a atender).
export function sinReconocer(activas) {
  return (activas ?? []).filter((a) => a.estado === "abierto" && a.gravedad !== "info").length;
}

// Con pantalla: «(3) APs · Vigía». Sin ella, lo de siempre.
export const tituloPestana = (n, pantalla = null) => (pantalla ? `${n > 0 ? `(${n}) ` : ""}${pantalla} · Vigía` : n > 0 ? `(${n}) Alarmas · Vigía` : "Vigía");

// "Crítica: Torre Norte · 262 clientes"
export function textoAviso(a) {
  const base = `${ETIQUETA[a.gravedad] ?? a.gravedad}: ${a.nombre}`;
  return a.clientesPerdidos != null ? `${base} · ${a.clientesPerdidos} clientes` : base;
}

export function leerPreferenciasAviso(almacen = almacenLocal()) {
  try {
    const p = JSON.parse(almacen?.getItem(CLAVE) ?? "null");
    return {
      sonido: p?.sonido === true,
      minimo: MINIMOS.includes(p?.minimo) ? p.minimo : POR_DEFECTO.minimo,
      // Quien ya había activado el sonido antes de que existiera este aviso también lo recibe.
      contacto: typeof p?.contacto === "boolean" ? p.contacto : p?.sonido === true,
    };
  } catch {
    return { ...POR_DEFECTO }; // almacén bloqueado o JSON roto
  }
}

export function guardarPreferenciasAviso(p, almacen = almacenLocal()) {
  try {
    almacen?.setItem(CLAVE, JSON.stringify({ sonido: p.sonido === true, minimo: p.minimo, contacto: p.contacto === true }));
  } catch {
    // sin almacén la preferencia vale solo para esta visita
  }
}
