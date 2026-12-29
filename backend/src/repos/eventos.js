// Persistencia de eventos, incidentes y estado del motor. Driver nativo, como repos/muestras.js.
// Toda escritura de un cambio del detector es idempotente: repetirla al reproducir muestras no hace nada.
import Ap from "../modelos/ap.js";
import EstadoAp from "../modelos/estadoAp.js";
import MetricaAp from "../modelos/metricaAp.js";
import TransicionSm from "../modelos/transicionSm.js";
import Evento from "../modelos/evento.js";
import Incidente from "../modelos/incidente.js";
import EstadoMotor from "../modelos/estadoMotor.js";
import { guardarEstados } from "./muestras.js";

const MAX_TIME_MS = 10000;
const MAX_TIME_FRANJA_MS = 5000;
const HORA_MS = 3600000;
const DIA_MS = 86400000;
const ID_ESTADO = "motor";
const ID_AVISOS = "avisos_cero";
const ABIERTOS = ["abierto", "reconocido"];
const EPISODIOS_CON_EVIDENCIA = 3; // los primeros y los últimos: acota el documento si el AP oscila

export async function asegurarIndicesEventos() {
  for (const M of [Evento, Incidente]) await M.createIndexes();
}

// --- Lecturas de apoyo ---

export async function leerIdentidad(mac) {
  return Ap.collection.findOne({ _id: mac }, { maxTimeMS: MAX_TIME_MS });
}

export async function leerIdentidades() {
  return Ap.collection.find({}, { limit: 5000, maxTimeMS: MAX_TIME_MS }).toArray();
}

export async function leerTransicionesAp(apMac, desde, hasta) {
  return TransicionSm.collection
    .find({ apMac, ts: { $gte: desde, $lte: hasta } }, { sort: { apMac: 1, ts: 1 }, limit: 5000, maxTimeMS: MAX_TIME_MS })
    .toArray();
}

// Vueltas a línea de una lista de SM en (desde, hasta], por smMac y ts ascendente.
export async function leerVueltasSm(smMacs, desde, hasta) {
  if (!smMacs?.length) return [];
  return TransicionSm.collection
    .find(
      { smMac: { $in: smMacs }, ts: { $gt: desde, $lte: hasta }, a: true },
      { projection: { _id: 0, smMac: 1, ts: 1 }, sort: { smMac: 1, ts: 1 }, limit: 5000, maxTimeMS: MAX_TIME_MS },
    )
    .toArray();
}

// Métricas del AP en los 7 días anteriores, misma franja horaria ±1 hora.
export async function leerMetricasFranja(mac, inicioTs) {
  const rangos = [];
  for (let d = 1; d <= 7; d++) {
    const centro = inicioTs - d * DIA_MS;
    rangos.push({ lstUpd: { $gte: centro - HORA_MS, $lte: centro + HORA_MS } });
  }
  return MetricaAp.collection
    .find({ mac, $or: rangos }, { projection: { _id: 0, agregadosSm: 0 }, limit: 2000, maxTimeMS: MAX_TIME_FRANJA_MS })
    .toArray();
}

// Una muestra hueco por AP en esta ronda; la que el colector ya guardó queda marcada como hueco.
export async function marcarHuecos(ts, macs) {
  if (!macs?.length) return;
  await guardarEstados(ts, macs.map((mac) => ({ mac, hueco: true })));
  const hora = new Date(Math.floor(ts / HORA_MS) * HORA_MS).toISOString();
  await EstadoAp.collection.bulkWrite(
    macs.map((mac) => ({
      updateOne: { filter: { _id: `${mac}|${hora}`, "m.ts": ts }, update: { $set: { "m.$.hueco": true } } },
    })),
    { ordered: false },
  );
}

// --- Eventos ---

// Documento completo, con la evidencia. No es para la ronda.
export async function leerEvento(id) {
  return Evento.collection.findOne({ _id: id }, { maxTimeMS: MAX_TIME_MS });
}

// Las lecturas de la ronda no traen la evidencia.
export async function leerResumenEvento(id) {
  return Evento.collection.findOne({ _id: id }, { projection: { "episodios.evidencia": 0 }, maxTimeMS: MAX_TIME_MS });
}

export async function leerEventoParaCierre(id) {
  return Evento.collection.findOne(
    { _id: id },
    { projection: { confirmada: 1, "episodios.inicioTs": 1, "episodios.finTs": 1, "episodios.inicioIncierto": 1, "episodios.evidencia.clientes.mac": 1 }, maxTimeMS: MAX_TIME_MS },
  );
}

