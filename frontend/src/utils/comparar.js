// Funciones puras de la comparativa de alarmas: series alineadas en la caída (minuto 0), "lo habitual" de cada alarma, modo
// relativo, reducción para dibujar y unión en un eje común. Sin reloj, base ni red. Los valores que no existen nunca se
// inventan: un hueco queda null y las muestras de 5 min no se interpolan.
import { cambiosGuardados, medianaClientes, rangoAlarma } from "./alarma.js";

const MIN = 60000;
export const ANTES_MIN = 360; // el eje arranca 6 h antes de la caída
export const DESPUES_MIN = 60; // y termina 1 h después de la recuperación más larga
export const MAX_PUNTOS = 600; // por serie, para dibujar
export const MAX_ALARMAS = 8;
const PERIODO_METRICAS_MIN = 5;
const PERIODO_AP_MIN = 0.5; // el AP se muestrea cada 30 s
const CORTE_PERIODOS = 3; // más de 3 períodos sin muestras es un corte, igual que puntosSerie en ap.js

const esNum = (v) => typeof v === "number" && Number.isFinite(v);

// modoRelativo: "porcentaje" (valor / habitual × 100, solo con habitual > 0) o "diferencia" (valor − habitual).
// unidadReal / unidadRelativa: lo que muestra cada gráfico. fuente: de dónde sale la serie en el documento de la alarma.
export const PARAMETROS_COMPARAR = [
  { id: "clientes", nombre: "Clientes en línea", fuente: "ap", campo: "clientes", modoRelativo: "porcentaje", unidadReal: "clientes", unidadRelativa: "% de lo habitual", decimales: 0 },
  { id: "retransDl", nombre: "Retransmisión", fuente: "metricas", campo: "retransDl", modoRelativo: "diferencia", unidadReal: "%", unidadRelativa: "Δ pts", decimales: 1, escalon: PERIODO_METRICAS_MIN },
  { id: "snr", nombre: "SNR de los clientes", fuente: "radio", campo: "dlSNR", modoRelativo: "diferencia", unidadReal: "dB", unidadRelativa: "Δ dB", decimales: 0 },
  { id: "rssi", nombre: "RSSI de los clientes", fuente: "radio", campo: "dlRSSI", modoRelativo: "diferencia", unidadReal: "dBm", unidadRelativa: "Δ dB", decimales: 0 },
  { id: "frameDl", nombre: "Uso del canal", fuente: "metricas", campo: "frameDl", modoRelativo: "porcentaje", unidadReal: "%", unidadRelativa: "% de lo habitual", decimales: 1, escalon: PERIODO_METRICAS_MIN },
  { id: "dlTPut", nombre: "Tráfico de bajada", fuente: "metricas", campo: "dlTPut", modoRelativo: "porcentaje", unidadReal: "Mb/s", unidadRelativa: "% de lo habitual", decimales: 1, factor: 0.001, escalon: PERIODO_METRICAS_MIN },
  { id: "cpu", nombre: "CPU", fuente: "metricas", campo: "cpu", modoRelativo: "porcentaje", unidadReal: "%", unidadRelativa: "% de lo habitual", decimales: 0, escalon: PERIODO_METRICAS_MIN },
  { id: "dropCount", nombre: "Paquetes descartados", fuente: "metricas", campo: "dropCount", modoRelativo: "diferencia", unidadReal: "cuenta", unidadRelativa: "Δ", decimales: 0, escalon: PERIODO_METRICAS_MIN },
];
const PARAMETRO = Object.fromEntries(PARAMETROS_COMPARAR.map((p) => [p.id, p]));

// Parámetros discretos: se marcan donde cambian, no se dibujan como curva.
export const DISCRETOS_COMPARAR = [
  { campo: "rfFreq", nombre: "Frecuencia" },
  { campo: "txPower", nombre: "Potencia" },
  { campo: "gpsSync", nombre: "GPS" },
  { campo: "rebCnt", nombre: "Reinicios del AP" },
];

