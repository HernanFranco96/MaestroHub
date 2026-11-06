// Configuración vigente para el motor y las rutas: se lee de la base como mucho cada `ttlMs` y se refresca al guardar.
// Si la base falla se sigue con lo último conocido (o los valores iniciales): un ajuste nunca detiene una ronda.
import { configEfectiva } from "./ajustes.js";
import loggerPorDefecto from "./logger.js";

export function crearServicioConfig({ repos, logger = loggerPorDefecto, ahora = () => Date.now(), ttlMs = 60000 }) {
  let cache = null; // { valor, ts }

  async function refrescar() {
    const valor = configEfectiva(await repos.leerDocConfig(), logger);
    cache = { valor, ts: ahora() };
    return valor;
  }

  async function obtener() {
    if (cache && ahora() - cache.ts < ttlMs) return cache.valor;
    try {
      return await refrescar();
    } catch (err) {
      logger.error({ err }, "Config: no se pudo leer; se sigue con la última conocida");
      return cache?.valor ?? configEfectiva(null, logger);
    }
  }

  return { obtener, refrescar };
}
