import mongoose from "mongoose";

// Identidad del AP por MAC (_id = mac). Sin TTL: son unos 324 documentos.
const esquema = new mongoose.Schema(
  {
    _id: String,
    nombre: String, ip: String, modelo: String, firmware: String,
    torre: String, red: String, serie: String,
    actualizado: Date,
  },
  { collection: "aps", versionKey: false },
);

export default mongoose.models.ApEpmp || mongoose.model("ApEpmp", esquema);
