import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import App from "./App.jsx";
import { gestorTema } from "./utils/temaApp.js";

// El tema se marca antes de montar para que no haya parpadeo; sin matchMedia (entornos viejos) se parte de claro.
gestorTema.iniciar();

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
