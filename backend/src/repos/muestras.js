// Almacenamiento de muestras del colector ePMP. `ts` siempre en milisegundos epoch (UTC).
// Se usa el driver nativo (Model.collection) para controlar upserts y errores 11000.
import Ap from "../modelos/ap.js";
import EstadoAp from "../modelos/estadoAp.js";
import MetricaAp from "../modelos/metricaAp.js";
import TransicionSm from "../modelos/transicionSm.js";
import MuestraRecolector from "../modelos/muestraRecolector.js";

const HORA_MS = 3600000;
const MAX_TIME_MS = 10000;
const esNumero = (v) => typeof v === "number" && Number.isFinite(v);
const inicioHora = (ts) => Math.floor(ts / HORA_MS) * HORA_MS; // frontera UTC

// Ignora errores de clave duplicada (11000); cualquier otro error se propaga.
function toleraDuplicados(err) {
  const fallos = err?.writeErrors ? [].concat(err.writeErrors) : null;
  if (fallos && fallos.length > 0 && fallos.every((f) => f.code === 11000)) return fallos;
  if (!fallos && err?.code === 11000) return [];
  throw err;
}

export async function asegurarIndices() {
  for (const M of [Ap, EstadoAp, MetricaAp, TransicionSm, MuestraRecolector]) await M.createIndexes();
}

export async function guardarIdentidades(lista) {
  if (!lista?.length) return;
  const ahora = new Date();
  await Ap.collection.bulkWrite(
    lista.map(({ mac, nombre, ip, modelo, firmware, torre, red, serie }) => ({
      updateOne: {
        filter: { _id: mac },
        update: { $set: { nombre, ip, modelo, firmware, torre, red, serie, actualizado: ahora } },
        upsert: true,
      },
    })),
    { ordered: false },
  );
}

export async function guardarEstados(ts, aps) {
  if (!aps?.length) return;
  const hora = new Date(inicioHora(ts));
  const operaciones = aps.map((a) => ({
    updateOne: {
      // Si ya existe una entrada con este ts, el filtro no coincide: el upsert choca con el _id (11000) y se ignora.
      filter: { _id: `${a.mac}|${hora.toISOString()}`, "m.ts": { $ne: ts } },
      update: {
        $setOnInsert: { mac: a.mac, hora, fecha: hora },
        $push: {
          m: {
            ts,
            clientes: a.clientesOnline ?? null,
            offline: a.clientesOffline ?? null,
            nosta: a.nosta ?? null,
            enLinea: a.enLinea ?? null,
            lstUpd: a.lstUpd ?? null,
            hueco: a.hueco === true,
            // Solo sin contacto: para reproducir la ronda tras un reinicio con el mismo inicio, sin engordar la serie.
            ...(a.enLinea === false && esNumero(a.dnTime) ? { dn: a.dnTime } : {}),
          },
        },
      },
      upsert: true,
    },
  }));
  try {
    await EstadoAp.collection.bulkWrite(operaciones, { ordered: false });
  } catch (err) {
    toleraDuplicados(err);
  }
}

// Devuelve las MACs cuyo lstUpd es nuevo. Sin lstUpd numérico no hay muestra.
export async function guardarMetricasNuevas(aps, agregadosSm) {
  const candidatos = (aps ?? []).filter((a) => esNumero(a.lstUpd));
  if (candidatos.length === 0) return [];
  const agregado = (mac) => (agregadosSm instanceof Map ? agregadosSm.get(mac) : agregadosSm?.[mac]) ?? null;
  const ahora = Date.now();
  const docs = candidatos.map((a) => {
    const ts = esNumero(a.ts) ? a.ts : ahora;
    return {
      mac: a.mac, lstUpd: a.lstUpd, ts, fecha: new Date(ts),
      metricas: a.metricas ?? {}, nosta: a.nosta ?? null,
      clientesOnline: a.clientesOnline ?? null, agregadosSm: agregado(a.mac),
    };
  });
  let fallidos = new Set();
  try {
    await MetricaAp.collection.insertMany(docs, { ordered: false });
  } catch (err) {
    fallidos = new Set(toleraDuplicados(err).map((f) => f.index));
  }
  return docs.filter((_, i) => !fallidos.has(i)).map((d) => d.mac);
}

export async function guardarTransiciones(lista) {
  if (!lista?.length) return;
  const docs = lista.map((t) => ({
    ts: t.ts, fecha: new Date(t.ts), smMac: t.smMac, apMac: t.apMac,
    de: t.de ?? null, a: t.a ?? null, motivo: t.motivo ?? null, dnTime: t.dnTime ?? null,
  }));
  try {
    await TransicionSm.collection.insertMany(docs, { ordered: false });
  } catch (err) {
    toleraDuplicados(err);
  }
}

export async function guardarRonda({ ts, ms, bytesRed, equipos, error, hueco }) {
  await MuestraRecolector.collection.insertOne({
    ts, fecha: new Date(ts), ms, bytesRed, equipos, error: error ?? null, hueco: hueco === true,
  });
}

// La ronda que el colector guardó como buena resultó ciega para el motor (lista corta): queda como hueco.
export async function marcarRondaHueco(ts, error) {
  await MuestraRecolector.collection.updateOne({ ts }, { $set: { hueco: true, error } });
}

// Entradas con ts >= `ts`, ascendentes, agrupadas por MAC. Solo lee documentos de horas >= la de `ts`.
export async function leerEstadosDesde(ts) {
  const docs = await EstadoAp.collection
    .find({ hora: { $gte: new Date(inicioHora(ts)) } }, { maxTimeMS: MAX_TIME_MS })
    .toArray();
  const porMac = new Map();
  for (const d of docs) {
    for (const e of d.m) {
      if (e.ts < ts) continue;
      if (!porMac.has(d.mac)) porMac.set(d.mac, []);
      porMac.get(d.mac).push(e);
    }
  }
  for (const lista of porMac.values()) lista.sort((a, b) => a.ts - b.ts);
  return porMac;
}

// Las `n` muestras más recientes del AP (lstUpd descendente), sobre el índice (mac, lstUpd).
export async function leerUltimasMetricas(mac, n) {
  return MetricaAp.collection
    .find({ mac }, { projection: { _id: 0 }, sort: { lstUpd: -1 }, limit: Math.max(1, Math.floor(n)), maxTimeMS: MAX_TIME_MS })
    .toArray();
}

// La primera muestra del AP con lstUpd posterior a `desde`, sobre el índice (mac, lstUpd).
export async function leerPrimeraMetricaDesde(mac, desde) {
  return MetricaAp.collection.findOne(
    { mac, lstUpd: { $gt: desde } },
    { projection: { _id: 0 }, sort: { lstUpd: 1 }, maxTimeMS: MAX_TIME_MS },
  );
}

// Cantidad de identidades de AP conocidas (coleccion aps, ~324 documentos).
export async function contarAps() {
  return Ap.collection.countDocuments({}, { maxTimeMS: MAX_TIME_MS });
}

// Cuántos AP conocidos hay entre estas MAC (la lista negra, en mayúsculas); busca también la forma en minúsculas.
export async function contarApsEn(macs) {
  if (!macs?.length) return 0;
  const variantes = [...new Set(macs.flatMap((m) => [m.toUpperCase(), m.toLowerCase()]))];
  return Ap.collection.countDocuments({ _id: { $in: variantes } }, { maxTimeMS: MAX_TIME_MS });
}
