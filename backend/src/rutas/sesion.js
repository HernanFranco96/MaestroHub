// Entrar, ver quién soy, salir y cambiar la propia clave. Se monta antes de exigirSesion: POST /sesion es lo único
// de la API (además de /api y /api/salud) que se pide sin sesión.
import express, { Router } from "express";
import { randomBytes } from "node:crypto";
import { crearManejar, ErrorHttp, erroresCuerpo, leerCuerpo } from "./comun.js";
import { hashClave, verificarClave } from "../auth/claves.js";
import { cookieSesion, cookieBorrada, tokenDe } from "../auth/sesiones.js";
import * as reposUsuarios from "../repos/usuarios.js";
import loggerPorDefecto from "../config/logger.js";

const FALLOS_PARA_ESPERAR = 5;
const PRIMERA_ESPERA_MS = 30000;
const ESPERA_MAXIMA_MS = 15 * 60000;
const OLVIDO_MS = 24 * 3600000; // un día sin fallos borra la racha
const MAX_USUARIO = 64;
const MAX_CLAVE = 1024;
export const MIN_CLAVE = 10;
export const USUARIO_RE = /^[a-z0-9._-]{3,32}$/;

// Espera creciente tras fallos seguidos, por usuario y por IP, en memoria. Al 5.º fallo seguido espera 30 s; cada
// fallo después de una espera la vuelve a imponer, el doble, hasta 15 min. Un día sin fallos borra la racha.
// Un ingreso correcto corta la racha del usuario, no la de la IP (desde una IP no se limpia probando con una cuenta propia).
// Los intentos en curso (esperando el scrypt) cuentan como fallos posibles: pedidos en paralelo no superan el cupo.
// Las entradas menos usadas se descartan pasado `maxEntradas`, para que no crezca sin límite.
export function crearLimitador({ ahora = () => Date.now(), maxEntradas = 10000 } = {}) {
  const entradas = new Map();
  const claves = (usuario, ip) => [`u:${usuario}`, `i:${ip}`];
  const nueva = (t) => ({ fallos: 0, esperaMs: 0, hasta: 0, enCurso: 0, ultimo: t });

  function entrada(k, t) {
    let e = entradas.get(k);
    if (!e) e = nueva(t);
    else if (t - e.ultimo > OLVIDO_MS) e = { ...nueva(t), enCurso: e.enCurso };
    entradas.delete(k); // reinsertar: el orden del Map queda de menos a más usado
    entradas.set(k, e);
    while (entradas.size > maxEntradas) entradas.delete(entradas.keys().next().value);
    return e;
  }

  // Segundos que faltan para poder intentar de nuevo (0 si puede ya). Antes de la primera espera el cupo es de 5
  // intentos; después de una espera, de 1.
  function espera(usuario, ip) {
    const t = ahora();
    let segundos = 0;
    for (const k of claves(usuario, ip)) {
      const e = entradas.get(k);
      if (!e) continue;
      if (e.hasta > t) segundos = Math.max(segundos, Math.ceil((e.hasta - t) / 1000));
      else if (t - e.ultimo <= OLVIDO_MS && e.fallos + e.enCurso >= (e.esperaMs ? 1 : FALLOS_PARA_ESPERAR)) segundos = Math.max(segundos, 1);
    }
    return segundos;
  }

  // Si puede intentar, aparta el intento (devuelve 0); si no, los segundos de espera. Siempre seguido de liberar().
  function reservar(usuario, ip) {
    const segundos = espera(usuario, ip);
    if (segundos) return segundos;
    const t = ahora();
    for (const k of claves(usuario, ip)) entrada(k, t).enCurso++;
    return 0;
  }

  function liberar(usuario, ip) {
    for (const k of claves(usuario, ip)) {
      const e = entradas.get(k);
      if (e && e.enCurso > 0) e.enCurso--;
    }
  }

  function fallo(usuario, ip) {
    const t = ahora();
    for (const k of claves(usuario, ip)) {
      const e = entrada(k, t);
      e.fallos++;
      e.ultimo = t;
      if (e.fallos >= (e.esperaMs ? 1 : FALLOS_PARA_ESPERAR)) {
        e.esperaMs = e.esperaMs ? Math.min(e.esperaMs * 2, ESPERA_MAXIMA_MS) : PRIMERA_ESPERA_MS;
        e.hasta = t + e.esperaMs;
        e.fallos = 0;
      }
    }
  }

  function exito(usuario) {
    const e = entradas.get(`u:${usuario}`);
    if (!e) return;
    if (e.enCurso) Object.assign(e, { fallos: 0, esperaMs: 0, hasta: 0 });
    else entradas.delete(`u:${usuario}`);
  }

  return { espera, reservar, liberar, fallo, exito, tamano: () => entradas.size };
}