// 8 colores fijos y distinguibles (paleta apta para daltonismo, oscurecida para pasar 3:1 sobre la tarjeta), definidos en
// tema.css. Los últimos cuatro además van con trazo punteado: la leyenda lleva el nombre, el color nunca es lo único.
export const colorAlarma = (i) => `var(--color-alarma-${(Math.abs(Math.trunc(i)) % MAX_ALARMAS) + 1})`;
export const trazoAlarma = (i) => (Math.abs(Math.trunc(i)) % MAX_ALARMAS >= 4 ? "6 3" : undefined);

function mediana(valores) {
  const v = valores.filter(esNum).sort((a, b) => a - b);
  if (!v.length) return null;
  const m = v.length >> 1;
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
}

// Serie cruda { ts, v } (ms epoch) de un parámetro, sin tocar. Se guarda por alarma: SNR y RSSI recorren a los clientes.
const CACHE = new WeakMap();
function crudo(alarma, id) {
  const p = PARAMETRO[id];
  if (!p || !alarma || typeof alarma !== "object") return { ts: [], v: [] };
  let porId = CACHE.get(alarma);
  if (!porId) CACHE.set(alarma, (porId = new Map()));
  if (porId.has(id)) return porId.get(id);
  let r;
  if (p.fuente === "ap") r = { ts: alarma.ap?.ts ?? [], v: alarma.ap?.[p.campo] ?? [] };
  else if (p.fuente === "metricas") r = { ts: alarma.metricas?.ts ?? [], v: alarma.metricas?.[p.campo] ?? [] };
  else r = { ts: alarma.ap?.ts ?? [], v: medianaClientes(alarma, p.campo) };
  r = { ts: r.ts, v: r.ts.map((_, i) => (esNum(r.v[i]) ? r.v[i] : null)) };
  porId.set(id, r);
  return r;
}

// { t: minutos relativos al inicio (0 = la caída), v }. Sin inicio o sin datos: vacío.
export function alinear(alarma, id) {
  const inicio = alarma?.inicioTs;
  if (!esNum(inicio)) return { t: [], v: [] };
  const { ts, v } = crudo(alarma, id);
  return { t: ts.map((x) => (x - inicio) / MIN), v: [...v] };
}

// Lo habitual: mediana del parámetro en [inicio − 6 h, inicio). null si no hay ninguna muestra con valor.
export function habitual(alarma, id) {
  const inicio = alarma?.inicioTs;
  if (!esNum(inicio)) return null;
  const { ts, v } = crudo(alarma, id);
  const antes = [];
  ts.forEach((x, i) => { if (x >= inicio - ANTES_MIN * MIN && x < inicio && esNum(v[i])) antes.push(v[i]); });
  return mediana(antes);
}

// Porcentaje: habitual ≤ 0 o null deja todo en null (sin referencia). Diferencia: solo exige que exista la mediana.
export function relativo(serie, habitualValor, modo) {
  const lista = serie ?? [];
  if (!esNum(habitualValor) || (modo === "porcentaje" && habitualValor <= 0)) return lista.map(() => null);
  return lista.map((x) => {
    if (!esNum(x)) return null;
    return modo === "porcentaje" ? (x / habitualValor) * 100 : x - habitualValor;
  });
}

// Serie lista para comparar { t, v, sinReferencia, escalon }. "real": valores en la unidad del gráfico; "relativo": respecto de lo
// habitual de esa misma alarma. sinReferencia: no hay datos (real) o no hay con qué comparar (relativo): no se dibuja.
export function serieComparable(alarma, id, modo) {
  const p = PARAMETRO[id];
  const { t, v } = alinear(alarma, id);
  const hayDatos = v.some(esNum);
  const base = { t, escalon: p?.escalon, periodo: p?.escalon ?? PERIODO_AP_MIN };
  if (!p) return { ...base, v: v.map(() => null), sinReferencia: true };
  if (modo !== "relativo") {
    const f = p.factor ?? 1;
    return { ...base, v: v.map((x) => (esNum(x) ? x * f : null)), sinReferencia: !hayDatos };
  }
  const hab = habitual(alarma, id);
  const sin = !hayDatos || !esNum(hab) || (p.modoRelativo === "porcentaje" && hab <= 0);
  return { ...base, v: sin ? v.map(() => null) : relativo(v, hab, p.modoRelativo), sinReferencia: sin };
}

