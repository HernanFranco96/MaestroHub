// Funciones puras de la pantalla de AP: rangos, series con huecos, marcas de evento, ejes y tablas.
// Nada aquí dice "causa": los eventos solo coinciden en el tiempo con lo que muestran los gráficos.
import { CLASES } from "./evento.js";
import { formatearAntiguedad } from "./formato.js";

const MIN = 60000;
const HORA = 60 * MIN;
const DIA = 24 * HORA;

export const RANGOS = { "6h": 6 * HORA, "24h": DIA, "7d": 7 * DIA, "10d": 10 * DIA };
export const RANGO_DEFECTO = "24h";
export const PERIODO_CLIENTES_MS = 30000;
export const PERIODO_METRICAS_MS = 5 * MIN;
export const MAX_FILAS_TABLA = 200;
export const MAX_EDAD_ESTADO_MS = 90000;
export const SIN_DATOS = "sin datos";

export const normalizarRango = (v) => (typeof v === "string" && Object.hasOwn(RANGOS, v) ? v : RANGO_DEFECTO);

export const queryRango = (rango, ahora) => `?desde=${ahora - RANGOS[normalizarRango(rango)]}&hasta=${ahora}`;

// Con datos reducidos en el servidor, el paso entre puntos es mayor que el muestreo: se usa la mediana.
export function periodoEfectivo(periodoMs, ts, reducido) {
  if (!reducido || ts.length < 2) return periodoMs;
  const saltos = ts.slice(1).map((t, i) => t - ts[i]).sort((a, b) => a - b);
  return Math.max(periodoMs, saltos[Math.floor(saltos.length / 2)]);
}

// Filas { ts, <serie>, <serie>__solo } para recharts. Entre dos puntos separados por más de 3 períodos se inserta
// una fila con todo en null, para que la línea se corte en lugar de unir los extremos. `<serie>__solo` es true
// para una muestra rodeada de nulos: sin línea que la una, se dibuja como punto.
export function puntosSerie(ts, series, periodoMs) {
  const nombres = Object.keys(series);
  const vacio = (t) => ({ ts: t, ...Object.fromEntries(nombres.flatMap((n) => [[n, null], [`${n}__solo`, false]])) });
  const filas = [];
  ts.forEach((t, i) => {
    if (i > 0 && t - ts[i - 1] > 3 * periodoMs) filas.push(vacio(ts[i - 1] + periodoMs));
    filas.push({ ts: t, ...Object.fromEntries(nombres.map((n) => [n, Number.isFinite(series[n]?.[i]) ? series[n][i] : null])) });
  });
  filas.forEach((f, i) => {
    for (const n of nombres) {
      f[`${n}__solo`] = f[n] !== null && filas[i - 1]?.[n] == null && filas[i + 1]?.[n] == null;
    }
  });
  return filas;
}

export function textoPeriodo(periodoMs, reducido) {
  const t = formatearAntiguedad(periodoMs / 1000);
  return reducido ? `Datos reducidos: un punto cada ${t}.` : `Una muestra cada ${t}.`;
}

// Marcas numeradas (E1, E2...) por orden de inicio. Solo eventos que tocan el rango; el abierto llega hasta el final.
export function eventosAMarcas(eventos, { desde, hasta }) {
  return [...(eventos ?? [])]
    .filter((e) => Number.isFinite(e.inicioTs) && e.inicioTs <= hasta && (e.finTs ?? hasta) >= desde)
    .sort((a, b) => a.inicioTs - b.inicioTs)
    .map((e, i) => ({
      id: e.id,
      numero: i + 1,
      etiqueta: `E${i + 1}`,
      x1: Math.max(e.inicioTs, desde),
      x2: Math.min(e.finTs ?? hasta, hasta),
      texto: `E${i + 1}: ${CLASES[e.clase] ?? "Evento"}${e.finTs == null ? " (abierto)" : ""}`,
      clase: e.clase,
      inicioTs: e.inicioTs,
      finTs: e.finTs ?? null,
      ...(e.inicioIncierto === true ? { inicioIncierto: true } : {}),
    }));
}

const p2 = (n) => String(n).padStart(2, "0");

export function etiquetaEje(ts, rangoMs) {
  if (!Number.isFinite(ts)) return "";
  const d = new Date(ts);
  const hora = `${p2(d.getHours())}:${p2(d.getMinutes())}`;
  return rangoMs > DIA ? `${p2(d.getDate())}/${p2(d.getMonth() + 1)} ${hora}` : hora;
}

const valor = (v) => (typeof v === "string" && v.trim() !== "" ? v : SIN_DATOS);

export function identidadVista(i) {
  const x = i ?? {};
  return [["Nombre", valor(x.nombre)], ["IP", valor(x.ip)], ["Modelo", valor(x.modelo)], ["Firmware", valor(x.firmware)],
    ["Torre", valor(x.torre)], ["Red", valor(x.red)], ["MAC", valor(x.mac)]];
}

// Estado según la última muestra real (`ultimo` de la respuesta, sin reducir). Si es vieja (más de 90 s) o no
// tiene dato, no se presenta.
export function estadoActual(ultimo, ahora) {
  if (!ultimo || !Number.isFinite(ultimo.ts)) return { texto: SIN_DATOS, edadS: null };
  const edadMs = ahora - ultimo.ts;
  const edadS = Math.max(0, Math.floor(edadMs / 1000));
  if (edadMs > MAX_EDAD_ESTADO_MS || typeof ultimo.enLinea !== "boolean") return { texto: SIN_DATOS, edadS };
  return { texto: ultimo.enLinea ? "En línea" : "Sin contacto", edadS };
}

export function filasTabla(filas, max = MAX_FILAS_TABLA) {
  return { filas: filas.slice(-max), recortada: filas.length > max };
}
