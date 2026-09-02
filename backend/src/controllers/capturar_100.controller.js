// ./src/controllers/capturar_100.controller.js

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
import { procesarDatosAPs100 } from "../lib/procesador.100.aps.js";
import { broadcastActualizacion } from "../services/socket.service.js";
import { procesarMonitoreoDeAPs } from "../services/monitor.service.js";
import logger from "../lib/logger.js";

const IP_SERVER = "181.225.12.100";
const CREDENCIALES = {
  username: process.env.CNMAESTRO_USER,
  password: process.env.CNMAESTRO_PASS,
};

if (!CREDENCIALES.username || !CREDENCIALES.password) {
  throw new Error(
    "[capturar_100] Faltan CNMAESTRO_USER / CNMAESTRO_PASS en las variables de entorno.",
  );
}
const CAMPOS_100 =
  "tid,nid,mac,pmac,eType,mode,loc,online,offline,totalDevices,sys.online,sys.nosta,sys.cpus,sys.prodName,mgmt,onboarding,cfg,net,model,name,sw_version,uptime,lstUpd,sn,radio.dlTPut,radio.ulTPut,radio.dlframeutil,radio.ulframeutil,radio.dlRetransPktsPer,radio.chWidth,radio.txPower,radio.rfFreq,gps.numTracked,radio.dlMCS,radio.ulMCS";

export async function extraerAPs() {
  try {
    logger.info({ ipServer: IP_SERVER }, "Iniciando captura");

    // 1. Consultar API de cnMaestro
    const devicesRaw = await consultarCnMaestro(
      IP_SERVER,
      CREDENCIALES,
      CAMPOS_100,
    );

    // 2. Obtener estado histórico actual de dispositivos desde MongoDB
    let historico = await obtenerEstadoActualMongo(IP_SERVER);

    // 3. OBTENER LAS ALARMAS ACTIVAS ACTUALES (¡Aquí usas la primera función que no se usaba!)
    let alarmasActivasMap = await obtenerAlarmasActivasMongo(IP_SERVER);

    // 4. Procesar datos pasándole también el mapa de alarmas activas
    // (Tu procesador debería evaluar los APs y actualizar el alarmasActivasMap: creando o cerrando alarmas)
    const {
      historico: historicoActualizado,
      eventosNuevos,
      alarmasActualizadas,
    } = procesarDatosAPs100(
      devicesRaw,
      historico,
      alarmasActivasMap,
      IP_SERVER,
    );

    // 5. Analizar CPU y clientes (no persiste ni emite todavía)
    const eventosMonitoreo = procesarMonitoreoDeAPs(
      Object.values(historicoActualizado),
      alarmasActualizadas,
    );

    const todosLosEventos = [...eventosNuevos, ...eventosMonitoreo];

    for (const evento of todosLosEventos) {
      await guardarHistorialMongo(evento, IP_SERVER);
    }

    // 6. Guardar dispositivos, métricas y alarmas como tenías planeado
    await guardarDatosProcesadosMongo(IP_SERVER, historicoActualizado);
    await guardarAlarmasActivasMongo(IP_SERVER, alarmasActualizadas);

    // 7. Recién ahora que TODO quedó persistido emitimos una única
    // actualización consistente por WebSockets (dispositivos + métricas +
    // eventos ya reflejan este ciclo de captura).
    await broadcastActualizacion();

    if (todosLosEventos.length > 0) {
      logger.info(
        { ipServer: IP_SERVER, cantidad: todosLosEventos.length },
        "Eventos detectados en esta ronda",
      );
    }

    logger.info({ ipServer: IP_SERVER }, "Proceso finalizado exitosamente");
  } catch (error) {
    logger.error({ err: error, ipServer: IP_SERVER }, "Error crítico en ejecución de captura");

    try {
      await guardarHistorialMongo(
        {
          tipo: "CAPTURE_FAILED",
          severidad: "WARNING",
          ap: `Servidor ${IP_SERVER}`,
          ip: IP_SERVER,
          mensaje: `No se pudo completar la captura en ${IP_SERVER}: ${error.message}`,
          inicio: Date.now(),
        },
        IP_SERVER,
      );
      await broadcastActualizacion();
    } catch (persistError) {
      logger.error({ err: persistError, ipServer: IP_SERVER }, "No se pudo registrar el evento CAPTURE_FAILED");
    }
  }
}