// Reduce una serie al eje para dibujar: recorta lo que cae fuera y promedia por intervalos de como mucho MAX_PUNTOS por eje.
// Un intervalo sin ningún valor queda null (el hueco se ve como corte). Si la serie trae `periodo` (min), un tramo de más de 3 períodos
// (o 3 intervalos, el mayor) sin muestras recibe un null de corte: faltan datos, no se unen los extremos. Conserva `escalon`.
export function reducir(serie, { desde, hasta }) {
  const paso = Math.max(1, Math.ceil((hasta - desde) / MAX_PUNTOS));
  const grupos = new Map();
  (serie?.t ?? []).forEach((t, i) => {
    if (!(t >= desde && t <= hasta)) return;
    const clave = Math.floor(t / paso) * paso;
    const g = grupos.get(clave) ?? { suma: 0, n: 0 };
    const x = serie.v[i];
    if (esNum(x)) { g.suma += x; g.n++; }
    grupos.set(clave, g);
  });
  const claves = [...grupos.keys()].sort((a, b) => a - b);
  const out = { t: [], v: [] };
  const paso1 = Math.max(serie?.periodo ?? 0, paso);
  claves.forEach((k, i) => {
    if (serie?.periodo !== undefined && i > 0 && k - claves[i - 1] > CORTE_PERIODOS * paso1) { out.t.push(claves[i - 1] + paso1); out.v.push(null); }
    out.t.push(k);
    out.v.push(grupos.get(k).n ? grupos.get(k).suma / grupos.get(k).n : null);
  });
  if (serie?.escalon !== undefined) out.escalon = serie.escalon;
  return out;
}

// Filas { t, s0, s1, ... } sobre la unión de los instantes de todas las series. Un instante en el que una serie no tiene muestra
// es null: no se interpola. Con `escalon` (minutos), la última muestra de esa serie se mantiene dentro de su período (una lectura de
// 5 min vale esos 5 min) para dibujarla como escalón; un null real (hueco) no se rellena y, pasado el período, vuelve a null.
export function unirParaGrafico(series) {
  const lista = series ?? [];
  const instantes = [...new Set(lista.flatMap((s) => s?.t ?? []))].sort((a, b) => a - b);
  const columnas = lista.map((s) => {
    const t = s?.t ?? [];
    const v = s?.v ?? [];
    const porT = new Map(t.map((x, i) => [x, esNum(v[i]) ? v[i] : null]));
    let k = -1;
    return instantes.map((x) => {
      if (porT.has(x)) return porT.get(x);
      if (!s?.escalon) return null;
      while (k + 1 < t.length && t[k + 1] <= x) k++;
      return k >= 0 && x - t[k] < s.escalon && esNum(v[k]) ? v[k] : null;
    });
  });
  return instantes.map((t, i) => ({ t, ...Object.fromEntries(columnas.map((c, j) => [`s${j}`, c[i]])) }));
}

// Qué ids hay que pedir ahora: los que no están listos ni dados por no encontrados y no tienen un pedido en vuelo. Un id que quedó
// "cargando" sin pedido en vuelo (se cortó) se vuelve a pedir: nunca se queda colgado. `estado`: { id: { estado } }; `enVuelo`: Set.
export function idsPorPedir(ids, estado, enVuelo) {
  return (ids ?? []).filter((id) => !enVuelo.has(id) && estado?.[id]?.estado !== "lista" && estado?.[id]?.estado !== "no_encontrada");
}

