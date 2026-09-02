// ./src/models/cronLock.model.js
import mongoose from "mongoose";

// Lock distribuido para el cron de capturas: si en algún momento el backend
// corre en más de una réplica, el índice único sobre _id garantiza que sólo
// una instancia pueda "sostener" el documento a la vez. El índice TTL sobre
// `bloqueadoEn` libera el lock automáticamente a los 5 minutos si el proceso
// que lo tomó se cae antes de liberarlo explícitamente.
const cronLockSchema = new mongoose.Schema({
  _id: { type: String, default: "captura" },
  bloqueadoEn: { type: Date, default: Date.now, expires: 300 },
});

export const CronLock = mongoose.model("CronLock", cronLockSchema);
