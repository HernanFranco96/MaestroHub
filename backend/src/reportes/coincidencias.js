// Reporte de coincidencias: ¿el patrón se repite? Compara lo que había en los AP antes de los eventos con lo que
// había en momentos normales. Una coincidencia no es una causa: nada aquí afirma causalidad.
import { CAMPOS_DISCRETOS, armarEvidencia, banderas, calcularBandas } from "../comparador/evidencia.js";

export const ZONA = "America/Argentina/Buenos_Aires";
export const MIN_CASOS = 10;
export const MIN_CONTROLES = 50;
export const DIFERENCIA_PUNTOS = 20;
export const P_MAXIMO = 0.01;
export const MAX_PARES = 200;
export const PRESUPUESTO_CONTROL_MS = 20000;
export const TOP_APS = 20;
const HORA_MS = 3600000;
const VENTANA_CAMBIOS_MS = 30 * 60000; // cambios discretos: desde 30 min antes del inicio, igual para casos y controles
const MAX_ANTIGUEDAD_METRICA_MS = 30 * 60000;
const METRICAS_PREVIAS = 40;
const MAX_INTENTOS = MAX_PARES * 10;
const LOTE = 4;
const SIN_DATO = "sin dato";

export const NOTAS = {
  normales: "Períodos normales: momentos sin evento de los mismos AP con eventos en el rango; no incluye AP sin eventos.",
  conteos: "Cantidad de eventos, sin comparar con cuántos AP hay de cada tipo.",
  // El evento se define por la caída de clientes: compararla con lo normal sería circular.
  circulares: "Clientes en línea y clientes registrados (nosta) no se comparan: el evento se define por esa caída. El cambio de firmware tampoco: se muestra aparte, por firmware.",
};

const pct = (n, total) => (total > 0 ? Math.round((1000 * n) / total) / 10 : null);

// --- Fisher exacto bilateral ---
// Tabla [[a, b], [c, d]]: suma de las probabilidades de las tablas con los mismos márgenes y no más probables que la observada.
const logFact = [0];
const lf = (n) => {
  for (let i = logFact.length; i <= n; i++) logFact.push(logFact[i - 1] + Math.log(i));
  return logFact[n];
};
export function fisherBilateral(a, b, c, d) {
  const f1 = a + b, f2 = c + d, c1 = a + c, total = f1 + f2;
  if (total === 0) return 1;
  const logP = (x) => lf(f1) + lf(f2) + lf(c1) + lf(total - c1) - lf(total) - lf(x) - lf(f1 - x) - lf(c1 - x) - lf(f2 - c1 + x);
  const observada = Math.exp(logP(a));
  let p = 0;
  for (let x = Math.max(0, c1 - f2); x <= Math.min(f1, c1); x++) {
    const q = Math.exp(logP(x));
    if (q <= observada * (1 + 1e-7)) p += q;
  }
  return Math.min(1, p);
}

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

// casos y controles: un vector de banderas por caso. `distingue` exige 20 puntos de diferencia, 10 casos, 50 controles
// (contando solo donde la condición se evaluó) y Fisher exacto bilateral con p < 0,01. Con menos casos o controles,
// `pocosCasos` y nunca `distingue`. Se devuelve `p`.
export function compararConControl(casos, controles) {
  const enCasos = tabular(casos);
  const enControl = tabular(controles);
  const condiciones = [...new Set([...enCasos.keys(), ...enControl.keys()])].sort();
  return condiciones.map((condicion) => {
    const e = enCasos.get(condicion) ?? { n: 0, total: 0 };
    const c = enControl.get(condicion) ?? { n: 0, total: 0 };
    const hayAmbos = e.total > 0 && c.total > 0;
    const pocosCasos = e.total < MIN_CASOS || c.total < MIN_CONTROLES;
    const diferencia = hayAmbos ? Math.abs((100 * e.n) / e.total - (100 * c.n) / c.total) : 0;
    const p = hayAmbos ? fisherBilateral(e.n, e.total - e.n, c.n, c.total - c.n) : null;
    return {
      condicion,
      enEventos: { ...e, pct: pct(e.n, e.total) },
      enNormal: { ...c, pct: pct(c.n, c.total) },
      p,
      distingue: !pocosCasos && diferencia >= DIFERENCIA_PUNTOS - 1e-9 && p < P_MAXIMO,
      pocosCasos,
    };
  });
}

