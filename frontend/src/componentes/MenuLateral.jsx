import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { NavLink, useLocation } from "react-router-dom";
import { Activity, Bell, FileText, GitCompare, LogOut, Menu, Moon, PanelLeftClose, PanelLeftOpen, Radio, Search, Settings, Sun, UserCog, Users, X } from "lucide-react";
import BuscadorRapido from "./BuscadorRapido.jsx";
import { useSesion } from "../hooks/useSesion.js";
import { almacenLocal } from "../utils/almacen.js";
import { paginasDe, seccionDe } from "../utils/rutas.js";
import { gestorTema } from "../utils/temaApp.js";

const ICONOS = { "/": Activity, "/aps": Radio, "/alarmas": Bell, "/comparar": GitCompare, "/reportes": FileText, "/ajustes": Settings, "/ajustes/usuarios": Users };
const CLAVE = "vigia-menu";
const leerPlegado = () => { try { return almacenLocal()?.getItem(CLAVE) === "plegado"; } catch { return false; } };
const guardarPlegado = (v) => { try { almacenLocal()?.setItem(CLAVE, v ? "plegado" : "abierto"); } catch { /* sin almacén vale solo para esta visita */ } };

const ITEM = "relative flex min-h-11 w-full items-center gap-3 rounded-lg px-3 text-sm font-medium";
const APAGADO = "text-lateral-texto hover:bg-white/5 hover:text-white";

