// ./src/models/config.model.js
import mongoose from "mongoose";

// Configuración editable en caliente (sin redeploy): perfiles de alarma por
// tipo de AP y lista de IPs excluidas del monitoreo. Si no existe un
// documento para una clave dada, se usan los valores por defecto embebidos
// en el código (ver repositories/config.repository.js).
const configSchema = new mongoose.Schema(
  {
    clave: { type: String, required: true, unique: true },
    valor: { type: mongoose.Schema.Types.Mixed, required: true },
  },
  { timestamps: true },
);

export const Config = mongoose.model("Config", configSchema);
