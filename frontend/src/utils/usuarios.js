// Funciones de la administración de usuarios. Reglas iguales a las del backend (rutas/sesion.js y rutas/usuarios.js).
// Sin reloj ni base; la escritura recibe `pedir` (por defecto pedirEscritura: un 401 lleva a /entrar).
import { pedirEscritura } from "../hooks/useApi.js";

export const MIN_CLAVE = 10;
export const MAX_CLAVE = 1024;
export const USUARIO_RE = /^[a-z0-9._-]{3,32}$/;
export const ROLES = [
  { clave: "operador", etiqueta: "Operador" },
  { clave: "admin", etiqueta: "Administrador" },
];
export const etiquetaRol = (rol) => ROLES.find((r) => r.clave === rol)?.etiqueta ?? "sin dato";

// "Ana María Paz" → "AP"; "turno.noche" → "T"; sin nombre, "?".
export function iniciales(nombre) {
  const p = String(nombre ?? "").trim().split(/\s+/).filter(Boolean);
  if (!p.length) return "?";
  return [p[0], ...(p.length > 1 ? [p.at(-1)] : [])].map((x) => [...x][0].toLocaleUpperCase("es")).join("");
}

// eslint-disable-next-line no-control-regex
const CONTROL_RE = /[\u0000-\u001f\u007f]/;

export function validarNombre(nombre) {
  if (typeof nombre !== "string" || !nombre.trim()) return "Escribe el nombre.";
  if (nombre.length > 100 || CONTROL_RE.test(nombre)) return "El nombre es demasiado largo o tiene caracteres no válidos.";
  return null;
}

export function validarClave(clave) {
  if (typeof clave !== "string" || clave.length < MIN_CLAVE) return `La contraseña necesita al menos ${MIN_CLAVE} caracteres.`;
  if (clave.length > MAX_CLAVE) return "La contraseña es demasiado larga.";
  return null;
}

// Devuelve el mensaje del primer problema o null si se puede enviar.
export function validarUsuarioNuevo({ usuario, nombre, rol, clave }) {
  if (typeof usuario !== "string" || !USUARIO_RE.test(usuario)) {
    return "El usuario va en minúsculas, sin espacios: de 3 a 32 letras, números, punto, guion o guion bajo.";
  }
  const errorNombre = validarNombre(nombre);
  if (errorNombre) return errorNombre;
  if (!ROLES.some((r) => r.clave === rol)) return "Elige un rol.";
  return validarClave(clave);
}

// Cambio de la propia contraseña (o reseteo): mínimo y confirmación.
export function validarClaveNueva(nueva, confirmacion) {
  const error = validarClave(nueva);
  if (error) return error;
  return nueva === confirmacion ? null : "Las contraseñas no coinciden.";
}

const ERRORES = {
  usuario_existe: "Ya existe un usuario con ese nombre.",
  usuario_invalido: "El usuario no es válido.",
  nombre_invalido: "El nombre no es válido.",
  rol_invalido: "El rol no es válido.",
  clave_corta: `La contraseña necesita al menos ${MIN_CLAVE} caracteres.`,
  clave_actual: "La contraseña actual no es correcta.",
  ultimo_admin: "No se puede: tiene que quedar al menos un administrador activo.",
  usuario_no_encontrado: "El usuario ya no existe.",
  sin_sesion: "La sesión venció; vuelve a entrar.",
};

export const mensajeError = (codigo, status = null) => ERRORES[codigo] ?? `El servidor respondió con error ${status ?? "desconocido"}`;

// Escritura JSON a la API de usuarios o de sesión. Nunca lanza: { ok, datos, codigo, mensaje } (codigo: el error del servidor).
export async function enviarUsuarios(url, method, cuerpo, pedir = pedirEscritura) {
  let res;
  try {
    res = await pedir(url, { method, headers: { Accept: "application/json", "Content-Type": "application/json" }, body: JSON.stringify(cuerpo) });
  } catch {
    return { ok: false, datos: null, codigo: null, mensaje: "No se pudo conectar con el servidor" };
  }
  if (res.ok) return { ok: true, datos: await res.json().catch(() => null), codigo: null, mensaje: null };
  if (res.status === 401) return { ok: false, datos: null, codigo: "sin_sesion", mensaje: mensajeError("sin_sesion") };
  const codigo = (await res.json().catch(() => null))?.error ?? null;
  return { ok: false, datos: null, codigo, mensaje: mensajeError(codigo, res.status) };
}
