import { useEffect } from "react";
import { Outlet, useLocation } from "react-router-dom";
import { VolumeX } from "lucide-react";
import { useTiempoReal } from "../hooks/useTiempoReal.js";
import { useAvisos } from "../hooks/useAvisos.js";
import { fijarPantalla } from "../hooks/useTitulo.js";
import { nombreRuta } from "../utils/rutas.js";
import BarraFrescura from "./BarraFrescura.jsx";
import MenuLateral from "./MenuLateral.jsx";

// Estructura común: menú lateral, barra de frescura y la pantalla. El estado en vivo se comparte con las pantallas
// por el contexto de Outlet (useOutletContext): { conectado, ronda, alarmas, alarmasActivas, alarmasActivasError, error, recargar }.
// Solo se monta con sesión (RutaProtegida): el socket exige la cookie.
export default function Marco() {
  const tiempoReal = useTiempoReal();
  // ronda != null: ya llegó la primera foto. Con la lectura de activas fallida no se avisa ni se toca el título.
  const { avisoSonido } = useAvisos(tiempoReal.alarmasActivas, tiempoReal.ronda != null, { error: tiempoReal.alarmasActivasError });
  const { pathname } = useLocation();
  useEffect(() => fijarPantalla(nombreRuta(pathname)), [pathname]);
  // Sin la primera foto, o si el servidor no pudo leerlas, no se sabe cuántas hay: el menú no muestra número.
  const activas = tiempoReal.ronda && !tiempoReal.alarmasActivasError ? tiempoReal.alarmasActivas.length : null;
  return (
    <div className="flex min-h-screen flex-col bg-fondo text-texto md:flex-row">
      <a href="#contenido" className="solo-lector focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-30 focus:bg-tarjeta focus:px-3 focus:py-2">
        Saltar al contenido
      </a>
      <MenuLateral activas={activas} />
      <div className="flex min-w-0 flex-1 flex-col">
        <BarraFrescura ultimaTs={tiempoReal.ronda?.ultimaTs ?? null} conectado={tiempoReal.conectado} />
        {avisoSonido && (
          <p role="status" className="flex items-center gap-2 border-b border-atencion bg-atencion-fondo px-4 py-1.5 text-sm font-medium text-atencion-texto">
            <VolumeX aria-hidden="true" size={16} className="shrink-0" />{avisoSonido}
          </p>
        )}
        <main id="contenido" className="flex-1 p-4 lg:p-6">
          <Outlet context={tiempoReal} />
        </main>
      </div>
    </div>
  );
}
