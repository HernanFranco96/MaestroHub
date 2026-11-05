import { NavLink, Outlet } from "react-router-dom";
import { Activity, FileText, Settings } from "lucide-react";
import { useTiempoReal } from "../hooks/useTiempoReal.js";
import BarraFrescura from "./BarraFrescura.jsx";

const ENLACES = [
  { a: "/", texto: "Ahora", Icono: Activity, fin: true },
  { a: "/reportes", texto: "Reportes", Icono: FileText },
  { a: "/ajustes", texto: "Ajustes", Icono: Settings },
];

const claseEnlace = ({ isActive }) =>
  `inline-flex items-center gap-1.5 rounded px-3 py-1.5 text-sm ${isActive ? "bg-fondo text-texto underline underline-offset-4" : "text-secundario hover:text-texto"}`;

// Estructura común: navegación, barra de frescura y la pantalla. El estado en vivo se comparte con las pantallas
// por el contexto de Outlet (useOutletContext): { conectado, ronda, alarmas, error, recargar }.
export default function Marco() {
  const tiempoReal = useTiempoReal();
  return (
    <div className="flex min-h-screen flex-col bg-fondo text-texto">
      <a href="#contenido" className="solo-lector focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:bg-tarjeta focus:px-3 focus:py-2">
        Saltar al contenido
      </a>
      <header className="flex flex-wrap items-center gap-4 border-b border-borde bg-tarjeta px-4 py-2">
        <span className="font-semibold">MaestroHub</span>
        <nav aria-label="Principal" className="flex flex-wrap gap-1">
          {ENLACES.map(({ a, texto, Icono, fin }) => (
            <NavLink key={a} to={a} end={fin} className={claseEnlace}>
              <Icono aria-hidden="true" size={16} />
              {texto}
            </NavLink>
          ))}
        </nav>
      </header>
      <BarraFrescura ultimaTs={tiempoReal.ronda?.ultimaTs ?? null} conectado={tiempoReal.conectado} />
      <main id="contenido" className="flex-1 p-4">
        <Outlet context={tiempoReal} />
      </main>
    </div>
  );
}
