// GET/PUT /api/config: umbrales, modelos con umbrales propios y equipos excluidos, con historial de cambios.
// El usuario lo pone Nginx en X-Remote-User (el backend solo escucha en 127.0.0.1). Sin usuario válido, 401.
import express, { Router } from "express";
import { crearManejar, ErrorHttp } from "./comun.js";
import { validarConfig, LIMITES } from "../config/ajustes.js";
import loggerPorDefecto from "../config/logger.js";

const USUARIO_RE = /^[\p{L}\p{N}._@ -]{1,99}$/u;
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

  const cuerpo = (cfg, historial) => ({ umbrales: claves(cfg.umbrales), porModelo: cfg.porModelo, excluidos: cfg.excluidos, historial });

  function exigirUsuario(req, _res, next) {
    const u = req.get("x-remote-user")?.trim();
    if (!u || !USUARIO_RE.test(u)) return next(new ErrorHttp(401, "no_autorizado"));
    req.usuario = u;
    return next();
  }

  router.get("/config", manejar(async (_req, res) => {
    const cfg = await servicio.refrescar();
    res.json(cuerpo(cfg, await repos.listarHistorial()));
  }));

  async function guardar(req, res) {
    const actual = await servicio.refrescar();
    const base = { umbrales: claves(actual.umbrales), porModelo: actual.porModelo, excluidos: actual.excluidos };
    const r = validarConfig(req.body, base);
    if (!r.ok) return res.status(400).json({ error: "config_invalida", errores: r.errores });
    const dif = diferencias(base, r.valor);
    if (!dif.hay) return res.json(cuerpo(actual, await repos.listarHistorial()));
    const ts = ahora();
    const doc = { umbrales: r.valor.umbrales, porModelo: aLista(r.valor.porModelo), excluidos: r.valor.excluidos, ts, usuario: req.usuario };
    const idHistorial = await repos.agregarHistorial({ ts, usuario: req.usuario, antes: dif.antes, despues: dif.despues, fecha: new Date(ts) });
    try {
      await repos.guardarDocConfig(doc);
    } catch (err) {
      await repos.borrarHistorial(idHistorial).catch(() => {});
      throw err; // 500 genérico; la configuración anterior sigue vigente
    }
    const vigente = await servicio.refrescar();
    alCambiar();
    return res.json(cuerpo(vigente, await repos.listarHistorial()));
  }

  router.put("/config", exigirUsuario, express.json({ limit: "100kb" }), manejar(async (req, res) => {
    const turno = cola.then(() => guardar(req, res));
    cola = turno.catch(() => {});
    await turno;
  }));

  // Errores de lectura del cuerpo y del control de usuario de esta ruta.
  router.use((err, _req, res, next) => {
    if (err instanceof ErrorHttp) return res.status(err.status).json({ error: err.codigo });
    if (err?.type === "entity.too.large") return res.status(413).json({ error: "cuerpo_demasiado_grande" });
    if (typeof err?.type === "string" && /^(entity|charset|encoding)\./.test(err.type)) return res.status(400).json({ error: "cuerpo_invalido" });
    return next(err);
  });
  return router;
}
