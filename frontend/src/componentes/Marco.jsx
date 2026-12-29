import { useEffect } from "react";
import { Outlet, useLocation } from "react-router-dom";
import { Minimize2, VolumeX } from "lucide-react";
import { useTiempoReal } from "../hooks/useTiempoReal.js";
import { useAvisoContacto, useAvisos } from "../hooks/useAvisos.js";
import { useMinuto } from "../hooks/useMinuto.js";
import { useEfectosMonitor, useMonitor } from "../hooks/useMonitor.js";
import { fijarPantalla } from "../hooks/useTitulo.js";
import { horaCorta } from "../utils/ahora.js";
import { nombreRuta } from "../utils/rutas.js";
import { useSesion } from "../hooks/useSesion.js";
import AvisoCopias from "./AvisoCopias.jsx";
import BarraFrescura from "./BarraFrescura.jsx";
import MenuLateral from "./MenuLateral.jsx";

function ControlesMonitor({ alSalir }) {
  const ahora = useMinuto();
  return (
    <span className="ml-auto flex items-center gap-4">
      <time className="numero text-xl font-semibold">{horaCorta(ahora)}</time>
      <button type="button" onClick={alSalir} className="boton"><Minimize2 aria-hidden="true" size={16} />Salir del monitor</button>
    </span>
  );
}

// Estructura común: menú lateral, barra de frescura y la pantalla. El estado en vivo se comparte con las pantallas
// por el contexto de Outlet (useOutletContext): { conectado, ronda, alarmas, alarmasActivas, alarmasActivasError, error, recargar, destacadas }.
// En modo monitor (solo Ahora) no hay menú y todo entra en el alto de la pantalla.
// Solo se monta con sesión (RutaProtegida): el socket exige la cookie.
export default function Marco() {
  const tiempoReal = useTiempoReal();
  // ronda != null: ya llegó la primera foto. Con la lectura de activas fallida no se avisa ni se toca el título.
  const sinContacto = useAvisoContacto(tiempoReal.ronda?.ultimaTs ?? null, tiempoReal.ronda != null);
  const { avisoSonido, destacadas } = useAvisos(tiempoReal.alarmasActivas, tiempoReal.ronda != null, { error: tiempoReal.alarmasActivasError, sinContacto });
  const { rol } = useSesion();
  const { pathname } = useLocation();
  const { activo: monitor, salir } = useMonitor();
  useEfectosMonitor(monitor, salir);
  useEffect(() => fijarPantalla(nombreRuta(pathname)), [pathname]);
  // Sin la primera foto, o si el servidor no pudo leerlas, no se sabe cuántas hay: el menú no muestra número.
  const activas = tiempoReal.ronda && !tiempoReal.alarmasActivasError ? tiempoReal.alarmasActivas.length : null;
  return (
    <div className={`flex min-h-screen flex-col bg-fondo text-texto md:flex-row ${monitor ? "lg:h-screen lg:overflow-hidden" : ""}`}>
      <a href="#contenido" className="solo-lector focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-30 focus:bg-tarjeta focus:px-3 focus:py-2">
        Saltar al contenido
      </a>
      {!monitor && <MenuLateral activas={activas} />}
      <div className="flex min-w-0 flex-1 flex-col">
        <BarraFrescura ultimaTs={tiempoReal.ronda?.ultimaTs ?? null} conectado={tiempoReal.conectado}>
          {monitor && <ControlesMonitor alSalir={salir} />}
        </BarraFrescura>
        {avisoSonido && (
          <p role="status" className="flex items-center gap-2 border-b border-atencion bg-atencion-fondo px-4 py-1.5 text-sm font-medium text-atencion-texto">
            <VolumeX aria-hidden="true" size={16} className="shrink-0" />{avisoSonido}
          </p>
        )}
        {rol === "admin" && !monitor && <AvisoCopias />}
        <main id="contenido" className={monitor ? "flex min-h-0 flex-1 flex-col p-4" : "flex-1 p-4 lg:p-6"}>
          <Outlet context={{ ...tiempoReal, destacadas }} />
        </main>
      </div>
    </div>
  );
}
