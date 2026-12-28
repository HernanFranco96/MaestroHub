// Evidencia de un evento: que era distinto en el AP al iniciar, y confirmacion al volver. Funciones puras.
import { banda as calcularBanda } from "./estadistica.js";

const CAMPOS_NUMERICOS = ["cpu", "dlTPut", "ulTPut", "frameDl", "retransDl", "dropCount", "gpsSats"];
const CAMPOS_SUPERIORES = ["nosta", "clientesOnline"];
export const CAMPOS_DISCRETOS = ["rfFreq", "chWidth", "txPower", "dfsSts", "gpsSync", "rebCnt", "firmware"];
// Un cambio discreto coincide con un evento si fue desde 30 min antes de su inicio (reportes y motivo de la vista).
export const VENTANA_CAMBIOS_MS = 30 * 60000;
const MUESTRAS_SERIE = 10;
const MIN_REFERENCIA = 20;
const FACTOR_IQR = 1.5;
const CAIDA_NOSTA = 0.3;
const SUBIDA_DROPCOUNT = 5;

const num = (v) => (Number.isFinite(v) ? v : null);

// Valor de un campo en un documento de metricas: nivel superior o dentro de `metricas`.
function leer(doc, campo) {
  if (CAMPOS_SUPERIORES.includes(campo)) return doc?.[campo] ?? null;
  if (campo === "firmware") return doc?.firmware ?? doc?.metricas?.firmware ?? null;
  return doc?.metricas?.[campo] ?? null;
}

// Muestras distintas por lstUpd (la primera gana), ascendente.
function distintasAscendente(metricas) {
  const vistos = new Set();
  const out = [];
  for (const d of metricas ?? []) {
    if (!d || !Number.isFinite(d.lstUpd) || vistos.has(d.lstUpd)) continue;
    vistos.add(d.lstUpd);
    out.push(d);
  }
  return out.sort((a, b) => a.lstUpd - b.lstUpd);
}

function estadoDe(ultimo, banda) {
  if (ultimo === null || !banda || !(banda.n >= MIN_REFERENCIA)) return "sin_referencia";
  if (![banda.mediana, banda.q1, banda.q3].every(Number.isFinite)) return "sin_referencia";
  const iqr = banda.q3 - banda.q1;
  return ultimo < banda.mediana - FACTOR_IQR * iqr || ultimo > banda.mediana + FACTOR_IQR * iqr ? "fuera" : "normal";
}

function cambiosDe(muestras, campo, identidad, inicioTs) {
  const secuencia = muestras.map((d) => ({ ts: d.lstUpd, valor: leer(d, campo) })).filter((x) => x.valor !== null && x.valor !== undefined);
  if (campo === "firmware" && secuencia.length > 0 && identidad?.firmware != null) {
    secuencia.push({ ts: inicioTs, valor: identidad.firmware });
  }
  const cambios = [];
  for (let i = 1; i < secuencia.length; i++) {
    if (secuencia[i].valor !== secuencia[i - 1].valor) {
      cambios.push({ campo, antes: secuencia[i - 1].valor, despues: secuencia[i].valor, ts: secuencia[i].ts });
    }
  }
  return cambios;
}

