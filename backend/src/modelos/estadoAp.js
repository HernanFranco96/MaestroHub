import mongoose from "mongoose";

// Un documento por AP y hora UTC; `m` guarda una entrada cada 30 s.
// _id = "<mac>|<hora ISO>". `fecha` (inicio de la hora) alimenta el TTL de 90 días.
const esquema = new mongoose.Schema(
  {
    _id: String,
    mac: String,
    hora: Date,
    fecha: Date,
    m: [{ _id: false, ts: Number, clientes: Number, offline: Number, nosta: Number, enLinea: Boolean, lstUpd: mongoose.Schema.Types.Mixed, hueco: Boolean }],
  },
  { collection: "estado_ap", versionKey: false },
);
esquema.index({ hora: 1 });
esquema.index({ fecha: 1 }, { expireAfterSeconds: 90 * 86400 });

export default mongoose.models.EstadoAp || mongoose.model("EstadoAp", esquema);