// --- Hora local ---
const formatoHora = new Intl.DateTimeFormat("en-GB", { timeZone: ZONA, hour: "2-digit", hourCycle: "h23" });
export const horaLocal = (ts) => Number(formatoHora.format(new Date(ts)));

// --- Banderas del reporte ---

// Se descartan clientesOnline y nosta (circulares: el evento es esa caída) y firmware (su cambio se ve por firmware).
const NO_COMPARABLES = new Set(["nosta_fuera", "clientesOnline_fuera"]);

// Las mismas para un evento y para un punto de control. `cambio_X` se evalúa donde el AP tiene valor de X (no solo
// donde hubo cambio) y es activa si hubo un cambio desde 30 min antes del inicio.
export function banderasReporte(evidencia, inicioTs) {
  if (!evidencia) return [];
  const deValores = banderas({ valores: evidencia.valores }).filter((b) => !NO_COMPARABLES.has(b.condicion));
  const desde = inicioTs - VENTANA_CAMBIOS_MS;
  const deCambios = CAMPOS_DISCRETOS
    .filter((campo) => campo !== "firmware" && evidencia.ultimosDiscretos?.[campo] != null)
    .map((campo) => ({
      condicion: `cambio_${campo}`,
      activa: (evidencia.cambiosDiscretos ?? []).some((c) => c.campo === campo && c.ts >= desde),
    }));
  return [...deValores, ...deCambios];
}

// --- Casos y conteos ---

const episodioInicial = (e) => (Array.isArray(e.episodios) ? e.episodios.find((ep) => ep?.evidencia) ?? null : null);
const evidenciaInicial = (e) => episodioInicial(e)?.evidencia ?? null;

// Banderas del inicio del evento (el primer episodio que conserva evidencia). Sin evidencia, ninguna.
function banderasDeEvento(e) {
  const ep = episodioInicial(e);
  return ep ? banderasReporte(ep.evidencia, ep.inicioTs ?? e.inicioTs) : [];
}

const primero = (a, b) => a.inicioTs - b.inicioTs || String(a.mac).localeCompare(String(b.mac));

// Un incidente cuenta una vez y su vector es el de su primer evento (menor inicioTs, desempate por mac): unir los de
// todos sus AP lo compararía, con 13 AP, contra un solo punto de control.
export function vectoresDeCasos(eventos) {
  const grupos = new Map();
  for (const e of eventos) {
    const clave = e.incidenteId ?? `evento|${e._id}`;
    if (!grupos.has(clave)) grupos.set(clave, []);
    grupos.get(clave).push(e);
  }
  // Un AP que ya estaba caído (inicio incierto) no representa al incidente si hay uno que se vio caer.
  const incierto = (e) => (e.inicioIncierto === true ? 1 : 0);
  return [...grupos.values()].map((lista) => banderasDeEvento([...lista].sort((a, b) => incierto(a) - incierto(b) || primero(a, b))[0]));
}

function contar(claves) {
  const m = new Map();
  for (const k of claves) m.set(k, (m.get(k) ?? 0) + 1);
  return [...m].map(([clave, eventos]) => ({ clave, eventos })).sort((a, b) => b.eventos - a.eventos || a.clave.localeCompare(b.clave, "es"));
}

// Firmware al abrir el evento (congelado en la evidencia); si el evento no lo tiene, el del AP hoy, rotulado como tal.
function firmwareDe(e, identidades) {
  const ev = evidenciaInicial(e);
  const congelado = ev?.firmware ?? ev?.ultimosDiscretos?.firmware;
  if (congelado != null) return String(congelado);
  const actual = identidades.get(e.mac)?.firmware;
  return actual != null ? `${actual} (firmware actual del AP)` : SIN_DATO;
}