// Todo lo que dibuja un gráfico: { filas, series: [{ sinReferencia, dibujada }], unidad, modoRelativo }. `series[j]` es la alarma j y su
// columna en las filas es `s${j}`; una alarma sin referencia (o sin datos) no entra al gráfico: su columna queda en null.
export function vistaParametro(alarmas, id, modo, eje) {
  const p = PARAMETRO[id];
  const series = (alarmas ?? []).map((a) => {
    const c = serieComparable(a, id, modo);
    return { sinReferencia: c.sinReferencia, dibujada: !c.sinReferencia, datos: c.sinReferencia ? { t: [], v: [] } : reducir(c, eje) };
  });
  return {
    filas: unirParaGrafico(series.map((x) => x.datos)),
    series: series.map(({ sinReferencia, dibujada }) => ({ sinReferencia, dibujada })),
    unidad: modo === "relativo" ? p?.unidadRelativa : p?.unidadReal,
    modoRelativo: p?.modoRelativo ?? null,
  };
}

// Eje común { desde, hasta } en minutos: de −6 h a +1 h después de la recuperación más larga (la que más dura manda). Una alarma
// sin fin llega hasta donde hay datos. Nunca pasa de lo guardado.
export function ejeComparar(alarmas) {
  let hasta = DESPUES_MIN;
  for (const a of alarmas ?? []) {
    if (!esNum(a?.inicioTs)) continue;
    const guardado = (rangoAlarma(a).hasta - a.inicioTs) / MIN;
    const fin = esNum(a.finTs) ? Math.min((a.finTs - a.inicioTs) / MIN + DESPUES_MIN, esNum(a.hasta) ? (a.hasta - a.inicioTs) / MIN : Infinity) : guardado;
    if (esNum(fin)) hasta = Math.max(hasta, fin);
  }
  return { desde: -ANTES_MIN, hasta };
}

// Cambios de los parámetros discretos de una alarma: [{ campo, nombre, antes, despues, t (min relativos) }], en orden de tiempo.
export function marcasDiscretas(alarma) {
  const inicio = alarma?.inicioTs;
  if (!esNum(inicio)) return [];
  const nombres = Object.fromEntries(DISCRETOS_COMPARAR.map((d) => [d.campo, d.nombre]));
  return cambiosGuardados(alarma)
    .filter((c) => nombres[c.campo] && esNum(c.ts))
    .map((c) => ({ campo: c.campo, nombre: nombres[c.campo], antes: c.antes, despues: c.despues, t: (c.ts - inicio) / MIN }))
    .sort((a, b) => a.t - b.t);
}

// Ids de la URL: sin repetidos ni vacíos, como mucho MAX_ALARMAS.
export function idsDeUrl(texto) {
  const lista = String(texto ?? "").split(",").map((x) => x.trim()).filter(Boolean);
  return [...new Set(lista)].slice(0, MAX_ALARMAS);
}

// Lugar (color y trazo) de cada alarma: lo conserva mientras siga elegida, aunque se quiten otras; una nueva toma el primero
// libre. Devuelve el mismo objeto si no cambió nada.
export function asignarLugares(previos, ids) {
  const lugares = Object.fromEntries((ids ?? []).filter((id) => Object.hasOwn(previos ?? {}, id)).map((id) => [id, previos[id]]));
  const usados = new Set(Object.values(lugares));
  for (const id of ids ?? []) {
    if (Object.hasOwn(lugares, id)) continue;
    let i = 0;
    while (usados.has(i)) i++;
    usados.add(i);
    lugares[id] = i;
  }
  const claves = Object.keys(lugares);
  return previos && claves.length === Object.keys(previos).length && claves.every((k) => previos[k] === lugares[k]) ? previos : lugares;
}

// De la lista agrupada de alarmas a lo que se puede comparar: eventos de un AP. Una de torre se abre en sus AP.
export function candidatas(filas) {
  return (filas ?? []).flatMap((v) => {
    const comun = { inicioTs: v.inicioTs, causa: v.causa ?? null, estado: v.estado };
    if (v.alcance === "ap") return v.eventoIds?.[0] ? [{ ...comun, id: v.eventoIds[0], nombre: v.nombre, torre: v.torre ?? null }] : [];
    return (v.aps ?? []).filter((a) => a.eventoId).map((a) => ({ ...comun, id: a.eventoId, nombre: a.nombre ?? a.mac, torre: v.alcance === "torre" ? v.nombre : null }));
  });
}
