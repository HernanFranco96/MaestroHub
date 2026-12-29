import mongoose from "mongoose";

// _id "avisos_cero": estado de los avisos por Discord. _id "motor": { ts, detectores: { mac: EstadoDetector }, agrupador, confirmaciones, dudaTs, rachas }.
const esquema = new mongoose.Schema({ _id: String }, { collection: "estado_motor", versionKey: false, strict: false });

export default mongoose.models.EstadoMotor || mongoose.model("EstadoMotor", esquema);
