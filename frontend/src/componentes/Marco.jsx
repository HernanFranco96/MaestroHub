import { Outlet } from "react-router-dom";
import { useTiempoReal } from "../hooks/useTiempoReal.js";
import { useAvisos } from "../hooks/useAvisos.js";
import BarraFrescura from "./BarraFrescura.jsx";
import MenuLateral from "./MenuLateral.jsx";

// Estructura común: menú lateral, barra de frescura y la pantalla. El estado en vivo se comparte con las pantallas
// por el contexto de Outlet (useOutletContext): { conectado, ronda, alarmas, alarmasActivas, error, recargar }.
// Solo se monta con sesión (RutaProtegida): el socket exige la cookie.
export default function Marco() {
  const tiempoReal = useTiempoReal();
  useAvisos(tiempoReal.alarmasActivas, tiempoReal.ronda != null); // ronda != null: ya llegó la primera foto
  return (
    <div className="flex min-h-screen flex-col bg-fondo text-texto md:flex-row">
      <a href="#contenido" className="solo-lector focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-30 focus:bg-tarjeta focus:px-3 focus:py-2">
        Saltar al contenido
      </a>
      <MenuLateral />
      <div className="flex min-w-0 flex-1 flex-col">
        <BarraFrescura ultimaTs={tiempoReal.ronda?.ultimaTs ?? null} conectado={tiempoReal.conectado} />
        <main id="contenido" className="flex-1 p-4">
          <Outlet context={tiempoReal} />
        </main>
      </div>
    </div>
  );
}
