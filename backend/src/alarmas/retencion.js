// Retención de alarmas: al minuto de arrancar y después cada 6 h, compacta las alarmas cerradas de más de 90 días
// (repos/alarmas.js compactarAlarmasViejas). Un error se registra y se reintenta en la próxima vuelta: nunca corta la app.
import loggerPorDefecto from "../config/logger.js";

const PRIMERA_MS = 60000;
const CADA_MS = 6 * 3600000;

export function crearRetencionAlarmas({ repos, logger = loggerPorDefecto, reloj = Date.now, programar = setTimeout, cancelar = clearTimeout }) {
  let temporizador = null;
  let parando = false;
  async function vuelta() {
    try {
      const n = await repos.compactarAlarmasViejas({ ahora: reloj() });
      if (n) logger.info({ compactadas: n }, "Alarmas: detalle de alarmas viejas eliminado");
    } catch (err) {
      logger.error({ err }, "Alarmas: no se pudo compactar las alarmas viejas");
    }
    if (!parando) temporizador = programar(vuelta, CADA_MS);
  }
  return {
    iniciar() { parando = false; temporizador = programar(vuelta, PRIMERA_MS); },
    detener() { parando = true; cancelar(temporizador); temporizador = null; },
  };
}
