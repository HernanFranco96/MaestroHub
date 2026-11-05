// Reporte de coincidencias: ¿el patrón se repite? Compara lo que había en los AP antes de los eventos con lo que
// había en momentos normales. Una coincidencia no es una causa: nada aquí afirma causalidad.
import { armarEvidencia, banderas, calcularBandas } from "../comparador/evidencia.js";

export const ZONA = "America/Argentina/Buenos_Aires";
export const MIN_CASOS = 10;
export const MIN_CONTROLES = 50;
export const DIFERENCIA_PUNTOS = 20;
export const MAX_PARES = 200;
export const PRESUPUESTO_CONTROL_MS = 20000;
export const TOP_APS = 20;
const HORA_MS = 3600000;
const METRICAS_PREVIAS = 40;
const LOTE = 4;
const SIN_DATO = "sin dato";

const pct = (n, total) => (total > 0 ? Math.round((1000 * n) / total) / 10 : null);

// Condiciones de una lista de banderas, sin repetir: activa si alguna lo está.
function unirBanderas(listas) {
  const vistas = new Map();
  for (const lista of listas) {
    for (const b of lista ?? []) {
      if (!b || typeof b.condicion !== "string") continue;
      vistas.set(b.condicion, (vistas.get(b.condicion) ?? false) || b.activa === true);
    }
  }
  return [...vistas].map(([condicion, activa]) => ({ condicion, activa }));
}

// Por condición: en cuántos casos se evaluó (total) y en cuántos estaba activa (n).
function tabular(vectores) {
  const tabla = new Map();
  for (const v of vectores ?? []) {
    for (const b of unirBanderas([v])) {
      const fila = tabla.get(b.condicion) ?? { n: 0, total: 0 };
      fila.total++;
      if (b.activa) fila.n++;
      tabla.set(b.condicion, fila);
    }
  }
  return tabla;
}

// casos y controles: un vector de banderas por caso. `distingue` exige 20 puntos de diferencia, 10 casos y 50 controles,
// contando solo donde la condición se evaluó. Con menos casos o controles, `pocosCasos` y nunca `distingue`.
export function compararConControl(casos, controles) {
  const enCasos = tabular(casos);
  const enControl = tabular(controles);
  const condiciones = [...new Set([...enCasos.keys(), ...enControl.keys()])].sort();
  return condiciones.map((condicion) => {
    const e = enCasos.get(condicion) ?? { n: 0, total: 0 };
    const c = enControl.get(condicion) ?? { n: 0, total: 0 };
    const pocosCasos = e.total < MIN_CASOS || c.total < MIN_CONTROLES;
    const diferencia = e.total > 0 && c.total > 0 ? Math.abs((100 * e.n) / e.total - (100 * c.n) / c.total) : 0;
    return {
      condicion,
      enEventos: { ...e, pct: pct(e.n, e.total) },
      enNormal: { ...c, pct: pct(c.n, c.total) },
      distingue: !pocosCasos && diferencia >= DIFERENCIA_PUNTOS - 1e-9,
      pocosCasos,
    };
  });
}

// --- Hora local ---
const formatoHora = new Intl.DateTimeFormat("en-GB", { timeZone: ZONA, hour: "2-digit", hourCycle: "h23" });
export const horaLocal = (ts) => Number(formatoHora.format(new Date(ts)));

// --- Casos y conteos ---

const evidenciaInicial = (e) => (Array.isArray(e.episodios) ? e.episodios.find((ep) => ep?.evidencia)?.evidencia ?? null : null);

// Banderas del inicio del evento (el primer episodio que conserva evidencia). Sin evidencia, ninguna.
const banderasDeEvento = (e) => {
  const ev = evidenciaInicial(e);
  return ev ? banderas(ev) : [];
};

// Un incidente cuenta una vez: su vector es la unión de los de sus eventos.
export function vectoresDeCasos(eventos) {
  const grupos = new Map();
  for (const e of eventos) {
    const clave = e.incidenteId ?? `evento|${e._id}`;
    if (!grupos.has(clave)) grupos.set(clave, []);
    grupos.get(clave).push(banderasDeEvento(e));
  }
  return [...grupos.values()].map(unirBanderas);
}

function contar(claves) {
  const m = new Map();
  for (const k of claves) m.set(k, (m.get(k) ?? 0) + 1);
  return [...m].map(([clave, eventos]) => ({ clave, eventos })).sort((a, b) => b.eventos - a.eventos || a.clave.localeCompare(b.clave, "es"));
}

