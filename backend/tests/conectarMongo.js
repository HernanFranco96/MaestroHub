// Conexión al Mongo de prueba. Sin Mongo las pruebas fallan: saltearlas en silencio da un verde falso.
// SIN_MONGO=1 las saltea de forma explícita. Devuelve el motivo del salto, o false si conectó.
import mongoose from "mongoose";

const URI = process.env.MONGO_URI_PRUEBA || "mongodb://127.0.0.1:27118/maestrohub_prueba";

export async function conectarMongoPrueba() {
  try {
    await mongoose.connect(URI, { serverSelectionTimeoutMS: 2000 });
    return false;
  } catch (e) {
    const motivo = `Mongo de prueba no disponible en ${URI}: ${e.message}`;
    if (process.env.SIN_MONGO === "1") {
      console.warn(`${motivo} (salteado por SIN_MONGO=1)`);
      return motivo;
    }
    throw new Error(`${motivo}. Levantarlo con tests/mongo-prueba.sh up, o usar SIN_MONGO=1 para saltear estas pruebas a propósito.`);
  }
}
