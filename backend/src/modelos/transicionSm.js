import mongoose from "mongoose";

// Cambio de estado de un SM. `de`/`a`: true=en línea, false=caído, null=desconocido.
// TTL de 1 año sobre `fecha`. El índice único (smMac, ts) hace idempotente el reintento.
const esquema = new mongoose.Schema(
  {
    ts: Number,
    fecha: Date,
    smMac: String,
    apMac: String,
    de: Boolean,
    a: Boolean,
    motivo: mongoose.Schema.Types.Mixed,
    dnTime: Number,
  },
  { collection: "transiciones_sm", versionKey: false },
);
esquema.index({ smMac: 1, ts: 1 }, { unique: true });
esquema.index({ apMac: 1, ts: 1 });
esquema.index({ fecha: 1 }, { expireAfterSeconds: 365 * 86400 });

export default mongoose.models.TransicionSm || mongoose.model("TransicionSm", esquema);
