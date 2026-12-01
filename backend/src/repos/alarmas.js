// Alarmas guardadas (colección `alarmas`, _id = id del evento, sin TTL). Driver nativo, como los demás repos.
// Toda lectura lleva límite y maxTimeMS; ninguna usa joins.
import Alarma from "../modelos/alarma.js";
import Evento from "../modelos/evento.js";
import { inicioEvento } from "../alarmas/ventana.js";
import { resumenAp } from "../alarmas/series.js";
import { clienteNuevo, columnas } from "../alarmas/clientes.js";

const MAX_TIME_MS = 10000;
const MAX_TIME_LISTA_MS = 5000;
const MAX_ABIERTAS = 500;
const MAX_EVENTOS = 2000;
const ABIERTOS = ["abierto", "reconocido"];
// Lo que pesa: las listas no lo traen.
export const SIN_SERIES = { ap: 0, metricas: 0, clientes: 0, transiciones: 0, "evento.episodios": 0 };

// Retención: sin TTL a propósito (el resumen se guarda siempre), pero a los DIAS_DETALLE_ALARMAS de iniciada una alarma
// cerrada se le borra lo que pesa (series del AP, métricas, clientes, transiciones y episodios: ~600 KB por alarma, unos
// 55 MB por día) y queda marcada `compactada`. Usa el índice de inicioTs.
export const DIAS_DETALLE_ALARMAS = 90;
export async function compactarAlarmasViejas({ ahora = Date.now(), dias = DIAS_DETALLE_ALARMAS } = {}) {
  const r = await Alarma.collection.updateMany(
    { inicioTs: { $lt: ahora - dias * 86400000 }, cerrada: true, compactada: { $ne: true } },
    { $unset: { ap: "", metricas: "", clientes: "", transiciones: "", "evento.episodios": "" }, $set: { compactada: true, compactadaTs: ahora } },
  );
  return r.modifiedCount;
}

export async function asegurarIndicesAlarmas() {
  await Alarma.createIndexes();
}

// true si la creó; false si ya existía.
export async function crearAlarmaSiFalta({ _id, ...doc }) {
  const r = await Alarma.collection.updateOne({ _id }, { $setOnInsert: doc }, { upsert: true });
  return r.upsertedCount === 1;
}

export async function leerAlarma(id) {
  return Alarma.collection.findOne({ _id: id }, { maxTimeMS: MAX_TIME_MS });
}

export async function leerAlarmasAbiertas() {
  return Alarma.collection.find({ cerrada: false }, { projection: SIN_SERIES, limit: MAX_ABIERTAS, maxTimeMS: MAX_TIME_MS }).toArray();
}

// Resumen sin series de las alarmas de estos eventos (para el relleno, que las mira en cada vuelta): nunca trae ap, métricas,
// clientes ni transiciones.
export async function leerResumenAlarmas(ids) {
  if (!ids?.length) return [];
  const projection = { mac: 1, nombre: 1, inicioTs: 1, cerrada: 1, rondasDesde: 1, rondasHasta: 1, huecosRondas: 1, completo: 1 };
  return Alarma.collection.find({ _id: { $in: ids } }, { projection, limit: ids.length, maxTimeMS: MAX_TIME_MS }).toArray();
}

// Solo { _id, cerrada, hasta } de las alarmas de estos eventos.
export async function leerEstadoAlarmas(ids) {
  if (!ids?.length) return [];
  return Alarma.collection
    .find({ _id: { $in: ids } }, { projection: { cerrada: 1, hasta: 1 }, limit: ids.length, maxTimeMS: MAX_TIME_MS })
    .toArray();
}

// Los clientes ya guardados, para retomar una alarma después de un reinicio.
export async function leerClientesAlarma(id) {
  return Alarma.collection.findOne({ _id: id }, { projection: { clientes: 1 }, maxTimeMS: MAX_TIME_MS });
}