// Lo que necesita confirmarAlVolver: sin series ni clientes.
export async function leerEventoParaConfirmar(id) {
  return Evento.collection.findOne(
    { _id: id },
    {
      projection: {
        "episodios.inicioTs": 1, "episodios.finTs": 1, "episodios.evidencia.valores.campo": 1, "episodios.evidencia.valores.ultimo": 1, "episodios.evidencia.ultimosDiscretos": 1,
      },
      maxTimeMS: MAX_TIME_MS,
    },
  );
}

export async function leerEventosAbiertos() {
  return Evento.collection
    .find({ estado: { $in: ABIERTOS } }, { projection: { episodios: 0 }, sort: { inicioTs: -1 }, limit: 2000, maxTimeMS: MAX_TIME_MS })
    .toArray();
}

export async function leerIniciosEventos(ids) {
  if (!ids?.length) return [];
  return Evento.collection
    .find({ _id: { $in: ids } }, { projection: { inicioTs: 1, inicioIncierto: 1 }, limit: ids.length, maxTimeMS: MAX_TIME_MS })
    .toArray();
}

// true si lo creó; false si ya existía.
export async function crearEvento({ _id, ...doc }) {
  const r = await Evento.collection.updateOne({ _id }, { $setOnInsert: doc }, { upsert: true });
  return r.upsertedCount === 1;
}

// Agrega el episodio salvo que ya exista uno con ese inicio (ronda). true si lo agregó.
// En la misma escritura, el episodio que deja de ser de los últimos queda en { inicioTs, finTs, clase }.
export async function reabrirEvento(id, { clase, referencia, episodio }) {
  const total = { $size: "$episodios" };
  const conserva = EPISODIOS_CON_EVIDENCIA;
  const r = await Evento.collection.updateOne(
    { _id: id, "episodios.inicioTs": { $ne: episodio.inicioTs } },
    [
      {
        $set: {
          estado: "abierto",
          clase: { $literal: clase },
          referencia: { $literal: referencia },
          repeticiones: { $add: ["$repeticiones", 1] },
          ultimaRepeticionTs: { $literal: episodio.inicioTs },
          episodios: {
            $concatArrays: [
              {
                $map: {
                  input: { $range: [0, total] },
                  as: "i",
                  in: {
                    $let: {
                      vars: { e: { $arrayElemAt: ["$episodios", "$$i"] } },
                      in: {
                        $cond: [
                          { $and: [{ $gte: ["$$i", conserva] }, { $lt: ["$$i", { $subtract: [total, conserva - 1] }] }] },
                          { inicioTs: "$$e.inicioTs", finTs: "$$e.finTs", clase: "$$e.clase" },
                          "$$e",
                        ],
                      },
                    },
                  },
                },
              },
              [{ $literal: episodio }],
            ],
          },
        },
      },
      { $unset: ["cierre", "finTs", "clientesAlCierre"] },
    ],
  );
  return r.modifiedCount === 1;
}

// Sin efecto en un evento cerrado o con un episodio posterior a `ts`.
export async function reclasificarEvento(id, clase, ts) {
  await Evento.collection.updateOne(
    { _id: id, estado: { $ne: "cerrado" }, "episodios.inicioTs": { $not: { $gt: ts } } },
    { $set: { clase, "episodios.$[ep].clase": clase } },
    { arrayFilters: [{ "ep.finTs": null }] },
  );
}

// Cierra el episodio abierto. Sin efecto si ya está cerrado, si este cierre ya se aplicó o si hay un
// episodio posterior. true si cerró.
// `vueltas`: [{ mac, volvioS }] de los clientes del episodio; se escribe por ruta, sin traer sus muestras.
export async function cerrarEvento(id, { cierre, finTs, vueltas, clientesAlCierre }) {
  // Un finTs que no es número haría coincidir el filtro con cualquier episodio sin fin y bloquearía el cierre.
  if (!Number.isFinite(finTs)) return false;
  const set = { estado: "cerrado", cierre, finTs, "episodios.$[ep].finTs": finTs, ...(Number.isFinite(clientesAlCierre) ? { clientesAlCierre } : {}) };
  const arrayFilters = [{ "ep.finTs": null }];
  (vueltas ?? []).forEach(({ mac, volvioS }, i) => {
    set[`episodios.$[ep].evidencia.clientes.$[c${i}].volvioS`] = volvioS;
    arrayFilters.push({ [`c${i}.mac`]: mac });
  });
  const r = await Evento.collection.updateOne(
    { _id: id, estado: { $ne: "cerrado" }, episodios: { $not: { $elemMatch: { $or: [{ finTs }, { inicioTs: { $gt: finTs } }] } } } },
    { $set: set },
    { arrayFilters },
  );
  return r.modifiedCount === 1;
}

