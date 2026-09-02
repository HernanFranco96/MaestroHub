// ./src/services/socket.service.js

import { Server } from "socket.io";
import Device from "../models/device.model.js";
import { Event } from "../models/event.model.js";
import logger from "../lib/logger.js";

let ioInstance = null;

// Cuántos eventos recientes se envían "en vivo" por socket. El historial
// completo se consulta bajo demanda y paginado vía REST (GET /api/events),
// para no mandar por WebSocket una colección que crece sin cota.
const LIMITE_EVENTOS_LIVE = 50;

const ESTADOS_EVENTO = ["ACTIVO", "RECUPERADO", "INFO"];

/**
 * Arma el snapshot que se envía tanto en la sincronización inicial de un
 * cliente como en cada actualización en tiempo real: dispositivos + últimas
 * muestras, métricas resumen (total/online/offline), los últimos eventos, y
 * un resumen agregado (conteo por estado + tipos existentes) para que el
 * frontend pueda mostrar KPIs y el selector de filtros sin tener que cargar
 * el historial completo.
 */
async function construirSnapshot() {
  const devices = await Device.aggregate([
    { $addFields: { stringId: { $toString: "$_id" } } },
    {
      $lookup: {
        from: "metrics",
        let: { devIdStr: "$stringId", devIdObj: "$_id" },
        pipeline: [
          {
            $match: {
              $expr: {
                $or: [
                  { $eq: ["$device", "$$devIdStr"] },
                  { $eq: ["$device", "$$devIdObj"] },
                ],
              },
            },
          },
          { $sort: { timestamp: -1 } },
          { $limit: 5 },
        ],
        as: "muestras",
      },
    },
    {
      $addFields: {
        ultimaMuestra: { $first: "$muestras" },
        promedioDl: { $avg: "$muestras.dlTPut" },
        promedioUl: { $avg: "$muestras.ulTPut" },
        promedioClientes: { $avg: "$muestras.clientsOnline" },
      },
    },
  ]);

  const totalDevices = devices.length;
  const onlineDevices = devices.filter(
    (d) => d.ultimaMuestra?.status?.toUpperCase() === "ONLINE",
  ).length;
  const offlineDevices = devices.filter(
    (d) => d.ultimaMuestra?.status?.toUpperCase() === "OFFLINE",
  ).length;

  const metrics = [
    { title: "Total Devices", value: totalDevices },
    { title: "Online", value: onlineDevices },
    { title: "Offline", value: offlineDevices },
  ];

  const [events, conteoPorEstado, tipos] = await Promise.all([
    Event.find().sort({ inicio: -1 }).limit(LIMITE_EVENTOS_LIVE).lean(),
    Event.aggregate([{ $group: { _id: "$estado", total: { $sum: 1 } } }]),
    Event.distinct("tipo"),
  ]);

  const counts = { ACTIVO: 0, RECUPERADO: 0, INFO: 0 };
  for (const grupo of conteoPorEstado) {
    if (ESTADOS_EVENTO.includes(grupo._id)) counts[grupo._id] = grupo.total;
  }

  return {
    devices,
    metrics,
    events,
    resumenEventos: { counts, tipos: tipos.filter(Boolean) },
    timestamp: new Date(),
  };
}

export function initSocket(server) {
    ioInstance = new Server(server, {
        cors: {
            origin: "*",
            methods: ["GET", "POST"]
        }
    });

    // Autenticación opcional por API key: si no está configurada la variable
    // de entorno API_KEY, no se exige nada (compatibilidad con despliegues
    // existentes). Si está configurada, el cliente debe mandarla en
    // socket.handshake.auth.apiKey (ver frontend/src/components/Dashboard.jsx).
    ioInstance.use((socket, next) => {
        const apiKey = process.env.API_KEY;
        if (!apiKey) return next();

        const provista = socket.handshake.auth?.apiKey;
        if (provista === apiKey) return next();

        next(new Error("No autorizado"));
    });

    ioInstance.on("connection", async (socket) => {
        console.log(`⚡ Cliente conectado vía WebSockets: ${socket.id}`);

        try {
            const snapshot = await construirSnapshot();

            socket.emit("actualizacion-dispositivos", {
                mensaje: "Sincronización inicial",
                ...snapshot,
            });
        } catch (e) {
            logger.error({ err: e }, "Error enviando estado inicial al cliente");
        }

        socket.on("disconnect", () => {
            console.log(`🔌 Cliente desconectado: ${socket.id}`);
        });
    });

    return ioInstance;
}

export function getIO() {
    if (!ioInstance) {
        throw new Error("Socket.io no ha sido inicializado.");
    }
    return ioInstance;
}

export async function broadcastActualizacion() {
    if (!ioInstance) return;

    try {
        const snapshot = await construirSnapshot();

        ioInstance.emit("actualizacion-dispositivos", {
            mensaje: "Actualización en tiempo real",
            ...snapshot,
        });
    } catch (e) {
        logger.error({ err: e }, "Error haciendo broadcast por socket");
    }
}
