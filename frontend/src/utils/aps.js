// Lista de AP: búsqueda por texto. Sin reloj, base ni red.
export const MAX_FILAS_APS = 200;

const norm = (v) => (typeof v === "string" ? v.toLowerCase() : "");

// Cada palabra del texto tiene que aparecer en el nombre, la MAC, la IP, la torre, la red o el modelo.
export function filtrarAps(lista, texto) {
  const palabras = norm(texto).split(/\s+/).filter(Boolean);
  if (!Array.isArray(lista)) return [];
  if (!palabras.length) return lista;
  return lista.filter((a) => {
    const pajar = [a.nombre, a.mac, a.ip, a.torre, a.red, a.modelo].map(norm).join("\n");
    return palabras.every((p) => pajar.includes(p));
  });
}
