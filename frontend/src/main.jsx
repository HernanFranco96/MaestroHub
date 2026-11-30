import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import App from "./App.jsx";
import { aplicarTema, leerEleccion, leerTema } from "./utils/tema.js";

// El tema se marca antes de montar para que no haya parpadeo; sin matchMedia (entornos viejos) se parte de claro.
const prefiereOscuro = typeof matchMedia === "function" && matchMedia("(prefers-color-scheme: dark)").matches;
aplicarTema(leerTema(globalThis.localStorage, prefiereOscuro));
// Con la elección «del sistema» (nada guardado) el tema acompaña los cambios de prefers-color-scheme.
if (typeof matchMedia === "function") {
  matchMedia("(prefers-color-scheme: dark)").addEventListener?.("change", (e) => {
    if (leerEleccion() === "sistema") aplicarTema(e.matches ? "oscuro" : "claro");
  });
}

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
