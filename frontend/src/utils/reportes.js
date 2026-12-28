// Ayudas puras de la pantalla de Reportes: fechas, URL y las frases de lectura. Nada aquí habla de causas.
import { inicioDiaBA, partesBA } from "./zonaBA.js";
const DIA_MS = 86400000;
export const MAX_DIAS = 90;

const dos = (n) => String(n).padStart(2, "0");
export const fechaInput = (ts) => {
  const { a, m, d } = partesBA(ts);
  return `${a}-${dos(m)}-${dos(d)}`;
};

// Últimos 30 días, incluido hoy, en fechas locales para los <input type="date">.
export function rangoPorDefecto(ahoraMs) {
  return { desde: fechaInput(ahoraMs - 29 * DIA_MS), hasta: fechaInput(ahoraMs) };
}

function partes(texto) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(texto ?? "");
  if (!m) return null;
  const [a, mes, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const f = new Date(Date.UTC(a, mes - 1, d));
  return f.getUTCFullYear() === a && f.getUTCMonth() === mes - 1 && f.getUTCDate() === d ? [a, mes, d] : null;
}

// Fechas "AAAA-MM-DD" → { desde, hasta } en ms: desde el inicio del primer día hasta el final del último, hora de Buenos Aires.
// Con un problema devuelve { error } en castellano.
export function fechasARango(desdeTexto, hastaTexto) {
  const a = partes(desdeTexto);
  const b = partes(hastaTexto);
  if (!a || !b) return { error: "Elegí una fecha desde y una fecha hasta válidas." };
  const desde = inicioDiaBA(a[0], a[1], a[2]);
  const hasta = inicioDiaBA(b[0], b[1], b[2] + 1) - 1;
  if (desde > hasta) return { error: "La fecha desde no puede ser posterior a la fecha hasta." };
  if (hasta - desde > MAX_DIAS * DIA_MS) return { error: `El rango máximo es de ${MAX_DIAS} días.` };
  return { desde, hasta };
}

export function urlReporte({ desde, hasta, torre }, csv = false) {
  const q = new URLSearchParams({ desde: String(desde), hasta: String(hasta) });
  if (torre) q.set("torre", torre);
  return `/api/reportes/coincidencias${csv ? ".csv" : ""}?${q}`;
}

export const pctTexto = (p) => (Number.isFinite(p) ? `${String(p).replace(".", ",")} %` : "sin dato");

const NOMBRES = {
  cpu: "CPU", dlTPut: "Throughput de bajada", ulTPut: "Throughput de subida", frameDl: "Utilización de trama de bajada",
  retransDl: "Retransmisión de bajada", dropCount: "Descartes", gpsSats: "Satélites GPS", nosta: "Clientes registrados (nosta)",
  clientesOnline: "Clientes en línea", rfFreq: "Frecuencia", chWidth: "Ancho de canal", txPower: "Potencia de transmisión",
  dfsSts: "Estado DFS", gpsSync: "Sincronismo GPS", rebCnt: "Reinicios", firmware: "Firmware",
};

// Rótulos de cambio que no salen de bajar a minúsculas el nombre (siglas).
const CAMBIOS = { rebCnt: "Cambio en contador de reinicios", dfsSts: "Cambio de estado DFS", gpsSync: "Cambio de sincronismo GPS" };

// "cpu_fuera" → "CPU fuera de lo normal"; "cambio_rfFreq" → "Cambio de frecuencia".
export function nombreCondicion(condicion) {
  const c = String(condicion);
  if (c.endsWith("_fuera")) {
    const campo = c.slice(0, -"_fuera".length);
    return `${NOMBRES[campo] ?? campo} fuera de lo normal`;
  }
  if (c.startsWith("cambio_")) {
    const campo = c.slice("cambio_".length);
    if (CAMBIOS[campo]) return CAMBIOS[campo];
    return `Cambio de ${(NOMBRES[campo] ?? campo).toLowerCase()}`;
  }
  return c;
}

// "Coincide en X de Y eventos (P %) y en A de B períodos normales (Q %)." y una lectura: distingue, no distingue o pocos casos.
export function lecturaCondicion(c) {
  if (c.pocosCasos) return "Pocos casos: no concluyente.";
  if (!c.distingue) return "No distingue.";
  // La diferencia puede ir en cualquier sentido: se dice cuál, y que puede ser azar, sin sugerir un motivo.
  const mas = c.enEventos.pct >= c.enNormal.pct;
  return `Aparece ${mas ? "más" : "menos"} en los eventos que en períodos normales, con ${c.enEventos.total} casos. Puede ser azar; no explica por qué.`;
}

export function fraseCondicion(c) {
  const e = c.enEventos;
  const n = c.enNormal;
  return `Coincide en ${e.n} de ${e.total} eventos (${pctTexto(e.pct)}) y en ${n.n} de ${n.total} períodos normales (${pctTexto(n.pct)}). ${lecturaCondicion(c)}`;
}

// Primero lo que distingue a los eventos, después lo que no y al final lo que tiene pocos casos; dentro de cada grupo, el orden de la API.
const grupo = (c) => (c.pocosCasos ? 2 : c.distingue ? 0 : 1);
export const ordenarCondiciones = (condiciones) => [...(condiciones ?? [])].sort((a, b) => grupo(a) - grupo(b));

// Filas del gráfico, de mayor a menor y con tope; "y N más" no se dibuja, la tabla trae todas.
export function filasGrafico(items, tope = 15) {
  return (items ?? []).slice(0, tope).map((i) => ({ nombre: String(i.clave), eventos: i.eventos }));
}

export const filasHora = (porHora) => (porHora ?? []).map((h) => ({ nombre: `${dos(h.hora)} h`, eventos: h.eventos }));
