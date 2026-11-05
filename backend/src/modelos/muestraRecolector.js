import mongoose from "mongoose";

// Una por ronda de recolección. TTL de 30 días sobre `fecha`.
const esquema = new mongoose.Schema(
  {
    ts: Number,
    fecha: Date,
    ms: Number,
    bytesRed: Number,
    equipos: Number,
    error: mongoose.Schema.Types.Mixed,
    hueco: Boolean,
  },
  { collection: "muestras_recolector", versionKey: false },
);
esquema.index({ fecha: 1 }, { expireAfterSeconds: 30 * 86400 });

export default mongoose.models.MuestraRecolector || mongoose.model("MuestraRecolector", esquema);
