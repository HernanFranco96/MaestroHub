// Sesiones con cookie: token aleatorio de 32 bytes (base64url) que solo conoce el navegador; en la base va su sha256.
// Vencimiento fijo a las 12 h de entrar, sin renovarse con el uso. En cada pedido se vuelve a leer el usuario:
// desactivarlo o cambiarle el rol hace efecto en el pedido siguiente.
import { randomBytes, createHash } from "node:crypto";
import * as reposSesiones from "../repos/sesiones.js";
import * as reposUsuarios from "../repos/usuarios.js";
import loggerPorDefecto from "../config/logger.js";

export const COOKIE = "vigia_sesion";
export const HORAS_SESION = 12;
const DURACION_MS = HORAS_SESION * 3600000;
const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;
const ATRIBUTOS = "HttpOnly; SameSite=Strict; Path=/";

const hashToken = (token) => createHash("sha256").update(token).digest("hex");

// Valor de una cookie en el encabezado Cookie, o null. Sin dependencias: "a=1; b=2".
// Si la cookie aparece más de una vez, null: otro sitio del mismo host (otro puerto) pudo plantar una propia
// con otro Path para que se tome la suya en lugar de la sesión del usuario.
export function leerCookie(encabezado, nombre) {
  if (typeof encabezado !== "string" || encabezado.length > 8192) return null;
  let valor = null;
  for (const parte of encabezado.split(";")) {
    const i = parte.indexOf("=");
    if (i < 0 || parte.slice(0, i).trim() !== nombre) continue;
    if (valor !== null) return null;
    valor = parte.slice(i + 1).trim();
  }
  return valor;
}

// ¿El pedido viene de una página de este mismo origen? SameSite no alcanza: otros servicios del mismo host en
// otro puerto son "el mismo sitio". Vale el Origin cuyo host:puerto coincide con Host; sin Origin, solo
// Sec-Fetch-Site: same-origin. Detrás de un proxy, este tiene que pasar el Host original con el puerto.
export function mismoOrigen(headers = {}) {
  const host = headers.host;
  const origen = headers.origin;
  if (typeof origen === "string" && origen !== "null") {
    if (typeof host !== "string" || !host) return false;
    try {
      const url = new URL(origen);
      return (url.protocol === "http:" || url.protocol === "https:") && url.host.toLowerCase() === host.toLowerCase();
    } catch {
      return false;
    }
  }
  if (origen === undefined) return headers["sec-fetch-site"] === "same-origin";
  return false;
}

const METODOS_LECTURA = new Set(["GET", "HEAD"]);
// Todo lo que no es GET o HEAD (incluido entrar) tiene que venir de este origen; si no, 403 origen.
export function exigirMismoOrigen(req, res, next) {
  if (METODOS_LECTURA.has(req.method) || mismoOrigen(req.headers)) return next();
  return res.status(403).json({ error: "origen" });
}

export const cookieSesion = (token) => `${COOKIE}=${token}; ${ATRIBUTOS}; Max-Age=${DURACION_MS / 1000}`;
export const cookieBorrada = () => `${COOKIE}=; ${ATRIBUTOS}; Max-Age=0`;
export const tokenDe = (req) => leerCookie(req.headers?.cookie, COOKIE);

// Después de exigirSesion: solo pasa el administrador.
export function exigirAdmin(req, res, next) {
  if (req.usuario?.rol !== "admin") return res.status(403).json({ error: "solo_admin" });
  return next();
}

export function crearSesiones({
  repos = { ...reposSesiones, ...reposUsuarios }, ahora = () => Date.now(), logger = loggerPorDefecto,
} = {}) {
  async function crearSesion(usuario) {
    const token = randomBytes(32).toString("base64url");
    const creada = ahora();
    const vence = creada + DURACION_MS;
    await repos.insertarSesion({ id: hashToken(token), usuario, vence: new Date(vence), creada: new Date(creada) });
    return { token, vence };
  }

  // null si el token no tiene la forma esperada, no existe, venció o su usuario no existe o está desactivado.
  async function leerSesion(token) {
    if (typeof token !== "string" || !TOKEN_RE.test(token)) return null;
    const sesion = await repos.leerSesionPorId(hashToken(token));
    if (!sesion || !(sesion.vence instanceof Date) || sesion.vence.getTime() <= ahora()) return null;
    const u = await repos.leerUsuario(sesion.usuario);
    if (!u || u.activo !== true) return null;
    return { usuario: u._id, rol: u.rol, nombre: u.nombre };
  }

  async function borrarSesion(token) {
    if (typeof token !== "string" || !TOKEN_RE.test(token)) return;
    await repos.borrarSesionPorId(hashToken(token));
  }

  const borrarSesionesDe = (usuario) => repos.borrarSesionesDeUsuario(usuario);

  // Fija req.usuario = { usuario, rol, nombre } o responde 401 sin_sesion.
  async function exigirSesion(req, res, next) {
    let sesion;
    try {
      sesion = await leerSesion(tokenDe(req));
    } catch (err) {
      logger.error({ err, ruta: req.path }, "Sesión: no se pudo leer");
      return res.status(500).json({ error: "error_interno" });
    }
    if (!sesion) return res.status(401).json({ error: "sin_sesion" });
    req.usuario = sesion;
    return next();
  }

  return { crearSesion, leerSesion, borrarSesion, borrarSesionesDe, exigirSesion };
}
