// Lecturas y acciones de las rutas de la API. Toda consulta lleva límite y maxTimeMS; ninguna usa joins por AP.
// Las listas nunca traen la evidencia de los episodios: solo el detalle de un evento.
import EstadoAp from "../modelos/estadoAp.js";
import MetricaAp from "../modelos/metricaAp.js";
import Evento from "../modelos/evento.js";
import Incidente from "../modelos/incidente.js";
import TransicionSm from "../modelos/transicionSm.js";

const MAX_TIME_MS = 8000;
const HORA_MS = 3600000;
const SIN_EPISODIOS = { episodios: 0 };
export const MAX_IDS = 2000;
export const MAX_CSV = 5000;
const MAX_EVENTOS_AP = 500;
const MAX_METRICAS = 20000;
const MAX_TIME_REPORTE_MS = 20000;
const DIA_MS = 86400000;
const MAX_TIME_FRANJA_MS = 5000;

const inicioHora = (ts) => Math.floor(ts / HORA_MS) * HORA_MS;

// Todos los valores ya vienen validados como string o número por la ruta: nunca se pasa un objeto.
export function filtroEventos({ desde, hasta, torre, clase, estado, mac, incidenteId }) {
  const filtro = {};
  if (desde != null || hasta != null) {
    filtro.inicioTs = {};
    if (desde != null) filtro.inicioTs.$gte = desde;
    if (hasta != null) filtro.inicioTs.$lte = hasta;
  }
  if (torre != null) filtro.torre = torre;
  if (clase != null) filtro.clase = clase;
  if (estado != null) filtro.estado = estado;
  if (mac != null) filtro.mac = mac;
  if (incidenteId != null) filtro.incidenteId = incidenteId;
  return filtro;
}

// Filtro de la lista de alarmas. `estado` es el del evento guardado en la alarma (evento.estado); `cerrada` es aparte.
export function filtroAlarmas({ desde, hasta, red, torre, mac, clase, causa, estado }) {
  const filtro = {};
  if (desde != null || hasta != null) {
    filtro.inicioTs = {};
    if (desde != null) filtro.inicioTs.$gte = desde;
    if (hasta != null) filtro.inicioTs.$lte = hasta;
  }
  if (red != null) filtro.red = red;
  if (torre != null) filtro.torre = torre;
  if (mac != null) filtro.mac = mac;
  if (clase != null) filtro.clase = clase;
  if (causa != null) filtro["clasificacion.causa"] = causa;
  if (estado != null) filtro["evento.estado"] = estado;
  return filtro;
}

// Conteos acotados: nunca recorren más de MAX_CONTEO documentos, por índice (mac/torre + inicioTs).
export const MAX_CONTEO = 1000;
export async function contarEventos(filtro) {
  return Evento.collection.countDocuments(filtro, { limit: MAX_CONTEO, maxTimeMS: MAX_TIME_MS });
}

export async function contarIncidentesTorre(clave, desde) {
  return Incidente.collection.countDocuments({ alcance: "torre", clave, inicioTs: { $gte: desde } }, { limit: MAX_CONTEO, maxTimeMS: MAX_TIME_MS });
}

// Pide uno más que `limit` para saber si hay otra página.
export async function listarEventos(filtro, { skip, limit }) {
  return Evento.collection
    .find(filtro, { projection: SIN_EPISODIOS, sort: { inicioTs: -1 }, skip, limit: limit + 1, maxTimeMS: MAX_TIME_MS })
    .toArray();
}

export async function listarEventosCsv(filtro) {
  return Evento.collection
    .find(filtro, { projection: SIN_EPISODIOS, sort: { inicioTs: -1 }, limit: MAX_CSV + 1, maxTimeMS: MAX_TIME_MS })
    .toArray();
}

// Eventos de un incidente con sus episodios, sin la evidencia pesada (solo si el detalle de clientes es parcial).
export async function leerEventosIncidente(ids) {
  const lista = ids.slice(0, MAX_IDS);
  if (!lista.length) return [];
  const sinPeso = ["valores", "clientes", "cambiosDiscretos", "ultimosDiscretos", "posterior", "firmware"];
  return Evento.collection
    .find({ _id: { $in: lista } }, { projection: Object.fromEntries(sinPeso.map((c) => [`episodios.evidencia.${c}`, 0])), limit: lista.length, maxTimeMS: MAX_TIME_MS })
    .toArray();
}

