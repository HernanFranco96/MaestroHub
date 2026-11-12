// Administración de usuarios, solo para el rol admin. Va detrás de exigirSesion.
// Desactivar a alguien o cambiarle la clave cierra sus sesiones. Nunca quedan 0 administradores activos.
import express, { Router } from "express";
import { crearManejar, ErrorHttp, erroresCuerpo, leerCuerpo } from "./comun.js";
import { hashClave } from "../auth/claves.js";
import { exigirAdmin } from "../auth/sesiones.js";
import { MIN_CLAVE } from "./sesion.js";
import * as reposUsuarios from "../repos/usuarios.js";
import loggerPorDefecto from "../config/logger.js";

const USUARIO_RE = /^[a-z0-9._-]{3,32}$/;
const ROLES = ["admin", "operador"];
const MAX_CLAVE = 1024;

const invalido = (campo) => new ErrorHttp(400, `${campo}_invalido`);
function validarNombre(v) {
  // eslint-disable-next-line no-control-regex
  if (typeof v !== "string" || !v.trim() || v.length > 100 || /[\u0000-\u001f\u007f]/.test(v)) throw invalido("nombre");
  return v.trim();
}
function validarRol(v) {
  if (!ROLES.includes(v)) throw invalido("rol");
  return v;
}
function validarClave(v) {
  if (typeof v !== "string" || v.length < MIN_CLAVE || v.length > MAX_CLAVE) throw new ErrorHttp(400, "clave_corta");
  return v;
}

const publico = (u) => ({
  usuario: u._id, nombre: u.nombre, rol: u.rol, activo: u.activo,
  creadoTs: u.creado?.getTime?.() ?? null, actualizadoTs: u.actualizado?.getTime?.() ?? null,
});
const resumen = (u) => ({ usuario: u._id, nombre: u.nombre, rol: u.rol, activo: u.activo });

export function crearRutaUsuarios({ sesiones, repos = reposUsuarios, logger = loggerPorDefecto }) {
  const router = Router();
  const manejar = crearManejar(logger);
  const json = express.json({ limit: "10kb" });
  let cola = Promise.resolve(); // una edición a la vez: contar admins y escribir sin que otra se cuele en el medio

  router.get("/usuarios", exigirAdmin, manejar(async (_req, res) => {
    res.json({ usuarios: (await repos.listarUsuarios()).map(publico) });
  }));

  router.post("/usuarios", exigirAdmin, json, manejar(async (req, res) => {
    const b = leerCuerpo(req.body, { obligatorias: ["usuario", "nombre", "rol", "clave"] });
    const usuario = typeof b.usuario === "string" ? b.usuario.trim().toLowerCase() : "";
    if (!USUARIO_RE.test(usuario)) throw invalido("usuario");
    const nombre = validarNombre(b.nombre);
    const rol = validarRol(b.rol);
    const hash = await hashClave(validarClave(b.clave));
    if (!(await repos.crearUsuario({ usuario, nombre, rol, hash }))) throw new ErrorHttp(409, "usuario_existe");
    logger.info({ usuario, rol, por: req.usuario.usuario }, "Usuarios: alta");
    res.status(201).json({ usuario, nombre, rol, activo: true });
  }));

  async function editar(req, res) {
    const usuario = req.params.usuario;
    if (typeof usuario !== "string" || !USUARIO_RE.test(usuario)) throw new ErrorHttp(404, "usuario_no_encontrado");
    const b = leerCuerpo(req.body, { opcionales: ["nombre", "rol", "activo", "clave"] });
    const cambios = {};
    if (b.nombre !== undefined) cambios.nombre = validarNombre(b.nombre);
    if (b.rol !== undefined) cambios.rol = validarRol(b.rol);
    if (b.activo !== undefined) {
      if (typeof b.activo !== "boolean") throw invalido("activo");
      cambios.activo = b.activo;
    }
    const clave = b.clave === undefined ? undefined : validarClave(b.clave);
    const actual = await repos.leerUsuario(usuario);
    if (!actual) throw new ErrorHttp(404, "usuario_no_encontrado");
    const dejaDeSerAdmin = actual.rol === "admin" && actual.activo === true
      && ((cambios.rol !== undefined && cambios.rol !== "admin") || cambios.activo === false);
    if (dejaDeSerAdmin && (await repos.contarAdminsActivos()) <= 1) throw new ErrorHttp(409, "ultimo_admin");
    if (clave !== undefined) cambios.hash = await hashClave(clave);
    if (!(await repos.actualizarUsuario(usuario, cambios))) throw new ErrorHttp(404, "usuario_no_encontrado");
    if (cambios.activo === false || clave !== undefined) await sesiones.borrarSesionesDe(usuario);
    logger.info({ usuario, campos: Object.keys(b), por: req.usuario.usuario }, "Usuarios: cambio");
    res.json(resumen(await repos.leerUsuario(usuario)));
  }

  router.put("/usuarios/:usuario", exigirAdmin, json, manejar(async (req, res) => {
    const turno = cola.then(() => editar(req, res));
    cola = turno.catch(() => {});
    await turno;
  }));

  router.use(erroresCuerpo);
  return router;
}
