import { useEffect, useState } from "react";
import { NavLink, useLocation } from "react-router-dom";
import { Activity, Bell, GitCompare, FileText, UserCog, LogOut, Menu, Moon, Radio, Settings, Sun, Users, X } from "lucide-react";
import { useSesion } from "../hooks/useSesion.js";
import { aplicarTema, guardarTema } from "../utils/tema.js";

const ENLACES = [
  { a: "/", texto: "Ahora", Icono: Activity, fin: true },
  { a: "/aps", texto: "APs", Icono: Radio },
  { a: "/alarmas", texto: "Alarmas", Icono: Bell },
  { a: "/comparar", texto: "Comparar", Icono: GitCompare },
  { a: "/reportes", texto: "Reportes", Icono: FileText },
  { a: "/ajustes", texto: "Ajustes", Icono: Settings, soloAdmin: true, fin: true },
  { a: "/ajustes/usuarios", texto: "Usuarios", Icono: Users, soloAdmin: true, sub: true },
];

const claseEnlace = ({ isActive }) =>
  `flex min-h-11 items-center gap-2 rounded-lg px-3 text-sm font-medium ${isActive ? "bg-white/10 text-white" : "text-lateral-texto hover:bg-white/5 hover:text-white"}`;

// Menú lateral oscuro fijo; en menos de 768 px se pliega en un botón. Abajo: el usuario y "Salir".
export default function MenuLateral() {
  const { nombre, usuario, rol, salir } = useSesion();
  const [abierto, setAbierto] = useState(false);
  // main.jsx ya marcó <html data-tema>; acá solo se lee para mostrar el botón y se cambia al hacer clic.
  const [oscuro, setOscuro] = useState(() => document.documentElement.getAttribute("data-tema") === "oscuro");
  const cambiarTema = () => {
    const nuevo = oscuro ? "claro" : "oscuro";
    aplicarTema(nuevo);
    guardarTema(nuevo);
    setOscuro(!oscuro);
  };
  // «Mi cuenta» también cambia el tema: el botón sigue a <html data-tema> en lugar de guardar su propia copia.
  useEffect(() => {
    const raiz = document.documentElement;
    const ob = new MutationObserver(() => setOscuro(raiz.getAttribute("data-tema") === "oscuro"));
    ob.observe(raiz, { attributes: true, attributeFilter: ["data-tema"] });
    return () => ob.disconnect();
  }, []);
  const { pathname } = useLocation();

  useEffect(() => setAbierto(false), [pathname]);

  const enlaces = ENLACES.filter((e) => !e.soloAdmin || rol === "admin");
  return (
    <aside className="bg-lateral text-lateral-texto md:sticky md:top-0 md:flex md:h-screen md:w-56 md:shrink-0 md:flex-col">
      <div className="flex items-center justify-between px-4 py-2 md:py-5">
        <span className="flex items-center gap-2 text-base font-semibold text-white">
          <img src="/vigia.svg" alt="" width="28" height="28" />
          Vigía
        </span>
        <button
          type="button"
          aria-label={abierto ? "Cerrar menú" : "Abrir menú"}
          aria-expanded={abierto}
          aria-controls="menu-contenido"
          onClick={() => setAbierto((v) => !v)}
          className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg text-lateral-texto hover:bg-white/5 hover:text-white md:hidden"
        >
          {abierto ? <X aria-hidden="true" size={22} /> : <Menu aria-hidden="true" size={22} />}
        </button>
      </div>
      <div id="menu-contenido" className={`${abierto ? "flex" : "hidden"} flex-col px-2 pb-3 md:flex md:flex-1 md:pb-4`}>
        <nav aria-label="Principal" className="flex flex-col gap-1">
          {enlaces.map(({ a, texto, Icono, fin, sub }) => (
            <NavLink key={a} to={a} end={fin} className={(e) => `${claseEnlace(e)}${sub ? " ml-5" : ""}`}>
              <Icono aria-hidden="true" size={18} />
              {texto}
            </NavLink>
          ))}
        </nav>
        <div className="mt-4 border-t border-white/10 px-1 pt-3 md:mt-auto">
          <p className="truncate px-2 text-sm text-white" title={usuario ?? ""}>{nombre ?? usuario}</p>
          <p className="px-2 text-xs capitalize">{rol}</p>
          <button
            type="button"
            aria-pressed={oscuro}
            onClick={cambiarTema}
            className="flex min-h-11 w-full items-center gap-2 rounded-lg px-3 text-sm font-medium text-lateral-texto hover:bg-white/5 hover:text-white"
          >
            {oscuro ? <Sun aria-hidden="true" size={18} /> : <Moon aria-hidden="true" size={18} />}
            {oscuro ? "Tema claro" : "Tema oscuro"}
          </button>
          <NavLink to="/cuenta" className={claseEnlace}>
            <UserCog aria-hidden="true" size={18} />
            Mi cuenta
          </NavLink>
          <button
            type="button"
            onClick={salir}
            className="mt-2 flex min-h-11 w-full items-center gap-2 rounded-lg px-3 text-sm font-medium text-lateral-texto hover:bg-white/5 hover:text-white"
          >
            <LogOut aria-hidden="true" size={18} />
            Salir
          </button>
        </div>
      </div>
    </aside>
  );
}
