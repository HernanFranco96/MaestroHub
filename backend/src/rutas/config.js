// GET/PUT /api/config: umbrales, modelos con umbrales propios y lista negra (`excluidos`), con historial de cambios.
// El GET y la respuesta del PUT traen además `nombresExcluidos` { mac: nombre }, solo de lectura: el PUT no lo acepta.
// Va detrás de exigirSesion: leer puede cualquiera con sesión; guardar, solo el administrador. El historial
// registra el usuario de la sesión.
import express, { Router } from "express";
import { crearManejar, erroresCuerpo } from "./comun.js";
import { exigirAdmin } from "../auth/sesiones.js";
import { validarConfig, LIMITES } from "../config/ajustes.js";
import loggerPorDefecto from "../config/logger.js";

const claves = (u) => Object.fromEntries(Object.keys(LIMITES).map((k) => [k, u[k]]));
const aLista = (porModelo) => Object.entries(porModelo).map(([modelo, v]) => ({ modelo, ...v }));
const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// Qué cambió, en el formato del historial: solo las partes que difieren.
function diferencias(antes, despues) {
  const a = {}, d = {};
  for (const k of Object.keys(LIMITES)) {
    if (antes.umbrales[k] === despues.umbrales[k]) continue;
    (a.umbrales ??= {})[k] = antes.umbrales[k];
    (d.umbrales ??= {})[k] = despues.umbrales[k];
  }
  if (!igual(aLista(antes.porModelo), aLista(despues.porModelo))) { a.porModelo = aLista(antes.porModelo); d.porModelo = aLista(despues.porModelo); }
  if (!igual(antes.excluidos, despues.excluidos)) { a.excluidos = antes.excluidos; d.excluidos = despues.excluidos; }
  return { antes: a, despues: d, hay: Object.keys(d).length > 0 };
}

export function crearRutaConfig({ repos, servicio, alCambiar = () => {}, ahora = () => Date.now(), logger = loggerPorDefecto }) {
  const router = Router();
  const manejar = crearManejar(logger);
  let cola = Promise.resolve(); // un PUT a la vez: leer, fusionar y escribir sin pisarse

  // Los nombres son para mostrar la lista: si no se pueden leer, la lista sale igual, con las MAC.
  async function nombres(macs) {
    try {
      return repos.leerNombresAps ? await repos.leerNombresAps(macs) : {};
    } catch (err) {
      logger.warn({ err }, "Config: no se pudo leer el nombre de los AP en lista negra");
      return {};
    }
  }
  const cuerpo = async (cfg, historial) => ({
    umbrales: claves(cfg.umbrales), porModelo: cfg.porModelo, excluidos: cfg.excluidos, nombresExcluidos: await nombres(cfg.excluidos), historial,
  });

  router.get("/config", manejar(async (_req, res) => {
    const cfg = await servicio.refrescar();
    res.json(await cuerpo(cfg, await repos.listarHistorial()));
  }));

  async function guardar(req, res) {
    const actual = await servicio.refrescar();
    const base = { umbrales: claves(actual.umbrales), porModelo: actual.porModelo, excluidos: actual.excluidos };
    const r = validarConfig(req.body, base);
    if (!r.ok) return res.status(400).json({ error: "config_invalida", errores: r.errores });
    const dif = diferencias(base, r.valor);
    if (!dif.hay) return res.json(await cuerpo(actual, await repos.listarHistorial()));
    const ts = ahora();
    const usuario = req.usuario.usuario;
    const doc = { umbrales: r.valor.umbrales, porModelo: aLista(r.valor.porModelo), excluidos: r.valor.excluidos, ts, usuario };
    const idHistorial = await repos.agregarHistorial({ ts, usuario, antes: dif.antes, despues: dif.despues, fecha: new Date(ts) });
    try {
      await repos.guardarDocConfig(doc);
    } catch (err) {
      await repos.borrarHistorial(idHistorial).catch(() => {});
      throw err; // 500 genérico; la configuración anterior sigue vigente
    }
    const vigente = await servicio.refrescar();
    alCambiar();
    return res.json(await cuerpo(vigente, await repos.listarHistorial()));
  }

  router.put("/config", exigirAdmin, express.json({ limit: "100kb" }), manejar(async (req, res) => {
    const turno = cola.then(() => guardar(req, res));
    cola = turno.catch(() => {});
    await turno;
  }));

  router.use(erroresCuerpo); // errores de lectura del cuerpo
  return router;
}