export const MAX_CAIDAS_SM = 5000;
// Caídas de SM de varios AP en un rango, por el índice (apMac, ts). Pide una más para saber si se cortó.
export async function leerCaidasSmDeAps(apMacs, desde, hasta) {
  if (!apMacs?.length) return [];
  return TransicionSm.collection
    .find(
      { apMac: { $in: apMacs }, ts: { $gte: desde, $lte: hasta }, a: false },
      { projection: { _id: 0, smMac: 1, apMac: 1, ts: 1 }, sort: { apMac: 1, ts: 1 }, limit: MAX_CAIDAS_SM + 1, maxTimeMS: MAX_TIME_MS },
    )
    .toArray();
}

// Eventos que tocan el rango: empezaron antes de `hasta` y siguen abiertos o cerraron después de `desde`.
export async function leerEventosDeAp(mac, desde, hasta) {
  return Evento.collection
    .find(
      { mac, inicioTs: { $lte: hasta }, $or: [{ finTs: null }, { finTs: { $gte: desde } }] },
      { projection: SIN_EPISODIOS, sort: { inicioTs: -1 }, limit: MAX_EVENTOS_AP, maxTimeMS: MAX_TIME_MS },
    )
    .toArray();
}

// Cerrados desde `ts`, sobre el índice (estado, finTs).
export async function leerCerradosDesde(ts) {
  return Evento.collection
    .find({ estado: "cerrado", finTs: { $gte: ts } }, { projection: SIN_EPISODIOS, sort: { finTs: -1 }, limit: MAX_IDS, maxTimeMS: MAX_TIME_MS })
    .toArray();
}

// Documentos de estado_ap de todas las horas desde la de `ts`: ~324 AP por hora.
export async function leerEstadosGrilla(ts) {
  return EstadoAp.collection
    .find({ hora: { $gte: new Date(inicioHora(ts)) } }, { projection: { mac: 1, m: 1 }, limit: 5000, maxTimeMS: MAX_TIME_MS })
    .toArray();
}

// Última muestra no hueco de cada AP desde el inicio de la hora anterior a `ts`: al minuto 1 de una hora la actual casi no tiene
// muestras. Devuelve Map<mac en mayúsculas, { ts, clientes, enLinea }>; un AP sin muestra en la ventana no aparece.
export async function leerUltimosEstados(ts) {
  // Los huecos son entradas reales de `m` (una racha puede pasar de cualquier tope): se filtran en la base y solo vuelve la real de mayor ts.
  const docs = await EstadoAp.collection
    .aggregate([
      { $match: { hora: { $gte: new Date(inicioHora(ts - HORA_MS)) } } },
      { $limit: 10000 },
      { $project: { mac: 1, ultima: { $reduce: {
        // La de mayor ts, no la última del arreglo: `m` no está garantizado en orden.
        input: { $filter: { input: { $ifNull: ["$m", []] }, as: "x", cond: { $and: [{ $ne: ["$$x.hueco", true] }, { $lte: ["$$x.ts", ts] }] } } },
        initialValue: null,
        in: { $cond: [{ $gt: ["$$this.ts", { $ifNull: ["$$value.ts", -1] }] }, "$$this", "$$value"] },
      } } } },
    ], { maxTimeMS: MAX_TIME_MS })
    .toArray();
  const mapa = new Map();
  for (const d of docs) {
    const clave = String(d.mac).toUpperCase();
    const m = d.ultima;
    if (!m || typeof m.ts !== "number") continue;
    if (m.ts > (mapa.get(clave)?.ts ?? -Infinity)) {
      mapa.set(clave, { ts: m.ts, clientes: typeof m.clientes === "number" ? m.clientes : null, enLinea: typeof m.enLinea === "boolean" ? m.enLinea : null });
    }
  }
  return mapa;
}

// El _id es "<mac>|<hora ISO>": el rango de un AP se lee sobre el índice del _id, sin tocar a los demás.
export async function leerEstadosDeAp(mac, desde, hasta) {
  const desdeId = `${mac}|${new Date(inicioHora(desde)).toISOString()}`;
  const hastaId = `${mac}|${new Date(hasta).toISOString()}`;
  return EstadoAp.collection
    .find({ _id: { $gte: desdeId, $lte: hastaId } }, { projection: { m: 1 }, sort: { _id: 1 }, limit: 800, maxTimeMS: MAX_TIME_MS })
    .toArray();
}

// Las más recientes del rango, devueltas en orden ascendente.
export async function leerMetricasDeAp(mac, desde, hasta) {
  const docs = await MetricaAp.collection
    .find(
      { mac, lstUpd: { $gte: desde, $lte: hasta } },
      { projection: { _id: 0, lstUpd: 1, metricas: 1 }, sort: { lstUpd: -1 }, limit: MAX_METRICAS, maxTimeMS: MAX_TIME_MS },
    )
    .toArray();
  return docs.reverse();
}