// Suma a la lista del episodio los SM que faltaban. En una escritura aparte de las vueltas: Mongo no deja tocar el arreglo
// y sus elementos a la vez.
export async function agregarClientes(id, inicioEpisodio, nuevos, parcial) {
  await Evento.collection.updateOne(
    { _id: id },
    { $push: { "episodios.$[ep].evidencia.clientes": { $each: nuevos ?? [] } }, $set: { "episodios.$[ep].evidencia.parcial": parcial === true } },
    { arrayFilters: [{ "ep.inicioTs": inicioEpisodio, "ep.evidencia": { $exists: true } }] },
  );
}

// Vueltas del cierre del operador, que ya cerró el episodio.
export async function guardarVueltas(id, inicioEpisodio, vueltas) {
  if (!vueltas?.length) return;
  const set = {};
  const arrayFilters = [{ "ep.inicioTs": inicioEpisodio, "ep.evidencia": { $exists: true } }];
  vueltas.forEach(({ mac, volvioS }, i) => {
    set[`episodios.$[ep].evidencia.clientes.$[c${i}].volvioS`] = volvioS;
    arrayFilters.push({ [`c${i}.mac`]: mac });
  });
  await Evento.collection.updateOne({ _id: id }, { $set: set }, { arrayFilters });
}

// `resultados` sigue el orden de evidencia.valores. Solo toca esas rutas: no pisa una confirmación
// ni le devuelve evidencia a un episodio ya recortado.
export async function guardarBandas(id, inicioEpisodio, resultados) {
  const set = {};
  resultados.forEach(({ banda, estado }, i) => {
    set[`episodios.$[ep].evidencia.valores.${i}.banda`] = banda;
    set[`episodios.$[ep].evidencia.valores.${i}.estado`] = estado;
  });
  await Evento.collection.updateOne({ _id: id }, { $set: set }, { arrayFilters: [{ "ep.inicioTs": inicioEpisodio, "ep.evidencia": { $exists: true } }] });
}

export async function guardarConfirmacion(id, finTs, { confirmada, motivos, posterior, reinicioAlCaer = null }) {
  await Evento.collection.updateOne(
    { _id: id },
    { $set: { confirmada, motivosConfirmacion: motivos, "episodios.$[ep].evidencia.posterior": posterior, ...(reinicioAlCaer ? { reinicioAlCaer } : {}) } },
    { arrayFilters: [{ "ep.finTs": finTs, "ep.evidencia": { $exists: true } }] },
  );
}

export async function marcarProlongado(id) {
  await Evento.collection.updateOne({ _id: id, estado: { $ne: "cerrado" } }, { $set: { sinContactoProlongado: true } });
}

export async function desmarcarProlongado(id) {
  await Evento.collection.updateOne({ _id: id }, { $set: { sinContactoProlongado: false } });
}

export async function marcarAvisoReabre(id) {
  await Evento.collection.updateOne({ _id: id }, { $set: { avisoReabre: true } });
}

export async function asignarIncidente(ids, incidenteId) {
  if (!ids?.length) return;
  await Evento.collection.updateMany({ _id: { $in: ids } }, { $set: { incidenteId } });
}

export async function quitarIncidente(id) {
  await Evento.collection.updateOne({ _id: id }, { $unset: { incidenteId: "" } });
}

// --- Incidentes ---

export async function leerIncidente(id) {
  return Incidente.collection.findOne({ _id: id }, { maxTimeMS: MAX_TIME_MS });
}

export async function leerIncidentesAbiertos() {
  return Incidente.collection
    .find({ estado: { $in: ABIERTOS } }, { sort: { inicioTs: -1 }, limit: 500, maxTimeMS: MAX_TIME_MS })
    .toArray();
}

export async function crearIncidente({ _id, ...doc }) {
  const r = await Incidente.collection.updateOne({ _id }, { $setOnInsert: doc }, { upsert: true });
  return r.upsertedCount === 1;
}