// identidades: Map mac → documento de aps.
export function armarReporte({ eventos, identidades, controles }) {
  const vectores = vectoresDeCasos(eventos);
  const frecuencias = eventos.map((e) => evidenciaInicial(e)?.ultimosDiscretos?.rfFreq);
  const horas = Array.from({ length: 24 }, () => 0);
  for (const e of eventos) if (Number.isFinite(e.inicioTs)) horas[horaLocal(e.inicioTs)]++;
  const aps = new Map();
  for (const e of eventos) {
    const a = aps.get(e.mac) ?? { mac: e.mac, nombre: e.nombreAp ?? identidades.get(e.mac)?.nombre ?? e.mac, eventos: 0 };
    a.eventos++;
    aps.set(e.mac, a);
  }
  const condiciones = compararConControl(vectores, controles);
  return {
    casos: vectores.length,
    eventos: eventos.length,
    episodios: eventos.reduce((s, e) => s + (Array.isArray(e.episodios) ? e.episodios.length : 1), 0),
    porTorre: contar(eventos.map((e) => e.torre ?? SIN_DATO)),
    porModelo: contar(eventos.map((e) => identidades.get(e.mac)?.modelo ?? SIN_DATO)),
    porFirmware: contar(eventos.map((e) => evidenciaInicial(e)?.ultimosDiscretos?.firmware ?? identidades.get(e.mac)?.firmware ?? SIN_DATO).map(String)),
    porFrecuencia: contar(frecuencias.map((f) => (f === null || f === undefined ? SIN_DATO : String(f)))),
    porHora: horas.map((n, hora) => ({ hora, eventos: n })),
    apsMasAfectados: [...aps.values()].sort((a, b) => b.eventos - a.eventos || a.mac.localeCompare(b.mac)).slice(0, TOP_APS),
    condiciones,
  };
}

// --- Control: momentos normales de los mismos AP ---

function semillaDe(texto) {
  let h = 2166136261;
  for (let i = 0; i < texto.length; i++) {
    h ^= texto.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

// mulberry32
function prng(semilla) {
  let a = semilla;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Hasta MAX_PARES pares (mac, ts), repetibles para el mismo rango y torre: sin evento del AP en ±1 hora.
// Un evento ocupa desde su inicio hasta su fin (o hasta `hasta`, si sigue abierto). `tope`: último instante elegible (no el futuro).
export function elegirPares({ eventos, desde, hasta, torre, tope = hasta }) {
  const porMac = new Map();
  for (const e of eventos) {
    if (!porMac.has(e.mac)) porMac.set(e.mac, []);
    porMac.get(e.mac).push([e.inicioTs - HORA_MS, (e.finTs ?? hasta) + HORA_MS]);
  }
  const macs = [...porMac.keys()].sort();
  if (!macs.length || !(tope > desde)) return [];
  const azar = prng(semillaDe(`${desde}|${hasta}|${torre ?? ""}`));
  const pares = [];
  for (let intento = 0; intento < MAX_PARES * 10 && pares.length < MAX_PARES; intento++) {
    const mac = macs[Math.floor(azar() * macs.length)];
    const ts = desde + Math.floor(azar() * (tope - desde));
    if (!porMac.get(mac).some(([a, b]) => ts >= a && ts <= b)) pares.push({ mac, ts });
  }
  return pares;
}

// Evalúa los pares en lotes, con las mismas banderas que la evidencia de un evento. Se corta al agotar el
// presupuesto de tiempo: quien llama informa cuántos se usaron.
export async function generarControl({ pares, identidades, repos, reloj, presupuestoMs = PRESUPUESTO_CONTROL_MS }) {
  const inicio = reloj();
  const controles = [];
  for (let i = 0; i < pares.length && reloj() - inicio < presupuestoMs; i += LOTE) {
    const lote = await Promise.all(pares.slice(i, i + LOTE).map(async ({ mac, ts }) => {
      const [previas, franja] = await Promise.all([repos.leerMetricasAntes(mac, ts, METRICAS_PREVIAS), repos.leerMetricasFranja(mac, ts)]);
      const evidencia = armarEvidencia({ inicioTs: ts, metricasPrevias: previas, bandas: calcularBandas(franja), identidad: identidades.get(mac) });
      return banderas(evidencia);
    }));
    controles.push(...lote);
  }
  return controles;
}
