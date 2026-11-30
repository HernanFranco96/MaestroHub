import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import App from "./App.jsx";
import { aplicarTema, leerTema } from "./utils/tema.js";

// El tema se marca antes de montar para que no haya parpadeo; sin matchMedia (entornos viejos) se parte de claro.
const prefiereOscuro = typeof matchMedia === "function" && matchMedia("(prefers-color-scheme: dark)").matches;
aplicarTema(leerTema(globalThis.localStorage, prefiereOscuro));

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
