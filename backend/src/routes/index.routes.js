// index.routes.js corregido
import { Router } from "express";
import Device from "../models/device.model.js";
import { Event } from "../models/event.model.js";
import logger from "../lib/logger.js";

const router = Router();

const ESTADOS_EVENTO = ["ACTIVO", "RECUPERADO", "INFO"];

router.get("/", (req, res) => {
    res.json({
        status: "OK",
        service: "Monitor API",
        timestamp: new Date()
    });
});

router.get("/status", (req, res) => {
    res.json({
        cron: "activo",
        hora: new Date()
    });
});

router.get("/devices", async (req, res) => {
    try {
        const devices = await Device.aggregate([
            {
                $addFields: {
                    stringId: { $toString: "$_id" }
                }
            },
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
                                        { $eq: ["$device", "$$devIdObj"] }
                                    ]
                                }
                            }
                        },
                        { $sort: { timestamp: -1 } },
                        { $limit: 5 }
                    ],
                    as: "muestras"
                }
            },
            {
                $addFields: {
                    ultimaMuestra: { $first: "$muestras" },
                    promedioDl: { $avg: "$muestras.dlTPut" },
                    promedioUl: { $avg: "$muestras.ulTPut" },
                    promedioClientes: { $avg: "$muestras.clientsOnline" },
                    promedioFrameDL: { $avg: "$muestras.dlFrmUtil" },
                    promedioFrameUL: { $avg: "$muestras.ulFrmUtil" }
                }
            }
        ]);
        
        res.json(devices);
    } catch (error) {
        logger.error({ err: error }, "Error al obtener dispositivos con métricas");
        res.status(500).json({ error: "Error al obtener los dispositivos" });
    }
});

router.get("/metrics", async (req, res) => {
    try {
        // Opcional: si quieres que /metrics use el mismo criterio de estado online basado en la última muestra
        const devices = await Device.aggregate([
            {
                $addFields: {
                    stringId: { $toString: "$_id" }
                }
            },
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
                                        { $eq: ["$device", "$$devIdObj"] }
                                    ]
                                }
                            }
                        },
                        { $sort: { timestamp: -1 } },
                        { $limit: 1 }
                    ],
                    as: "ultima"
                }
            },
            {
                $addFields: {
                    statusUltima: { $toUpper: { $ifNull: [{ $getField: { field: "status", input: { $first: "$ultima" } } }, "SIN DATOS"] } }
                }
            }
        ]);

        const totalDevices = devices.length;
        const onlineDevices = devices.filter(d => d.statusUltima === "ONLINE").length;
        const offlineDevices = devices.filter(d => d.statusUltima === "OFFLINE").length;

        res.json([
            { title: "Total Devices", value: totalDevices },
            { title: "Online", value: onlineDevices },
            { title: "Offline", value: offlineDevices }
        ]);
    } catch (error) {
        logger.error({ err: error }, "Error al obtener métricas");
        res.status(500).json({ error: "Error al obtener las métricas" });
    }
});

// Resumen agregado, independiente de paginación/filtros: conteo de eventos
// por estado (para los KPIs del dashboard) y tipos existentes (para el
// selector de filtros). Se calcula sobre TODA la colección, no sólo sobre la
// página actual, así los contadores no varían según qué página esté mirando
// el usuario.
router.get("/events/resumen", async (req, res) => {
    try {
        const [conteoPorEstado, tipos] = await Promise.all([
            Event.aggregate([{ $group: { _id: "$estado", total: { $sum: 1 } } }]),
            Event.distinct("tipo"),
        ]);

        const counts = { ACTIVO: 0, RECUPERADO: 0, INFO: 0 };
        for (const grupo of conteoPorEstado) {
            if (ESTADOS_EVENTO.includes(grupo._id)) counts[grupo._id] = grupo.total;
        }

        res.json({ counts, tipos: tipos.filter(Boolean) });
    } catch (error) {
        logger.error({ err: error }, "Error al obtener resumen de eventos");
        res.status(500).json({ error: "Error al obtener el resumen de eventos" });
    }
});

// Listado paginado y filtrable de eventos. Antes esto devolvía TODO el
// historial en una sola respuesta (y también se emitía completo por
// WebSocket en cada actualización); con la base de eventos creciendo para
// siempre, eso se iba a poner cada vez más lento. Ahora por defecto trae
// sólo la página más reciente (ver frontend/src/services/api.js).
router.get("/events", async (req, res) => {
    try {
        const { estado, tipo } = req.query;

        const pageNum = Math.max(1, parseInt(req.query.page, 10) || 1);
        const limitNum = Math.min(200, Math.max(1, parseInt(req.query.limit, 10) || 50));

        const match = {};
        if (estado && ESTADOS_EVENTO.includes(estado.toUpperCase())) {
            match.estado = estado.toUpperCase();
        }
        if (tipo) {
            match.tipo = tipo;
        }

        const [resultado] = await Event.aggregate([
            { $match: match },
            { $sort: { inicio: -1 } },
            {
                $facet: {
                    metadata: [{ $count: "total" }],
                    datos: [
                        { $skip: (pageNum - 1) * limitNum },
                        { $limit: limitNum },
                        {
                            $lookup: {
                                from: "devices",
                                let: { deviceIp: "$ip" },
                                pipeline: [
                                    { $match: { $expr: { $eq: ["$ip", "$$deviceIp"] } } }
                                ],
                                as: "deviceInfo"
                            }
                        },
                        {
                            $addFields: {
                                device: { $first: "$deviceInfo" }
                            }
                        },
                        {
                            $lookup: {
                                from: "metrics",
                                let: { devId: "$device._id" },
                                pipeline: [
                                    { $match: { $expr: { $eq: ["$device", "$$devId"] } } },
                                    { $sort: { timestamp: -1 } },
                                    { $limit: 5 }
                                ],
                                as: "muestras"
                            }
                        },
                        { $project: { deviceInfo: 0 } }
                    ]
                }
            }
        ]);

        const total = resultado?.metadata?.[0]?.total || 0;

        res.json({
            items: resultado?.datos || [],
            total,
            page: pageNum,
            limit: limitNum,
            pages: Math.max(1, Math.ceil(total / limitNum)),
        });
    } catch (error) {
        logger.error({ err: error }, "Error al obtener eventos");
        res.status(500).json({ error: "Error al obtener los eventos" });
    }
});

export default router;