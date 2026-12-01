// Gestor del tema de la app (navegador): lo comparten main.jsx, el botón del menú y Mi cuenta.
import { crearGestorTema } from "./tema.js";

import { almacenLocal } from "./almacen.js";

// Una sola lectura de localStorage, tolerante al bloqueo de datos del sitio (acceder ya puede lanzar).
const almacen = almacenLocal();
const consulta = typeof matchMedia === "function" ? matchMedia("(prefers-color-scheme: dark)") : null;

export const gestorTema = crearGestorTema({
  almacen,
  raiz: document.documentElement,
  prefiereOscuro: () => Boolean(consulta?.matches),
});

// Cambios del sistema y de otras pestañas.
consulta?.addEventListener?.("change", () => gestorTema.alCambiarSistema());
window.addEventListener("storage", (e) => { if (e.storageArea === null || (almacen && e.storageArea === almacen)) gestorTema.alCambiarAlmacen(e.key); });
