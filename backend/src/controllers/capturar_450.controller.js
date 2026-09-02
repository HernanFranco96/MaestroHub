// ./src/controllers/capturar_450.controller.js

import "dotenv/config";
import { consultarCnMaestro } from "../services/cnmaestro.service.js";
import {
  obtenerEstadoActualMongo,
  guardarDatosProcesadosMongo,
} from "../repositories/device.repository.js";
import {
  guardarHistorialMongo,
  obtenerAlarmasActivasMongo,
  guardarAlarmasActivasMongo,
} from "../repositories/event.repository.js";
import { procesarDatosAPs } from "../lib/procesador.aps.js";
import { broadcastActualizacion } from "../services/socket.service.js";
import { procesarMonitoreoDeAPs } from "../services/monitor.service.js";
import logger from "../lib/logger.js";

const CREDENCIALES = {
  username: process.env.CNMAESTRO_USER,
  password: process.env.CNMAESTRO_PASS,
};

if (!CREDENCIALES.username || !CREDENCIALES.password) {
  throw new Error(
    "[capturar_450] Faltan CNMAESTRO_USER / CNMAESTRO_PASS en las variables de entorno.",
  );
}

const CAMPOS_COMUNES =
  "tid,nid,mac,pmac,eType,mode,loc,online,offline,totalDevices,sys.online,sys.nosta,sys.cpus,sys.prodName,mgmt,onboarding,cfg,net,model,name,sw_version,uptime,lstUpd,sn,radio.dlTPut,radio.ulTPut,radio.dlframeutil,radio.ulframeutil,radio.dlRetransPktsPer,radio.chWidth,radio.txPower,radio.rfFreq,gps.numTracked,radio.dlMCS,radio.ulMCS";

/**
 * Función centralizada para procesar la captura de cualquier servidor cnMaestro
 * @param {string} ipServer - Dirección IP del servidor (ej. "10.10.128.106")
 */
async function ejecutarCaptura(ipServer) {
  try {
    logger.info({ ipServer }, "Iniciando captura");

    // 1. Consultar API de cnMaestro
    const devicesRaw = await consultarCnMaestro(
      ipServer,
      CREDENCIALES,
      CAMPOS_COMUNES,
    );

    // 2. Obtener estado histórico actual de dispositivos desde MongoDB
    let historico = await obtenerEstadoActualMongo(ipServer);

    // 3. OBTENER LAS ALARMAS ACTIVAS ACTUALES
    let alarmasActivasMap = await obtenerAlarmasActivasMongo(ipServer);

    // 4. Procesar datos pasándole también el mapa de alarmas activas
    const {
      historico: historicoActualizado,
      eventosNuevos,
      alarmasActualizadas,
    } = procesarDatosAPs(devicesRaw, historico, alarmasActivasMap, ipServer);

    const eventosMonitoreo = procesarMonitoreoDeAPs(
      Object.values(historicoActualizado),
      alarmasActualizadas,
    );

    const todosLosEventos = [...eventosNuevos, ...eventosMonitoreo];

    for (const evento of todosLosEventos) {
      await guardarHistorialMongo(evento, ipServer);
    }

    // 5. Guardar dispositivos, métricas y alarmas
    await guardarDatosProcesadosMongo(ipServer, historicoActualizado);
    await guardarAlarmasActivasMongo(ipServer, alarmasActualizadas);

    // 6. Recién ahora que TODO quedó persistido emitimos una única
    // actualización consistente por WebSockets.
    await broadcastActualizacion();

    if (todosLosEventos.length > 0) {
      logger.info(
        { ipServer, cantidad: todosLosEventos.length },
        "Eventos detectados en esta ronda",
      );
    }

    logger.info({ ipServer }, "Proceso finalizado exitosamente");
  } catch (error) {
    logger.error({ err: error, ipServer }, "Error crítico en ejecución de captura");

    try {
      await guardarHistorialMongo(
        {
          tipo: "CAPTURE_FAILED",
          severidad: "WARNING",
          ap: `Servidor ${ipServer}`,
          ip: ipServer,
          mensaje: `No se pudo completar la captura en ${ipServer}: ${error.message}`,
          inicio: Date.now(),
        },
        ipServer,
      );
      await broadcastActualizacion();
    } catch (persistError) {
      logger.error({ err: persistError, ipServer }, "No se pudo registrar el evento CAPTURE_FAILED");
    }
  }
}

// Exportamos funciones independientes para mantener compatibilidad con tus Cron / Schedulers actuales
export async function extraerAPs106() {
  await ejecutarCaptura("10.10.128.106");
}

export async function extraerAPs107() {
  await ejecutarCaptura("10.10.128.107");
}
