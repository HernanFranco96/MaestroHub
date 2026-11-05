import mongoose from "mongoose";

// Una muestra por cada lstUpd nuevo del AP. TTL de 90 días sobre `fecha`.
const esquema = new mongoose.Schema(
  {
    mac: String,
    lstUpd: Number,
    ts: Number,
    fecha: Date,
    metricas: mongoose.Schema.Types.Mixed,
    nosta: Number,
    clientesOnline: Number,
    agregadosSm: mongoose.Schema.Types.Mixed,
  },
  { collection: "metricas_ap", versionKey: false },
);
esquema.index({ mac: 1, lstUpd: 1 }, { unique: true });
esquema.index({ fecha: 1 }, { expireAfterSeconds: 90 * 86400 });

export default mongoose.models.MetricaAp || mongoose.model("MetricaAp", esquema);