const datosPublicos = (s) => ({ usuario: s.usuario, nombre: s.nombre, rol: s.rol });

export function crearRutaSesion({
  sesiones, repos = reposUsuarios, ahora = () => Date.now(), limitador = crearLimitador({ ahora }), logger = loggerPorDefecto,
}) {
  const router = Router();
  const manejar = crearManejar(logger);
  const json = express.json({ limit: "10kb" });
  // Con usuario inexistente igual se calcula un scrypt, para no revelar por el tiempo qué usuarios existen.
  let hashFicticio = null;
  const ficticio = async () => (hashFicticio ??= await hashClave(randomBytes(16).toString("hex")));

  // Corre `intento` solo si el limitador da lugar; el lugar se devuelve siempre al terminar, falle o no.
  async function conCupo(res, usuario, ip, intento) {
    const segundos = limitador.reservar(usuario, ip);
    if (segundos > 0) return res.status(429).set("Retry-After", String(segundos)).json({ error: "espera", segundos });
    try {
      return await intento();
    } finally {
      limitador.liberar(usuario, ip);
    }
  }

  router.post("/sesion", json, manejar(async (req, res) => {
    const { usuario: u, clave } = leerCuerpo(req.body, { obligatorias: ["usuario", "clave"] });
    if (typeof u !== "string" || typeof clave !== "string" || u.length > MAX_USUARIO || clave.length > MAX_CLAVE) {
      throw new ErrorHttp(400, "cuerpo_invalido");
    }
    const usuario = u.trim().toLowerCase();
    const ip = req.ip ?? "";
    return conCupo(res, usuario, ip, async () => {
      const doc = USUARIO_RE.test(usuario) ? await repos.leerUsuario(usuario) : null;
      const claveOk = await verificarClave(clave, doc?.hash ?? (await ficticio()));
      if (!doc || doc.activo !== true || !claveOk) {
        limitador.fallo(usuario, ip);
        // Lo tipeado como usuario puede ser una clave puesta en el campo equivocado: solo se registra si tiene forma de usuario.
        logger.warn({ usuario: USUARIO_RE.test(usuario) ? usuario : "(no_valido)", ip }, "Sesión: ingreso rechazado");
        return res.status(401).json({ error: "credenciales" });
      }
      limitador.exito(usuario);
      const { token } = await sesiones.crearSesion(doc._id);
      logger.info({ usuario: doc._id, ip }, "Sesión: ingreso");
      res.set("Set-Cookie", cookieSesion(token));
      return res.json(datosPublicos({ usuario: doc._id, nombre: doc.nombre, rol: doc.rol }));
    });
  }));

  router.get("/sesion", sesiones.exigirSesion, (req, res) => res.json(datosPublicos(req.usuario)));

  router.delete("/sesion", manejar(async (req, res) => {
    try {
      await sesiones.borrarSesion(tokenDe(req));
    } catch (err) {
      logger.warn({ err }, "Sesión: no se pudo borrar al salir; vence sola");
    }
    res.set("Set-Cookie", cookieBorrada());
    res.status(204).end();
  }));

  router.put("/sesion/clave", sesiones.exigirSesion, json, manejar(async (req, res) => {
    const { actual, nueva } = leerCuerpo(req.body, { obligatorias: ["actual", "nueva"] });
    if (typeof actual !== "string" || actual.length > MAX_CLAVE) throw new ErrorHttp(400, "cuerpo_invalido");
    if (typeof nueva !== "string" || nueva.length < MIN_CLAVE || nueva.length > MAX_CLAVE) throw new ErrorHttp(400, "clave_corta");
    const { usuario } = req.usuario;
    const ip = req.ip ?? "";
    return conCupo(res, usuario, ip, async () => {
      const doc = await repos.leerUsuario(usuario);
      if (!doc || !(await verificarClave(actual, doc.hash))) {
        limitador.fallo(usuario, ip);
        return res.status(400).json({ error: "clave_actual" });
      }
      limitador.exito(usuario);
      await repos.actualizarUsuario(usuario, { hash: await hashClave(nueva) });
      // Cierra todas sus sesiones (por si otra la abrió quien conocía la clave vieja) y abre una nueva para esta.
      await sesiones.borrarSesionesDe(usuario);
      const { token } = await sesiones.crearSesion(usuario);
      logger.info({ usuario }, "Sesión: cambio de clave propia");
      res.set("Set-Cookie", cookieSesion(token));
      return res.status(204).end();
    });
  }));

  router.use(erroresCuerpo);
  return router;
}
