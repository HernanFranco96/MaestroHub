// Persistencia de sesiones. _id = sha256 hex del token (el token no se guarda). Mongo borra las vencidas por TTL
// sobre `vence`; como el TTL corre cada ~60 s, quien lee igual compara `vence` con la hora.
import mongoose from "mongoose";

const MAX_TIME_MS = 5000;
const col = () => mongoose.connection.collection("sesiones");

export async function asegurarIndicesSesiones() {
  await col().createIndex({ vence: 1 }, { expireAfterSeconds: 0 });
  await col().createIndex({ usuario: 1 });
}

export async function insertarSesion({ id, usuario, vence, creada }) {
  await col().insertOne({ _id: id, usuario, vence, creada });
}

export const leerSesionPorId = (id) => col().findOne({ _id: id }, { maxTimeMS: MAX_TIME_MS });

export async function borrarSesionPorId(id) {
  await col().deleteOne({ _id: id });
}

export async function borrarSesionesDeUsuario(usuario) {
  await col().deleteMany({ usuario });
}
