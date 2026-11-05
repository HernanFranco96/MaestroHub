import { Router } from "express";

// `estado` viene de colector.estado(); `apsConocidos` es la cantidad de identidades guardadas.
export function armarSalud(estado, apsConocidos, ahora) {
  return {
    ultimaRondaTs: estado.ultimaRondaTs,
    ultimaExitosaTs: estado.ultimaExitosaTs,
    edadS: estado.ultimaExitosaTs == null ? null : Math.round((ahora - estado.ultimaExitosaTs) / 1000),
    ultimoError: estado.ultimoError,
    rondasHoy: estado.rondasHoy,
    huecosHoy: estado.huecosHoy,
    apsConocidos,
    apsEnLinea: estado.apsEnLinea,
  };
}

export function crearRutaSalud({ colector, repos, ahora = () => Date.now() }) {
  const router = Router();
  router.get("/salud", async (_req, res) => {
    try {
      res.json(armarSalud(colector.estado(), await repos.contarAps(), ahora()));
    } catch {
      res.status(500).json({ error: "No se pudo leer la salud del colector" });
    }
  });
  return router;
}
