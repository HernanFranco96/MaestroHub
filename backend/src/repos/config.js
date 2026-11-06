// Persistencia de los ajustes. Driver nativo, como los demás repos; toda lectura con tope de tiempo y de cantidad.
import { Config, HistorialConfig } from "../modelos/config.js";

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
