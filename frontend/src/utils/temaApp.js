// Gestor del tema de la app (navegador): lo comparten main.jsx, el botón del menú y Mi cuenta.
import { crearGestorTema } from "./tema.js";

const consulta = typeof matchMedia === "function" ? matchMedia("(prefers-color-scheme: dark)") : null;

export const gestorTema = crearGestorTema({
  almacen: globalThis.localStorage,
  raiz: document.documentElement,
  prefiereOscuro: () => Boolean(consulta?.matches),
});

// Cambios del sistema y de otras pestañas.
consulta?.addEventListener?.("change", () => gestorTema.alCambiarSistema());
window.addEventListener("storage", (e) => { if (e.storageArea === null || e.storageArea === globalThis.localStorage) gestorTema.alCambiarAlmacen(e.key); });
