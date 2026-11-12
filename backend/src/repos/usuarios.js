// Persistencia de usuarios. Driver nativo, como los demás repos. _id = nombre de usuario en minúsculas.
import mongoose from "mongoose";

const MAX_TIME_MS = 5000;
const col = () => mongoose.connection.collection("usuarios");

// _id ya es único; el índice por rol/activo acelera contarAdminsActivos.
export async function asegurarIndicesUsuarios() {
  await col().createIndex({ rol: 1, activo: 1 });
}

export async function crearUsuario({ usuario, nombre, rol, hash }) {
  const ahora = new Date();
  try {
    await col().insertOne({ _id: usuario, nombre, rol, activo: true, hash, creado: ahora, actualizado: ahora });
    return true;
  } catch (e) {
    if (e?.code === 11000) return false;
    throw e;
  }
}

export const leerUsuario = (usuario) => col().findOne({ _id: usuario }, { maxTimeMS: MAX_TIME_MS });

export const listarUsuarios = () =>
  col().find({}, { projection: { hash: 0 }, sort: { _id: 1 }, limit: 1000, maxTimeMS: MAX_TIME_MS }).toArray();

export async function actualizarUsuario(usuario, { nombre, rol, activo, hash } = {}) {
  const cambios = Object.fromEntries(
    Object.entries({ nombre, rol, activo, hash }).filter(([, v]) => v !== undefined),
  );
  const r = await col().updateOne({ _id: usuario }, { $set: { ...cambios, actualizado: new Date() } });
  return r.matchedCount === 1;
}

export const contarAdminsActivos = () =>
  col().countDocuments({ rol: "admin", activo: true }, { maxTimeMS: MAX_TIME_MS });