// Un evento nuevo devuelve a abierto un incidente reconocido: lo que se reconoció no incluía esta caída.
export async function sumarAIncidente(id, eventoIds) {
  await Incidente.collection.updateOne({ _id: id }, { $addToSet: { eventoIds: { $each: eventoIds } } });
  await Incidente.collection.updateOne({ _id: id, estado: "reconocido" }, { $set: { estado: "abierto" } });
}

export async function cerrarIncidente(id, { cierre, finTs }) {
  const r = await Incidente.collection.updateOne({ _id: id, estado: { $ne: "cerrado" } }, { $set: { estado: "cerrado", cierre, finTs } });
  return r.modifiedCount === 1;
}

// Una recaída de un evento del incidente. Devuelve el estado anterior del incidente.
export async function repetirEnIncidente(id, ts) {
  const previo = await Incidente.collection.findOneAndUpdate(
    { _id: id },
    { $inc: { repeticiones: 1 }, $set: { estado: "abierto", ...(Number.isFinite(ts) ? { ultimaRepeticionTs: ts } : {}) } },
    { returnDocument: "before", projection: { estado: 1 }, maxTimeMS: MAX_TIME_MS },
  );
  return previo?.estado ?? null;
}

// --- Estado del motor (un documento) ---

export async function leerEstadoMotor() {
  return EstadoMotor.collection.findOne({ _id: ID_ESTADO }, { maxTimeMS: MAX_TIME_MS });
}

export async function guardarEstadoMotor(estado) {
  await EstadoMotor.collection.replaceOne({ _id: ID_ESTADO }, { _id: ID_ESTADO, ...estado }, { upsert: true });
}

// Avisos por Discord de AP en 0 clientes (avisos/avisador.js): { ts, aps }.
export async function leerEstadoAvisos() {
  return EstadoMotor.collection.findOne({ _id: ID_AVISOS }, { maxTimeMS: MAX_TIME_MS });
}

export async function guardarEstadoAvisos(estado) {
  await EstadoMotor.collection.replaceOne({ _id: ID_AVISOS }, { _id: ID_AVISOS, ...estado }, { upsert: true });
}

// Muestras de varios AP entre dos instantes: mac -> [{ ts, clientes, enLinea, hueco }] en orden. Va por _id (mac y hora).
export async function leerSeriesAp(macs, desde, hasta) {
  const horas = [];
  for (let h = Math.floor(desde / HORA_MS) * HORA_MS; h <= hasta; h += HORA_MS) horas.push(new Date(h).toISOString());
  const docs = await EstadoAp.collection
    .find(
      { _id: { $in: macs.flatMap((m) => horas.map((h) => `${m}|${h}`)) } },
      { projection: { mac: 1, "m.ts": 1, "m.clientes": 1, "m.enLinea": 1, "m.hueco": 1 }, maxTimeMS: MAX_TIME_MS },
    )
    .toArray();
  const series = new Map();
  for (const d of docs) {
    if (!series.has(d.mac)) series.set(d.mac, []);
    series.get(d.mac).push(...d.m.filter((m) => m.ts >= desde && m.ts <= hasta));
  }
  for (const s of series.values()) s.sort((a, b) => a.ts - b.ts);
  return series;
}

// --- AlarmaResumen: se expone por incidente si existe, si no por evento ---

export function alarmaDeEvento(e) {
  return {
    id: e._id, alcance: "ap", clave: e.mac, estado: e.estado, inicioTs: e.inicioTs,
    ...(e.inicioIncierto === true ? { inicioIncierto: true } : {}),
    ...(e.finTs != null ? { finTs: e.finTs } : {}),
    cantidadAps: 1, clase: e.clase, repeticiones: e.repeticiones,
    ...(e.ultimaRepeticionTs != null ? { ultimaRepeticionTs: e.ultimaRepeticionTs } : {}),
    ...(e.nombreAp ? { nombreAp: e.nombreAp } : {}),
  };
}

export function alarmaDeIncidente(i) {
  const macs = new Set((i.eventoIds ?? []).map((id) => id.slice(0, id.lastIndexOf("|"))));
  return {
    id: i._id, alcance: i.alcance, clave: i.clave,
    ...(i.rotulo ? { rotulo: i.rotulo } : {}),
    estado: i.estado, inicioTs: i.inicioTs,
    ...(i.finTs != null ? { finTs: i.finTs } : {}),
    cantidadAps: macs.size, repeticiones: i.repeticiones,
    ...(i.ultimaRepeticionTs != null ? { ultimaRepeticionTs: i.ultimaRepeticionTs } : {}),
    eventoIds: i.eventoIds ?? [],
  };
}
