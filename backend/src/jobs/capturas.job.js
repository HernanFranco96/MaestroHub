// ./src/jobs/capturas.job.js
import cron from "node-cron";
import { extraerAPs as extraer100 } from "../controllers/capturar_100.controller.js";
import {
  extraerAPs106,
  extraerAPs107,
} from "../controllers/capturar_450.controller.js";
import { broadcastActualizacion } from "../services/socket.service.js";
import { cargarConfig } from "../repositories/config.repository.js";
import { CronLock } from "../models/cronLock.model.js";
import logger from "../lib/logger.js";

const tareasDeCaptura = [
  { nombre: "cnMaestro 181.225.12.100", ejecutar: extraer100 },
  { nombre: "cnMaestro 10.10.128.106", ejecutar: extraerAPs106 },
  { nombre: "cnMaestro 10.10.128.107", ejecutar: extraerAPs107 },
];

let estaEjecutandose = false;

// Lock distribuido: si en el futuro el backend corre en más de una réplica,
// esto evita que dos instancias disparen capturas duplicadas en simultáneo.
// En una sola instancia agrega apenas dos consultas rápidas a Mongo por ciclo.
async function adquirirLock() {
  try {
    await CronLock.create({ _id: "captura", bloqueadoEn: new Date() });
    return true;
  } catch (error) {
    if (error?.code === 11000) return false; // ya lo tiene otra instancia
    throw error;
  }
}

async function liberarLock() {
  try {
    await CronLock.deleteOne({ _id: "captura" });
  } catch (error) {
    logger.error({ err: error }, "No se pudo liberar el lock del cron de capturas");
  }
}

async function lanzarTodo() {
  if (estaEjecutandose) {
    logger.warn("Una ronda de captura anterior sigue en curso en este proceso. Saltando este ciclo del cron.");
    return;
  }

  const obtuvoLock = await adquirirLock();
  if (!obtuvoLock) {
    logger.warn("Otra instancia ya está ejecutando la ronda de captura (lock distribuido). Saltando este ciclo.");
    return;
  }

  estaEjecutandose = true;
  logger.info("Iniciando ronda de captura (en paralelo por servidor)");

  try {
    // Recarga la configuración dinámica (perfiles de alarma / excluidos) una
    // vez por ronda, así los cambios hechos vía PUT /api/config/* se
    // aplican sin necesidad de reiniciar el proceso.
    await cargarConfig();

    // Los 3 servidores cnMaestro son independientes entre sí (no comparten
    // sesión ni límite de tasa), así que no hay motivo para capturarlos uno
    // por uno: se lanzan en paralelo y cada tarea maneja sus propios errores
    // internamente (ver controllers/capturar_*.controller.js), por lo que
    // Promise.allSettled aquí es sólo para no dejar promesas sueltas.
    const resultados = await Promise.allSettled(
      tareasDeCaptura.map((tarea) => tarea.ejecutar()),
    );

    resultados.forEach((resultado, index) => {
      if (resultado.status === "rejected") {
        logger.error(
          { err: resultado.reason, tarea: tareasDeCaptura[index].nombre },
          "Error crítico no controlado ejecutando tarea de captura",
        );
      }
    });

    logger.info("Ronda de captura finalizada. Emitiendo por WebSockets...");
    await broadcastActualizacion();
  } catch (dbError) {
    logger.error({ err: dbError }, "Error al procesar datos en el cron");
  } finally {
    estaEjecutandose = false;
    await liberarLock();
  }
}

export function iniciarCronCapturas() {
  lanzarTodo();
  cron.schedule("*/5 * * * *", () => lanzarTodo(), {
    timezone: "America/Argentina/Buenos_Aires",
  });
  logger.info("Cron de capturas activo (cada 5 minutos, servidores en paralelo, con lock distribuido)");
}
