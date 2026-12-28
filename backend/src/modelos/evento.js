import mongoose from "mongoose";

// Evento de pérdida de clientes de un AP. _id = "<mac>|<inicioTs del detector, sin refinar>", estable e idempotente.
// `inicioTs` es el refinado con dnTime, el que ve la interfaz. cierre: recuperado | sin_recuperacion | operador | excluido.
// TTL de 1 año sobre `fecha`.
const esquema = new mongoose.Schema(
  {
    _id: String,
    mac: String,
    torre: String,
    nombreAp: String,
    clase: String,
    estado: { type: String, enum: ["abierto", "reconocido", "cerrado"] },
    cierre: { type: String, enum: ["recuperado", "sin_recuperacion", "operador", "excluido"] },
    inicioTs: Number,
    inicioIncierto: Boolean, // no se vio empezar (primer contacto o hueco largo): la pantalla dice "antes de HH:MM"
    finTs: Number,
    referencia: Number,
    clientesAlCierre: Number, // sin referencia el evento cierra con los clientes que haya: se guardan y se muestran
    confirmada: Boolean,
    motivosConfirmacion: [String],
    reinicioAlCaer: mongoose.Schema.Types.Mixed, // { antes, despues } de rebCnt si el AP ya se había reiniciado en la primera métrica tras el inicio
    repeticiones: Number,
    ultimaRepeticionTs: Number, // inicio de la última repetición: "3 veces en 20 min"
    avisoReabre: Boolean, // ya se dio el único aviso de reapertura
    episodios: [mongoose.Schema.Types.Mixed], // { inicioTs, finTs, clase, evidencia }
    incidenteId: String,
    sinContactoProlongado: Boolean,
    fecha: Date,
  },
  { collection: "eventos", versionKey: false },
);
esquema.index({ estado: 1, inicioTs: -1 });
esquema.index({ mac: 1, inicioTs: -1 });
esquema.index({ torre: 1, inicioTs: -1 });
esquema.index({ incidenteId: 1, inicioTs: -1 }, { sparse: true }); // CSV de un incidente
esquema.index({ inicioTs: -1 });
esquema.index({ estado: 1, finTs: -1 }); // cerrados en la última hora, para la grilla de /api/ahora
esquema.index({ fecha: 1 }, { expireAfterSeconds: 365 * 86400 });

export default mongoose.models.Evento || mongoose.model("Evento", esquema);