export function armarEvidencia({ inicioTs, metricasPrevias, bandas, identidad, smAfectados } = {}) {
  const muestras = distintasAscendente(metricasPrevias);
  const ultima = muestras.length ? muestras[muestras.length - 1] : null;
  const recientes = muestras.slice(-MUESTRAS_SERIE);

  const valores = [...CAMPOS_NUMERICOS, ...CAMPOS_SUPERIORES].map((campo) => {
    const serie = recientes.map((d) => ({ ts: d.lstUpd, valor: num(leer(d, campo)) }));
    const ultimo = ultima ? num(leer(ultima, campo)) : null;
    const banda = bandas?.[campo] ?? null;
    return {
      campo,
      serie,
      ultimo,
      antiguedadS: ultima ? Math.round((inicioTs - ultima.lstUpd) / 1000) : null,
      banda: banda ? { ...banda } : null,
      estado: estadoDe(ultimo, banda),
    };
  });

  const cambiosDiscretos = CAMPOS_DISCRETOS.flatMap((campo) => cambiosDe(muestras, campo, identidad, inicioTs));
  const ultimoNoNulo = (campo) => {
    for (let i = muestras.length - 1; i >= 0; i--) {
      const v = leer(muestras[i], campo);
      if (v !== null && v !== undefined) return v;
    }
    return null;
  };
  const ultimosDiscretos = Object.fromEntries(CAMPOS_DISCRETOS.map((c) => [c, ultimoNoNulo(c)]));

  const sm = Array.isArray(smAfectados) ? smAfectados.filter((s) => s !== null && typeof s === "object") : [];
  const clientes = sm.map((s) => ({
    mac: s.mac,
    ultimas: (s.ultimas ?? []).slice(-MUESTRAS_SERIE),
    dnTime: s.dnTime ?? null,
    motivoCaida: s.motivoCaida ?? null,
  }));

  // `firmware`: el del AP al abrir el evento, congelado: el reporte por firmware no debe usar el de hoy.
  return { valores, cambiosDiscretos, clientes, parcial: clientes.length === 0, ultimosDiscretos, firmware: identidad?.firmware ?? null };
}

// Banda por campo a partir de documentos de metricas.
export function calcularBandas(metricas) {
  const campos = [...CAMPOS_NUMERICOS, ...CAMPOS_SUPERIORES];
  return Object.fromEntries(campos.map((campo) => [campo, calcularBanda((metricas ?? []).map((d) => leer(d, campo)))]));
}

// Banda y estado de cada valor de la evidencia, en el orden de `evidencia.valores`.
export function valoresConBandas(evidencia, bandas) {
  return evidencia.valores.map((v) => {
    const banda = bandas?.[v.campo] ?? null;
    return { banda: banda ? { ...banda } : null, estado: estadoDe(v.ultimo, banda) };
  });
}

// Compara la primera metrica posterior a la recuperacion con los ultimos valores previos.
export function confirmarAlVolver(evidencia, metricaPosterior) {
  const previo = (campo) => evidencia?.valores?.find((v) => v.campo === campo)?.ultimo ?? null;
  const motivos = [];

  const nostaAntes = previo("nosta");
  const nostaDespues = num(metricaPosterior?.nosta);
  if (nostaAntes !== null && nostaDespues !== null && nostaAntes > 0 && (nostaAntes - nostaDespues) / nostaAntes >= CAIDA_NOSTA - 1e-9) {
    motivos.push("nosta_bajo");
  }

  const dropAntes = previo("dropCount");
  const dropDespues = num(metricaPosterior?.metricas?.dropCount);
  if (dropAntes !== null && dropDespues !== null && dropDespues - dropAntes >= SUBIDA_DROPCOUNT) motivos.push("dropcount");

  const rebAntes = num(evidencia?.ultimosDiscretos?.rebCnt);
  const rebDespues = num(metricaPosterior?.metricas?.rebCnt);
  if (rebAntes !== null && rebDespues !== null && rebDespues > rebAntes) motivos.push("reinicio");

  return { confirmada: motivos.length > 0, motivos };
}

// Banderas para reglas de reportes: una por valor con estado conocido y una por cambio discreto.
export function banderas(evidencia) {
  const deValores = (evidencia?.valores ?? [])
    .filter((v) => v.estado !== "sin_referencia")
    .map((v) => ({ condicion: `${v.campo}_fuera`, activa: v.estado === "fuera" }));
  const deCambios = (evidencia?.cambiosDiscretos ?? []).map((c) => ({ condicion: `cambio_${c.campo}`, activa: true }));
  return [...deValores, ...deCambios];
}
