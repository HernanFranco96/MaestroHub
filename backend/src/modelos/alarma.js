import mongoose from "mongoose";

// Alarma guardada: copia de lo que pasó alrededor de un evento (AP y clientes), _id = id del evento. Sin TTL: no vence,
// pero a los 90 días pierde el detalle y queda el resumen (repos/alarmas.js compactarAlarmasViejas, alarmas/retencion.js).
// El documento lo escribe repos/alarmas.js con el driver nativo; el esquema solo declara los índices.
const esquema = new mongoose.Schema(
  { _id: String, mac: String, torre: String, inicioTs: Number, cerrada: Boolean, clasificacion: mongoose.Schema.Types.Mixed },
  { collection: "alarmas", versionKey: false, strict: false },
);
esquema.index({ mac: 1, inicioTs: -1 });
esquema.index({ torre: 1, inicioTs: -1 });
esquema.index({ "clasificacion.causa": 1, inicioTs: -1 });
esquema.index({ inicioTs: -1 });
esquema.index({ cerrada: 1 });

export default mongoose.models.Alarma || mongoose.model("Alarma", esquema);