// Eventos iniciados desde `desde` más los abiertos, sin evidencia: lo justo para decidir si crear o reabrir su alarma.
export async function leerEventosParaAlarmas(desde) {
  const projection = { mac: 1, torre: 1, nombreAp: 1, inicioTs: 1, finTs: 1, cierre: 1, estado: 1, "episodios.inicioTs": 1 };
  const opciones = { projection, sort: { inicioTs: -1 }, limit: MAX_EVENTOS, maxTimeMS: MAX_TIME_MS };
  const recientes = await Evento.collection.find({ inicioTs: { $gte: desde } }, opciones).toArray();
  const abiertos = await Evento.collection.find({ estado: { $in: ABIERTOS } }, opciones).toArray();
  const vistos = new Set(recientes.map((e) => e._id));
  return [...recientes, ...abiertos.filter((e) => !vistos.has(e._id))];
}

export async function reabrirAlarma(id) {
  const r = await Alarma.collection.updateOne({ _id: id, cerrada: true }, { $set: { cerrada: false } });
  return r.modifiedCount === 1;
}

const subEvento = (e) => ({ estado: e.estado ?? null, cierre: e.cierre ?? null, episodios: e.episodios ?? [], referencia: e.referencia ?? null, incidenteId: e.incidenteId ?? null });

// Reescribe la parte del AP (series de estado_ap y metricas_ap, transiciones de sus SM), la ventana y lo del evento.
export async function guardarParteAp(id, { ap, metricas, transiciones, evento, desde, hasta, recortada, cerrada, completo }) {
  const set = { ap, metricas, desde, hasta, recortada: recortada === true, cerrada, "completo.ap": completo?.ap === true };
  if (transiciones) set.transiciones = transiciones;
  if (completo && typeof completo.clientes === "boolean") set["completo.clientes"] = completo.clientes;
  if (evento) {
    Object.assign(set, { clase: evento.clase ?? null, inicioTs: evento.inicioTs, finTs: evento.finTs ?? null, evento: subEvento(evento) });
    set.resumen = resumenAp(ap, inicioEvento(evento), evento.referencia);
  } else {
    set.resumen = resumenAp(ap, desde + 6 * 3600000, null);
  }
  await Alarma.collection.updateOne({ _id: id }, { $set: set });
}

// Suma lo que cambió en las rondas hasta `ts` y avanza rondasHasta. clientes: [{ mac, nuevo, cambios: [[ts, enLinea, motivo]],
// filas: [{ ts, lstUpd, upTime, <campos radio> }] }] (ver alarmas/clientes.js); el armador junta varias rondas en una escritura.
// Con `rondasDesde`, la fija si todavía no estaba. Solo escribe si la alarma no pasó ya de esa ronda (otro armador la
// procesó): devuelve false en ese caso.
export async function agregarRondaClientes(id, ts, clientes, { rondasDesde } = {}) {
  const sinPasar = { _id: id, rondasHasta: { $not: { $gte: ts } } };
  const nuevos = (clientes ?? []).filter((c) => c.nuevo);
  const existentes = (clientes ?? []).filter((c) => !c.nuevo && (c.cambios?.length || c.filas?.length));
  // Dos escrituras (Mongo no deja tocar `clientes` y `clientes.$[c]` en la misma). La primera exige además que ningún cliente
  // nuevo esté ya: dos armadores a la vez no pueden dejar dos entradas con la misma MAC. Queda un hueco para un solo armador:
  // si la primera se aplica y la segunda falla, el lote se rehace en el próximo tick y esa primera ya no coincide (devuelve
  // false, el armador rehace su estado del documento y sigue).
  if (nuevos.length) {
    const filtro = { ...sinPasar, "clientes.mac": { $nin: nuevos.map((c) => c.mac) } };
    const r = await Alarma.collection.updateOne(filtro, { $push: { clientes: { $each: nuevos.map((c) => clienteNuevo(c.mac, c)) } } });
    if (r.matchedCount !== 1) return false;
  }
  const push = {};
  const arrayFilters = [];
  existentes.forEach((c, i) => {
    const base = `clientes.$[c${i}]`;
    if (c.cambios?.length) push[`${base}.cambios`] = { $each: c.cambios };
    if (c.filas?.length) {
      const { upTime, ...radio } = columnas(c.filas);
      for (const [k, v] of Object.entries(radio)) push[`${base}.radio.${k}`] = { $each: v };
      push[`${base}.upTime`] = { $each: upTime };
    }
    arrayFilters.push({ [`c${i}.mac`]: c.mac });
  });
  const update = { $max: { rondasHasta: ts } };
  if (arrayFilters.length) update.$push = push;
  const r = await Alarma.collection.updateOne(sinPasar, update, arrayFilters.length ? { arrayFilters } : {});
  if (r.matchedCount !== 1) return false;
  if (rondasDesde != null) await Alarma.collection.updateOne({ _id: id, rondasDesde: null }, { $set: { rondasDesde } });
  return true;
}

