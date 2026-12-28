// Pantallas del menú y nombre de cada ruta para la pestaña del navegador.
export const PAGINAS = [
  { a: "/", texto: "Ahora", fin: true },
  { a: "/aps", texto: "APs" },
  { a: "/alarmas", texto: "Alarmas" },
  { a: "/comparar", texto: "Comparar" },
  { a: "/reportes", texto: "Reportes" },
  { a: "/ajustes", texto: "Ajustes", soloAdmin: true, fin: true },
  { a: "/ajustes/usuarios", texto: "Usuarios", soloAdmin: true, sub: true },
];
export const paginasDe = (rol) => PAGINAS.filter((p) => !p.soloAdmin || rol === "admin");

// Los detalles no cuelgan de la ruta de su pantalla: a qué opción del menú pertenecen.
const SECCION = [[/^\/incidentes\/./, "/alarmas"], [/^\/ap\/./, "/aps"]];
export const seccionDe = (pathname) => SECCION.find(([re]) => re.test(pathname))?.[1] ?? null;

const DETALLES = [[/^\/alarmas\/./, "Alarma"], [/^\/incidentes\/./, "Incidente"], [/^\/ap\/./, "AP"], [/^\/cuenta\/?$/, "Mi cuenta"]];
export function nombreRuta(pathname) {
  const ruta = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  return PAGINAS.find((p) => p.a === ruta)?.texto ?? DETALLES.find(([re]) => re.test(pathname))?.[1] ?? null;
}