// --- Acciones del operador. Toda escritura lleva maxTimeMS y filtra por el estado que espera. ---

export async function reconocerEventoAbierto(id, usuario = null, ts = null) {
  const r = await Evento.collection.updateOne(
    { _id: id, estado: "abierto" },
    { $set: { estado: "reconocido", reconocidoPor: usuario, reconocidoTs: ts }, $unset: { avisoReabre: "" } },
    { maxTimeMS: MAX_TIME_MS },
  );
  return r.modifiedCount === 1;
}

// Cierre del operador: el evento y el episodio abierto del final (el último, si no tiene fin) quedan con `finTs`.
// Los episodios del medio no se tocan aunque tengan finTs null. true si cerró.
export async function cerrarEventoOperador(id, finTs) {
  if (!Number.isFinite(finTs)) return false;
  const ultimo = { $subtract: [{ $size: "$episodios" }, 1] };
  const r = await Evento.collection.updateOne(
    { _id: id, estado: { $ne: "cerrado" } },
    [
      {
        $set: {
          estado: "cerrado",
          cierre: "operador",
          finTs: { $literal: finTs },
          episodios: {
            $map: {
              input: { $range: [0, { $size: "$episodios" }] },
              as: "i",
              in: {
                $let: {
                  vars: { e: { $arrayElemAt: ["$episodios", "$$i"] } },
                  in: {
                    $cond: [
                      { $and: [{ $eq: ["$$i", ultimo] }, { $eq: [{ $ifNull: ["$$e.finTs", null] }, null] }] },
                      { $mergeObjects: ["$$e", { finTs: { $literal: finTs } }] },
                      "$$e",
                    ],
                  },
                },
              },
            },
          },
        },
      },
    ],
    { maxTimeMS: MAX_TIME_MS },
  );
  return r.modifiedCount === 1;
}

export async function reconocerIncidenteAbierto(id) {
  const r = await Incidente.collection.updateOne({ _id: id, estado: "abierto" }, { $set: { estado: "reconocido" } }, { maxTimeMS: MAX_TIME_MS });
  return r.modifiedCount === 1;
}

export async function reconocerEventosAbiertos(ids, usuario = null, ts = null) {
  const lista = ids.slice(0, MAX_IDS);
  if (!lista.length) return;
  await Evento.collection.updateMany(
    { _id: { $in: lista }, estado: "abierto" },
    { $set: { estado: "reconocido", reconocidoPor: usuario, reconocidoTs: ts }, $unset: { avisoReabre: "" } },
    { maxTimeMS: MAX_TIME_MS },
  );
}

// --- Reporte de coincidencias ---

export const MAX_EVENTOS_REPORTE = 5000;

// Eventos del rango sin lo que pesa y el reporte no usa (clientes y series de la evidencia). Sobre el índice de inicioTs
// (o torre + inicioTs), sin joins.
export async function leerEventosReporte(filtro) {
  return Evento.collection
    .find(filtro, {
      projection: { "episodios.evidencia.clientes": 0, "episodios.evidencia.valores.serie": 0 },
      sort: { inicioTs: -1 },
      limit: MAX_EVENTOS_REPORTE + 1,
      allowDiskUse: true,
      maxTimeMS: MAX_TIME_REPORTE_MS,
    })
    .toArray();
}

// Las `n` métricas del AP anteriores a `ts`, por el índice (mac, lstUpd).
export async function leerMetricasAntes(mac, ts, n) {
  return MetricaAp.collection
    .find({ mac, lstUpd: { $lt: ts } }, { projection: { _id: 0, agregadosSm: 0 }, sort: { lstUpd: -1 }, limit: n, maxTimeMS: MAX_TIME_FRANJA_MS })
    .toArray();
}

// Eventos fuera del rango que tocan a los AP del reporte: iniciados hasta 30 días antes de `desde` que siguen abiertos o
// terminaron a menos de 1 h del inicio, e iniciados hasta 1 h después de `hasta`. Sirven para excluirlos del control.
export async function leerEventosVecinos({ desde, hasta, torre }) {
  const filtro = {
    $or: [
      { inicioTs: { $gt: hasta, $lte: hasta + HORA_MS } },
      { inicioTs: { $gte: desde - 30 * DIA_MS, $lt: desde }, $or: [{ finTs: null }, { finTs: { $gte: desde - HORA_MS } }] },
    ],
    ...(torre != null ? { torre } : {}),
  };
  return Evento.collection
    .find(filtro, { projection: { _id: 0, mac: 1, inicioTs: 1, finTs: 1 }, sort: { inicioTs: -1 }, limit: MAX_EVENTOS_REPORTE, maxTimeMS: MAX_TIME_FRANJA_MS })
    .toArray();
}
