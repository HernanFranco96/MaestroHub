import mongoose from "mongoose";

// `config`: un solo documento _id "actual" con umbrales { clave: n }, porModelo [{ modelo, caidaPct?, caidaMin? }] y excluidos [mac].
// `config_historial`: un documento por cambio { ts, usuario, antes, despues, fecha }; TTL de 1 año sobre `fecha`.
const esquemaConfig = new mongoose.Schema({ _id: String }, { collection: "config", versionKey: false, strict: false });
const esquemaHistorial = new mongoose.Schema(
  { ts: Number, usuario: String, antes: mongoose.Schema.Types.Mixed, despues: mongoose.Schema.Types.Mixed, fecha: Date },
  { collection: "config_historial", versionKey: false },
);
esquemaHistorial.index({ ts: -1 });
esquemaHistorial.index({ fecha: 1 }, { expireAfterSeconds: 365 * 86400 });

export const Config = mongoose.models.Config || mongoose.model("Config", esquemaConfig);
export const HistorialConfig = mongoose.models.HistorialConfig || mongoose.model("HistorialConfig", esquemaHistorial);
