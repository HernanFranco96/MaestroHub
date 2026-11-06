// ./src/config/db.js
import mongoose from "mongoose";
import logger from "./logger.js";

export async function conectarDB() {
    try {
        const uri = process.env.MONGO_URI;

        if (!uri) {
            throw new Error("La variable de entorno MONGO_URI no está definida.");
        }

        // socketTimeoutMS: una consulta colgada no puede bloquear para siempre (el colector y las rutas usan maxTimeMS, esto es el respaldo).
        await mongoose.connect(uri, { socketTimeoutMS: 60000 });
        logger.info("Base de datos conectada con éxito");
    } catch (error) {
        logger.error({ err: error }, "Error al conectar a la Base de Datos");
        process.exit(1);
    }
}