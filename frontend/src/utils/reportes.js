// Ayudas puras de la pantalla de Reportes: fechas, URL y las frases de lectura. Nada aquí habla de causas.
const DIA_MS = 86400000;
export const MAX_DIAS = 90;

const dos = (n) => String(n).padStart(2, "0");
export const fechaInput = (ts) => {
  const d = new Date(ts);
  return `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())}`;
};

// Últimos 30 días, incluido hoy, en fechas locales para los <input type="date">.
export function rangoPorDefecto(ahoraMs) {
  return { desde: fechaInput(ahoraMs - 29 * DIA_MS), hasta: fechaInput(ahoraMs) };
}

function partes(texto) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(texto ?? "");
  if (!m) return null;
  const [a, mes, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const f = new Date(a, mes - 1, d);
  return f.getFullYear() === a && f.getMonth() === mes - 1 && f.getDate() === d ? [a, mes, d] : null;
}

// Fechas "AAAA-MM-DD" → { desde, hasta } en ms: desde el inicio del primer día hasta el final del último, hora local.
// Con un problema devuelve { error } en castellano.
export function fechasARango(desdeTexto, hastaTexto) {
  const a = partes(desdeTexto);
  const b = partes(hastaTexto);
  if (!a || !b) return { error: "Elegí una fecha desde y una fecha hasta válidas." };
  const desde = new Date(a[0], a[1] - 1, a[2]).getTime();
  const hasta = new Date(b[0], b[1] - 1, b[2] + 1).getTime() - 1;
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
  dfsSts: "Estado DFS", gpsSync: "Sincronía GPS", rebCnt: "Reinicios", firmware: "Firmware",
};

// "cpu_fuera" → "CPU fuera de lo normal"; "cambio_rfFreq" → "Cambio de frecuencia".
export function nombreCondicion(condicion) {
  const c = String(condicion);
  if (c.endsWith("_fuera")) {
    const campo = c.slice(0, -"_fuera".length);
    return `${NOMBRES[campo] ?? campo} fuera de lo normal`;
  }
  if (c.startsWith("cambio_")) {
    const campo = c.slice("cambio_".length);
    return `Cambio de ${(NOMBRES[campo] ?? campo).toLowerCase()}`;
  }
  return c;
}

// "Coincide en X de Y eventos (P %) y en A de B períodos normales (Q %)." y una lectura: distingue, no distingue o pocos casos.
export function lecturaCondicion(c) {
  if (c.pocosCasos) return "Pocos casos: no concluyente.";
  if (!c.distingue) return "No distingue.";
  // La diferencia puede ir en cualquier sentido: se dice cuál, sin sugerir un motivo.
  return c.enEventos.pct < c.enNormal.pct ? "Aparece menos antes de los eventos." : "Aparece más antes de los eventos.";
}

export function fraseCondicion(c) {
  const e = c.enEventos;
  const n = c.enNormal;
  return `Coincide en ${e.n} de ${e.total} eventos (${pctTexto(e.pct)}) y en ${n.n} de ${n.total} períodos normales (${pctTexto(n.pct)}). ${lecturaCondicion(c)}`;
}

// Filas del gráfico, de mayor a menor y con tope; "y N más" no se dibuja, la tabla trae todas.
export function filasGrafico(items, tope = 15) {
  return (items ?? []).slice(0, tope).map((i) => ({ nombre: String(i.clave), eventos: i.eventos }));
}

export const filasHora = (porHora) => (porHora ?? []).map((h) => ({ nombre: `${dos(h.hora)} h`, eventos: h.eventos }));