// Una ronda de la ventana que estaba listada y no se pudo leer. Se cuenta una sola vez.
export async function marcarHuecoRondas(id, ts) {
  await Alarma.collection.updateOne({ _id: id, rondasHasta: { $not: { $gte: ts } } }, { $inc: { huecosRondas: 1 }, $max: { rondasHasta: ts } });
}

// Pide uno más que `limit` para saber si hay otra página. Orden por inicioTs (índice).
export async function listarAlarmas(filtro, { skip, limit }) {
  return Alarma.collection
    .find(filtro, { projection: SIN_SERIES, sort: { inicioTs: -1 }, skip, limit: limit + 1, maxTimeMS: MAX_TIME_LISTA_MS })
    .toArray();
}

// La clasificación que eligió un operador (causa); queda también en el historial. Devuelve la clasificación guardada (con la
// causa y la nota ya resueltas) o null si la alarma no existe.
// Con `causa` o `nota` undefined (no vinieron en el cuerpo) se conserva la actual de la alarma; null las borra.
export async function clasificarAlarma(id, { causa, nota, usuario, ts }) {
  if (causa === undefined || nota === undefined) {
    const projection = { "clasificacion.causa": 1, "clasificacion.nota": 1 };
    const actual = await Alarma.collection.findOne({ _id: id }, { projection, maxTimeMS: MAX_TIME_MS });
    if (causa === undefined) causa = actual?.clasificacion?.causa;
    if (nota === undefined) nota = actual?.clasificacion?.nota;
  }
  const clasificacion = { causa: causa ?? null, nota: nota ?? null, usuario: usuario ?? null, ts };
  const r = await Alarma.collection.updateOne(
    { _id: id },
    { $set: { clasificacion }, $push: { historialClasificacion: clasificacion } },
    { maxTimeMS: MAX_TIME_MS },
  );
  return r.matchedCount === 1 ? clasificacion : null;
}

// Total para la paginación (acotado: nunca cuenta más de MAX_TOTAL).
const MAX_TOTAL = 100000;
export async function contarAlarmas(filtro) {
  return Alarma.collection.countDocuments(filtro, { limit: MAX_TOTAL, maxTimeMS: MAX_TIME_LISTA_MS });
}

// Marca el reconocimiento en las alarmas de estos eventos: quién y cuándo (solo la primera vez) y el estado del evento que
// guardan, para que la lista no espere al armador.
export async function marcarAlarmasReconocidas(ids, usuario, ts) {
  if (!ids?.length) return;
  await Alarma.collection.updateMany({ _id: { $in: ids }, reconocidoPor: null }, { $set: { reconocidoPor: usuario ?? null, reconocidoTs: ts } }, { maxTimeMS: MAX_TIME_MS });
  await Alarma.collection.updateMany({ _id: { $in: ids }, "evento.estado": "abierto" }, { $set: { "evento.estado": "reconocido" } }, { maxTimeMS: MAX_TIME_MS });
}
