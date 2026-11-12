// Parte del AP de una alarma, en columnas, a partir de estado_ap, metricas_ap y transiciones_sm. Pura: sin reloj, base ni red.
import { mediana } from "../comparador/estadistica.js";

export const CAMPOS_METRICAS = ["cpu", "dlTPut", "ulTPut", "frameDl", "retransDl", "dropCount", "rfFreq", "chWidth", "txPower", "dfsSts", "gpsSync", "gpsSats", "rebCnt"];

const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const bool = (v) => (typeof v === "boolean" ? v : null);

// docs: [{ m: [{ ts, clientes, offline, nosta, enLinea, hueco }] }] de estado_ap. Entradas con desde <= ts <= hasta, ascendentes.
export function serieAp(docs, desde, hasta) {
  const entradas = [];
  for (const d of docs ?? []) for (const m of d?.m ?? []) if (num(m?.ts) !== null && m.ts >= desde && m.ts <= hasta) entradas.push(m);
  entradas.sort((a, b) => a.ts - b.ts);
  const ap = { ts: [], clientes: [], offline: [], nosta: [], enLinea: [], hueco: [] };
  let ultimo = null;
  for (const m of entradas) {
    if (m.ts === ultimo) continue;
    ultimo = m.ts;
    ap.ts.push(m.ts);
    ap.clientes.push(num(m.clientes));
    ap.offline.push(num(m.offline));
    ap.nosta.push(num(m.nosta));
    ap.enLinea.push(bool(m.enLinea));
    ap.hueco.push(m.hueco === true);
  }
  return ap;
}

// docs: [{ lstUpd, metricas }] de metricas_ap, ascendentes. `ts` es el lstUpd de cada muestra.
export function serieMetricas(docs) {
  const serie = { ts: [], ...Object.fromEntries(CAMPOS_METRICAS.map((c) => [c, []])) };
  for (const d of docs ?? []) {
    if (num(d?.lstUpd) === null) continue;
    serie.ts.push(d.lstUpd);
    for (const c of CAMPOS_METRICAS) serie[c].push(num(d.metricas?.[c]));
  }
  return serie;
}

// Transiciones de los SM del AP: [[ts, smMac, a, motivo, dnTime]].
export function listaTransiciones(docs) {
  return (docs ?? []).map((t) => [t.ts, t.smMac, t.a ?? null, t.motivo ?? null, t.dnTime ?? null]);
}

// Lo que necesita la lista de alarmas sin leer las series: clientes habituales antes del inicio (la referencia del evento o
// la mediana de [desde, inicio)) y el mínimo desde el inicio.
export function resumenAp(ap, inicio, referencia) {
  const antes = [], despues = [];
  ap.ts.forEach((ts, i) => {
    const v = ap.clientes[i];
    if (v === null) return;
    (ts < inicio ? antes : despues).push(v);
  });
  return {
    clientesAntes: num(referencia) ?? mediana(antes),
    clientesMin: despues.length ? Math.min(...despues) : null,
  };
}
