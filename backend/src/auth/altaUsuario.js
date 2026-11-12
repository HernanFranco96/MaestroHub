// Alta de usuario para scripts/crear-usuario.js: crea el usuario, o si ya existe le resetea clave, nombre y rol y
// cierra todas sus sesiones (una clave reseteada no puede dejar abiertas las sesiones anteriores).
import { crearUsuario, actualizarUsuario } from "../repos/usuarios.js";
import { borrarSesionesDeUsuario } from "../repos/sesiones.js";

// Devuelve "creado" o "actualizado".
export async function crearOResetearUsuario({ usuario, nombre, rol, hash }) {
  if (await crearUsuario({ usuario, nombre, rol, hash })) return "creado";
  await actualizarUsuario(usuario, { nombre, rol, hash });
  await borrarSesionesDeUsuario(usuario);
  return "actualizado";
}
