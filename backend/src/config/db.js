// ./src/config/db.js
import mongoose from "mongoose";
import logger from "../lib/logger.js";

export async function conectarDB() {
    try {
        const uri = process.env.MONGO_URI;

        if (!uri) {
            throw new Error("La variable de entorno MONGO_URI no está definida.");
        }

        await mongoose.connect(uri);
        logger.info("Base de datos conectada con éxito");
    } catch (error) {
        logger.error({ err: error }, "Error al conectar a la Base de Datos");
        process.exit(1);
    }
}