// Menú lateral oscuro. En escritorio se puede achicar a íconos (se recuerda en este navegador); en menos de 768 px se
// pliega en un botón. `activas`: cantidad de alarmas activas, o null si no se sabe.
export default function MenuLateral({ activas = null }) {
  const { nombre, usuario, rol, salir } = useSesion();
  const [abierto, setAbierto] = useState(false);
  const [plegado, setPlegado] = useState(leerPlegado);
  const [buscando, setBuscando] = useState(false);
  // El tema aplicado lo lleva el gestor: sigue lo que se elija en Mi cuenta, el sistema y otras pestañas.
  const oscuro = useSyncExternalStore(gestorTema.suscribir, gestorTema.temaActual) === "oscuro";
  const { pathname } = useLocation();
  const seccion = seccionDe(pathname);
  const paginas = useMemo(() => paginasDe(rol), [rol]);
  const paraBuscar = useMemo(() => [...paginas, { a: "/cuenta", texto: "Mi cuenta" }], [paginas]);
  const cerrarBuscador = useCallback(() => setBuscando(false), []);

  useEffect(() => setAbierto(false), [pathname]);
  useEffect(() => {
    const tecla = (e) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== "k") return;
      e.preventDefault();
      if (!document.querySelector("dialog[open]")) setBuscando(true); // no se abre encima de otro cuadro
    };
    document.addEventListener("keydown", tecla);
    return () => document.removeEventListener("keydown", tecla);
  }, []);

  const alternar = () => { setPlegado(!plegado); guardarPlegado(!plegado); };
  // Plegado, el texto sigue para el lector de pantalla y el nombre sale como título al pasar el mouse.
  const texto = plegado ? "md:sr-only" : "truncate";
  const centrado = plegado ? "md:justify-center md:px-0" : "";
  const pista = (t) => (plegado ? t : undefined);
  const claseEnlace = ({ isActive }) => `${ITEM} ${centrado} ${isActive ? "bg-white/10 text-white before:absolute before:inset-y-2 before:left-0 before:w-1 before:rounded-full before:bg-[#60A5FA]" : APAGADO}`;

  return (
    <aside className={`bg-lateral text-lateral-texto md:sticky md:top-0 md:flex md:h-screen md:shrink-0 md:flex-col md:border-r md:border-white/10 ${plegado ? "md:w-16" : "md:w-56"}`}>
      <div className={`flex items-center justify-between px-4 py-2 md:py-5 ${plegado ? "md:justify-center md:px-0" : ""}`}>
        <span className="flex items-center gap-2.5 text-lg font-semibold tracking-tight text-white">
          <img src="/vigia.svg" alt="" width="28" height="28" />
          <span className={texto}>Vigía</span>
        </span>
        <span className="flex md:hidden">
          <button type="button" aria-label="Buscar" onClick={() => setBuscando(true)} className={`inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg ${APAGADO}`}>
            <Search aria-hidden="true" size={20} />
          </button>
          <button
            type="button" aria-label={abierto ? "Cerrar menú" : "Abrir menú"} aria-expanded={abierto} aria-controls="menu-contenido"
            onClick={() => setAbierto((v) => !v)} className={`inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg ${APAGADO}`}
          >
            {abierto ? <X aria-hidden="true" size={22} /> : <Menu aria-hidden="true" size={22} />}
          </button>
        </span>
      </div>
      <div id="menu-contenido" className={`${abierto ? "flex" : "hidden"} min-h-0 flex-col overflow-x-hidden overflow-y-auto px-2 pb-3 md:flex md:flex-1 md:pb-4`}>
        <button type="button" onClick={() => setBuscando(true)} title={pista("Buscar (Ctrl+K)")} aria-keyshortcuts="Control+K"
          className={`mb-3 hidden min-h-11 w-full shrink-0 items-center gap-3 rounded-lg border border-white/15 px-3 text-sm md:flex ${centrado} ${APAGADO}`}>
          <Search aria-hidden="true" size={18} className="shrink-0" />
          <span className={texto}>Buscar</span>
          {!plegado && <kbd aria-hidden="true" className="ml-auto rounded border border-white/20 px-1.5 text-xs">Ctrl K</kbd>}
        </button>
        <nav aria-label="Principal" className="flex flex-col gap-1">
          {paginas.map(({ a, texto: t, fin, sub }) => {
            const Icono = ICONOS[a];
            const cuenta = a === "/alarmas" && activas > 0 ? activas : null;
            return (
              <NavLink key={a} to={a} end={fin} title={pista(t)} className={(e) => `${claseEnlace({ isActive: e.isActive || a === seccion })} ${sub ? "pl-8" : ""}`}>
                <Icono aria-hidden="true" size={18} className="shrink-0" />
                <span className={texto}>{t}</span>
                {cuenta && (
                  <span className={`numero rounded-full bg-[#DC2626] px-1.5 text-xs font-semibold leading-5 text-white ${plegado ? "ml-auto md:absolute md:right-1 md:top-0.5 md:ml-0" : "ml-auto"}`}>
                    {cuenta > 99 ? "99+" : cuenta}<span className="solo-lector"> {cuenta === 1 ? "activa" : "activas"}</span>
                  </span>
                )}
              </NavLink>
            );
          })}
        </nav>
        <div className="mt-4 border-t border-white/10 pt-3 md:mt-auto">
          <div className={plegado ? "md:sr-only" : ""}>
            <p className="truncate px-3 text-sm font-medium text-white" title={usuario ?? ""}>{nombre ?? usuario}</p>
            <p className="mb-1 px-3 text-xs capitalize">{rol}</p>
          </div>
          <NavLink to="/cuenta" title={pista("Mi cuenta")} className={claseEnlace}>
            <UserCog aria-hidden="true" size={18} className="shrink-0" /><span className={texto}>Mi cuenta</span>
          </NavLink>
          <button type="button" onClick={() => gestorTema.elegir(oscuro ? "claro" : "oscuro")} title={pista(oscuro ? "Tema claro" : "Tema oscuro")} className={`${ITEM} ${centrado} ${APAGADO}`}>
            {oscuro ? <Sun aria-hidden="true" size={18} className="shrink-0" /> : <Moon aria-hidden="true" size={18} className="shrink-0" />}
            <span className={texto}>{oscuro ? "Tema claro" : "Tema oscuro"}</span>
          </button>
          <button type="button" onClick={alternar} aria-expanded={!plegado} aria-controls="menu-contenido" title={pista("Agrandar menú")} className={`${ITEM} max-md:hidden ${centrado} ${APAGADO}`}>
            {plegado ? <PanelLeftOpen aria-hidden="true" size={18} className="shrink-0" /> : <PanelLeftClose aria-hidden="true" size={18} className="shrink-0" />}
            <span className={texto}>{plegado ? "Agrandar menú" : "Achicar menú"}</span>
          </button>
          <button type="button" onClick={salir} title={pista("Salir")} className={`${ITEM} ${centrado} ${APAGADO}`}>
            <LogOut aria-hidden="true" size={18} className="shrink-0" /><span className={texto}>Salir</span>
          </button>
        </div>
      </div>
      {buscando && <BuscadorRapido paginas={paraBuscar} alCerrar={cerrarBuscador} />}
    </aside>
  );
}
