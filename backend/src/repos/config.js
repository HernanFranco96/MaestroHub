// Persistencia de los ajustes. Driver nativo, como los demás repos; toda lectura con tope de tiempo y de cantidad.
import { Config, HistorialConfig } from "../modelos/config.js";
import Ap from "../modelos/ap.js";

const MAX_TIME_MS = 5000;
const ID = "actual";
export const MAX_HISTORIAL = 50;

export async function asegurarIndicesConfig() {
  await HistorialConfig.createIndexes();
}

export const leerDocConfig = () => Config.collection.findOne({ _id: ID }, { maxTimeMS: MAX_TIME_MS });

export async function guardarDocConfig(doc) {
  await Config.collection.replaceOne({ _id: ID }, { ...doc, _id: ID }, { upsert: true });
}

export async function agregarHistorial(entrada) {
  return (await HistorialConfig.collection.insertOne(entrada)).insertedId;
}

export async function borrarHistorial(id) {
  await HistorialConfig.collection.deleteOne({ _id: id });
}

export const listarHistorial = () =>
  HistorialConfig.collection
    .find({}, { projection: { fecha: 0 }, sort: { ts: -1 }, limit: MAX_HISTORIAL, maxTimeMS: MAX_TIME_MS })
    .toArray();

// { MAC en mayúsculas: nombre } de los AP de la lista (para mostrar la lista negra con nombres). Las MAC sin identidad no
// aparecen. Busca las dos formas de cada MAC: la identidad la guarda como la informó cnMaestro.
export async function leerNombresAps(macs) {
  if (!macs?.length) return {};
  const variantes = [...new Set(macs.flatMap((m) => [m.toUpperCase(), m.toLowerCase()]))];
  const docs = await Ap.collection
    .find({ _id: { $in: variantes } }, { projection: { nombre: 1 }, limit: variantes.length, maxTimeMS: MAX_TIME_MS })
    .toArray();
  return Object.fromEntries(docs.filter((d) => typeof d.nombre === "string" && d.nombre).map((d) => [d._id.toUpperCase(), d.nombre]));
}
