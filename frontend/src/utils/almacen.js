// localStorage del navegador, o null si no se puede tocar: con los datos del sitio bloqueados, solo acceder a la
// propiedad lanza una excepción (SecurityError). Las funciones que lo reciben ya toleran un almacén null.
export function almacenLocal() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}