// identidades: Map mac → documento de aps.
export function armarReporte({ eventos, identidades, controles }) {
  const vectores = vectoresDeCasos(eventos);
  const horas = Array.from({ length: 24 }, () => 0);
  // Sin los de inicio incierto: su hora no es la de la caída.
  for (const e of eventos) if (Number.isFinite(e.inicioTs) && e.inicioIncierto !== true) horas[horaLocal(e.inicioTs)]++;
  const aps = new Map();
  for (const e of eventos) {
    const a = aps.get(e.mac) ?? { mac: e.mac, nombre: e.nombreAp ?? identidades.get(e.mac)?.nombre ?? e.mac, eventos: 0 };
    a.eventos++;
    aps.set(e.mac, a);
  }
  return {
    casos: vectores.length,
    eventos: eventos.length,
    episodios: eventos.reduce((s, e) => s + (Array.isArray(e.episodios) ? e.episodios.length : 1), 0),
    porTorre: contar(eventos.map((e) => e.torre ?? SIN_DATO)),
    porModelo: contar(eventos.map((e) => identidades.get(e.mac)?.modelo ?? SIN_DATO)),
    porFirmware: contar(eventos.map((e) => firmwareDe(e, identidades))),
    porFrecuencia: contar(eventos.map((e) => evidenciaInicial(e)?.ultimosDiscretos?.rfFreq).map((f) => (f === null || f === undefined ? SIN_DATO : String(f)))),
    porHora: horas.map((n, hora) => ({ hora, eventos: n })),
    apsMasAfectados: [...aps.values()].sort((a, b) => b.eventos - a.eventos || a.mac.localeCompare(b.mac)).slice(0, TOP_APS),
    condiciones: compararConControl(vectores, controles),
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

// Hasta MAX_PARES pares (mac, ts), repetibles para el mismo rango y torre. El AP sale de sortear un evento (los AP con
// más eventos pesan más, como en los casos). El instante se sortea en todo [desde, hasta] y se descarta si pasa de `tope`
// (no el futuro): así un `hasta` futuro no cambia la secuencia. No puede haber evento del AP a ±1 hora; `vecinos` son
// eventos fuera del rango que lo tocan. Un evento ocupa desde su inicio hasta su fin, o hasta `hasta` si sigue abierto.
export function elegirPares({ eventos, vecinos = [], desde, hasta, torre, tope = hasta }) {
  if (!eventos.length || !(hasta > desde)) return [];
  const ocupado = new Map();
  for (const e of [...eventos, ...vecinos]) {
    if (!ocupado.has(e.mac)) ocupado.set(e.mac, []);
    ocupado.get(e.mac).push([e.inicioTs - HORA_MS, (e.finTs ?? hasta) + HORA_MS]);
  }
  const orden = [...eventos].sort(primero);
  const azar = prng(semillaDe(`${desde}|${hasta}|${torre ?? ""}`));
  const pares = [];
  for (let intento = 0; intento < MAX_INTENTOS && pares.length < MAX_PARES; intento++) {
    const mac = orden[Math.floor(azar() * orden.length)].mac;
    const ts = desde + Math.floor(azar() * (hasta - desde));
    if (ts <= tope && !ocupado.get(mac).some(([a, b]) => ts >= a && ts <= b)) pares.push({ mac, ts });
  }
  return pares;
}

// Evalúa los pares en lotes, con las mismas banderas que la evidencia de un evento. `inicio` es cuando empezó el cálculo
// del reporte: el presupuesto incluye lo ya gastado leyendo, y se comprueba antes de cada lote. Un par que falla (por
// ejemplo, tiempo agotado) se saltea; uno sin métrica de menos de 30 min o sin ninguna bandera se descarta.
// `controles` solo trae los pares con al menos una bandera.
export async function generarControl({ pares, identidades, repos, reloj, inicio, presupuestoMs = PRESUPUESTO_CONTROL_MS, logger }) {
  const controles = [];
  let consultados = 0, fallidos = 0, descartados = 0;
  const evaluar = async ({ mac, ts }) => {
    const previas = await repos.leerMetricasAntes(mac, ts, METRICAS_PREVIAS);
    const ultima = Math.max(-Infinity, ...previas.map((m) => m.lstUpd).filter(Number.isFinite));
    if (!(ts - ultima <= MAX_ANTIGUEDAD_METRICA_MS)) return null;
    const franja = await repos.leerMetricasFranja(mac, ts);
    const evidencia = armarEvidencia({ inicioTs: ts, metricasPrevias: previas, bandas: calcularBandas(franja), identidad: identidades.get(mac) });
    return banderasReporte(evidencia, ts);
  };
  for (let i = 0; i < pares.length && reloj() - inicio < presupuestoMs; i += LOTE) {
    const lote = pares.slice(i, i + LOTE);
    const resultados = await Promise.allSettled(lote.map(evaluar));
    consultados += lote.length;
    for (const r of resultados) {
      if (r.status === "rejected") {
        fallidos++;
        logger?.warn({ err: r.reason }, "Reporte: un período normal falló y se salteó");
      } else if (r.value?.length) controles.push(r.value);
      else descartados++;
    }
  }
  return { controles, consultados, fallidos, descartados };
}
