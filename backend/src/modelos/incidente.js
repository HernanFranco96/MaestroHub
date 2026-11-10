import mongoose from "mongoose";

// Agrupación de eventos de una torre o de la red. _id = "<alcance>|<clave>|<ts de apertura>".
// cierre: recuperado | absorbido (una torre que pasó a un incidente de red). TTL de 1 año sobre `fecha`.
const esquema = new mongoose.Schema(
  {
    _id: String,
    alcance: { type: String, enum: ["torre", "red"] },
    clave: String,
    rotulo: String,
    estado: { type: String, enum: ["abierto", "reconocido", "cerrado"] },
    cierre: String,
    inicioTs: Number,
    finTs: Number,
    eventoIds: [String],
    repeticiones: Number,
    ultimaRepeticionTs: Number, // inicio de la última repetición: "3 veces en 20 min"
    fecha: Date,
  },
  { collection: "incidentes", versionKey: false },
);
esquema.index({ estado: 1, inicioTs: -1 });
esquema.index({ inicioTs: -1 });
esquema.index({ fecha: 1 }, { expireAfterSeconds: 365 * 86400 });

export default mongoose.models.Incidente || mongoose.model("Incidente", esquema);
