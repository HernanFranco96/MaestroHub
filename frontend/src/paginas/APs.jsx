import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight, ClipboardList, ExternalLink, ListFilter, Loader2, MoreHorizontal, RefreshCw, Search,
} from "lucide-react";
import Ayuda from "../componentes/Ayuda.jsx";
import { ErrorArmarPedido } from "../componentes/BotonPedido.jsx";
import CargaApi from "../componentes/CargaApi.jsx";
import DialogoPedido from "../componentes/DialogoPedido.jsx";
import EstadoApNoc from "../componentes/EstadoApNoc.jsx";
import { useApi } from "../hooks/useApi.js";
import { usePedido } from "../hooks/usePedido.js";
import {
  ESTADOS_AP, estadoApsDeUrl, filtrarApsNoc, opcionesFiltro, ordenarApsNoc, ordenSiguiente, paginarAps, sortAria, urlDeEstadoAps,
} from "../utils/aps.js";
import { rangoPeriodo } from "../utils/periodo.js";
import { miles } from "../utils/resumenReportes.js";

const REFRESCO_MS = 60000;
const CAMPO = "min-h-11 rounded border border-borde bg-fondo px-2 text-sm text-texto sm:min-h-9";
const BOTON = "inline-flex min-h-11 items-center gap-1.5 rounded border border-borde px-3 text-sm hover:bg-fondo disabled:opacity-50 sm:min-h-9";
const ITEM = "flex min-h-11 w-full items-center gap-2 rounded px-3 text-left text-sm hover:bg-fondo sm:min-h-9";
const sinDato = (v) => (typeof v === "string" && v !== "" ? v : "sin dato");
const COLUMNAS = [
  { clave: "nombre", texto: "AP" },
  { clave: "estado", texto: "Estado" },
  { clave: "clientes", texto: "Clientes", num: true },
  { clave: "alarmas7d", texto: "Alarmas 7 d", num: true },
  { clave: "torre", texto: "Torre" },
  { clave: "red", texto: "Red" },
  { clave: "modelo", texto: "Modelo" },
  { clave: "firmware", texto: "Firmware" },
  { clave: "ip", texto: "IP" },
];

function Encabezado({ col, orden, ordenar }) {
  const aria = sortAria(orden, col.clave);
  const Icono = aria === "ascending" ? ArrowUp : aria === "descending" ? ArrowDown : ArrowUpDown;
  return (
    <th scope="col" aria-sort={aria} className={`px-1 py-1 font-normal ${col.num ? "text-right" : ""}`}>
      <button type="button" onClick={() => ordenar(col.clave)} className={`inline-flex min-h-11 items-center gap-1 whitespace-nowrap rounded px-1 hover:bg-fondo sm:min-h-8 ${aria !== "none" ? "font-semibold text-texto" : ""}`}>
        {col.texto}
        <Icono aria-hidden="true" size={14} className={aria === "none" ? "opacity-50" : ""} />
      </button>
    </th>
  );
}

// Menú de la fila como popover nativo: va en la capa superior (la tabla con scroll no lo recorta), se cierra con Esc o
// clic afuera, y en el orden de tabulación sigue al botón que lo abre.
function MenuFila({ ap, ocupado, armar }) {
  const id = useId();
  const boton = useRef(null);
  const menu = useRef(null);
  const nombre = ap.nombre || ap.mac;

  useEffect(() => {
    const m = menu.current;
    if (!m) return undefined;
    const cerrar = () => m.hidePopover?.();
    const quitar = () => {
      window.removeEventListener("scroll", cerrar, true);
      window.removeEventListener("resize", cerrar);
    };
    const alAbrir = (e) => {
      if (e.newState !== "open") return quitar();
      // Pegado al botón; si no entra abajo, se abre hacia arriba. Con scroll o resize se cierra en vez de quedar suelto.
      const r = boton.current.getBoundingClientRect();
      m.style.right = `${Math.max(8, window.innerWidth - r.right)}px`;
      if (r.bottom + 160 > window.innerHeight) {
        m.style.top = "auto";
        m.style.bottom = `${window.innerHeight - r.top + 4}px`;
      } else {
        m.style.bottom = "auto";
        m.style.top = `${r.bottom + 4}px`;
      }
      window.addEventListener("scroll", cerrar, true);
      window.addEventListener("resize", cerrar);
      return undefined;
    };
    m.addEventListener("beforetoggle", alAbrir);
    return () => {
      m.removeEventListener("beforetoggle", alAbrir);
      quitar();
    };
  }, []);

  const pedir = () => {
    // El cuadro del pedido devuelve el foco al elemento que lo tenía al abrirse: el botón del menú, no el ítem que se oculta.
    boton.current?.focus();
    menu.current?.hidePopover?.();
    armar(ap);
  };

  return (
    <>
      <button ref={boton} type="button" popoverTarget={id} aria-label={`Acciones de ${nombre}`}
        className="inline-flex min-h-11 min-w-11 items-center justify-center rounded border border-borde hover:bg-fondo sm:min-h-8 sm:min-w-8">
        {ocupado ? <Loader2 aria-hidden="true" size={16} className="animate-spin" /> : <MoreHorizontal aria-hidden="true" size={16} />}
      </button>
      <div ref={menu} id={id} popover="auto" aria-label={`Acciones de ${nombre}`}
        className="m-0 inset-auto w-52 rounded-lg border border-borde bg-tarjeta p-1 text-texto shadow-lg">
        <Link to={`/ap/${encodeURIComponent(ap.mac)}`} className={ITEM}><ExternalLink aria-hidden="true" size={16} />Ver ficha</Link>
        <Link to={`/alarmas?mac=${encodeURIComponent(ap.mac)}`} className={ITEM}><ListFilter aria-hidden="true" size={16} />Ver alarmas</Link>
        <button type="button" aria-disabled={ocupado} onClick={() => { if (!ocupado) pedir(); }} className={ITEM}>
          <ClipboardList aria-hidden="true" size={16} />{ocupado ? "Armando…" : "Armar pedido (7 días)"}
        </button>
      </div>
    </>
  );
}

function Filtros({ estado, lista, cambiar }) {
  const idQ = useId();
  const idRed = useId();
  const idTorre = useId();
  const idEstado = useId();
  // Un valor de la URL que ya no está en los datos se sigue mostrando, para que el filtro activo no quede oculto.
  const conActual = (opciones, actual) => (actual && !opciones.includes(actual) ? [actual, ...opciones] : opciones);
  const redes = conActual(opcionesFiltro(lista, "red"), estado.red);
  const torres = conActual(opcionesFiltro(lista, "torre", { red: estado.red }), estado.torre);
  const hayFiltro = Boolean(estado.q || estado.red || estado.torre || estado.estado);
  return (
    <div className="mt-3 flex flex-wrap items-end gap-3">
      <div className="w-full max-w-xs">
        <label htmlFor={idQ} className="block text-sm text-secundario">Buscar (nombre, MAC o IP)</label>
        <div className="relative mt-1">
          <Search aria-hidden="true" size={16} className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-secundario" />
          <input id={idQ} type="search" value={estado.q} onChange={(e) => cambiar({ q: e.target.value }, true)} autoComplete="off"
            className={`${CAMPO} block w-full pl-8`} />
        </div>
      </div>
      <div>
        <label htmlFor={idRed} className="block text-sm text-secundario">Red</label>
        {/* Al cambiar de red, la torre elegida puede no ser de esa red: se limpia. */}
        <select id={idRed} value={estado.red} onChange={(e) => cambiar({ red: e.target.value, torre: "" })} className={`${CAMPO} mt-1`}>
          <option value="">Todas</option>
          {redes.map((r) => <option key={r} value={r}>{r}</option>)}
        </select>
      </div>
      <div>
        <label htmlFor={idTorre} className="block text-sm text-secundario">Torre</label>
        <select id={idTorre} value={estado.torre} onChange={(e) => cambiar({ torre: e.target.value })} className={`${CAMPO} mt-1 max-w-[14rem]`}>
          <option value="">Todas</option>
          {torres.map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
      </div>
      <div>
        <label htmlFor={idEstado} className="block text-sm text-secundario">Estado</label>
        <select id={idEstado} value={estado.estado} onChange={(e) => cambiar({ estado: e.target.value })} className={`${CAMPO} mt-1`}>
          <option value="">Todos</option>
          {ESTADOS_AP.map((e) => <option key={e.clave} value={e.clave}>{e.texto}</option>)}
        </select>
      </div>
      {hayFiltro && <button type="button" className={BOTON} onClick={() => cambiar({ q: "", red: "", torre: "", estado: "" })}>Limpiar filtros</button>}
    </div>
  );
}

function Paginas({ p, irA }) {
  if (p.paginas <= 1) return null;
  return (
    <nav aria-label="Páginas de la lista" className="mt-2 flex flex-wrap items-center gap-2">
      <button type="button" className={BOTON} disabled={p.pagina <= 1} onClick={() => irA(p.pagina - 1)}>
        <ChevronLeft aria-hidden="true" size={16} />Anterior
      </button>
      <span className="numero text-sm">Página {p.pagina} de {p.paginas}</span>
      <button type="button" className={BOTON} disabled={p.pagina >= p.paginas} onClick={() => irA(p.pagina + 1)}>
        Siguiente<ChevronRight aria-hidden="true" size={16} />
      </button>
    </nav>
  );
}

// APs como vista operativa (GET /api/aps): estado, clientes y alarmas de 7 días por AP, con orden, filtros y página en
// la URL; desde cada fila se va a la ficha, a sus alarmas o se arma el pedido a campo de los últimos 7 días.
export default function APs() {
  const api = useApi("/api/aps");
  const { reintentar } = api;
  // La lista se renueva sola cada minuto mientras la pestaña se ve; la hora dice de cuándo son los datos.
  const [vistos, setVistos] = useState(null);
  const [horaDatos, setHoraDatos] = useState(null);
  if (api.datos && api.datos !== vistos) {
    setVistos(api.datos);
    setHoraDatos(Date.now());
  }
  useEffect(() => {
    const t = setInterval(() => { if (document.visibilityState === "visible") reintentar(); }, REFRESCO_MS);
    return () => clearInterval(t);
  }, [reintentar]);
  const [params, setParams] = useSearchParams();
  const estado = estadoApsDeUrl(params);
  // El reloj se toma al entrar: el pedido de «7 días» no cambia solo mientras se mira la pantalla.
  const [ahora] = useState(() => Date.now());
  const rango = useMemo(() => rangoPeriodo("7d", ahora), [ahora]);
  const lista = useMemo(() => (Array.isArray(api.datos) ? api.datos : []), [api.datos]);
  const { pedido, ocupado, cerrar, deAp } = usePedido({ rango, red: "", aps: api.datos ?? undefined });

  const { q, red, torre, estado: est, columna, sentido } = estado;
  const ordenadas = useMemo(
    () => ordenarApsNoc(filtrarApsNoc(lista, { q, red, torre, estado: est }), { columna, sentido }),
    [lista, q, red, torre, est, columna, sentido],
  );
  const p = paginarAps(ordenadas, estado.pagina);

  // Filtros y orden vuelven a la página 1. El texto del buscador reemplaza la entrada del historial (no una por tecla).
  const cambiar = (cambio, reemplazar = false) => setParams(urlDeEstadoAps({ ...estado, ...cambio, pagina: 1 }), { replace: reemplazar });
  const ordenar = (col) => cambiar(ordenSiguiente(estado, col));
  const irAPagina = (n) => setParams(urlDeEstadoAps({ ...estado, pagina: n }));
  const armando = pedido && !pedido.texto && !pedido.error ? lista.find((a) => `ap:${a.mac}` === pedido.clave) : null;

  return (
    <section>
      <h1 className="flex items-center gap-1 text-xl font-semibold">
        APs
        <Ayuda texto="Los AP ePMP con su estado actual (última muestra de la hora), clientes en línea y alarmas de los últimos 7 días. Por defecto, primero los que tienen alarma activa y después los sin contacto." />
      </h1>
      {(api.error || !api.datos) ? (
        <div className="mt-3"><CargaApi {...api} queEs="La lista de AP" /></div>
      ) : (
        <>
          <Filtros estado={estado} lista={lista} cambiar={cambiar} />
          <p role="status" className="mt-2 text-sm text-secundario">
            <span className="numero">{miles(ordenadas.length)}</span> de <span className="numero">{miles(lista.length)}</span> AP
            {p.paginas > 1 && <> · se muestran del <span className="numero">{p.desde}</span> al <span className="numero">{p.hasta}</span></>}
            {armando && <> · armando el pedido de {armando.nombre || armando.mac}…</>}
          </p>
          {horaDatos !== null && (
            <p className="text-xs text-secundario">
              Datos de <span className="numero">{new Date(horaDatos).toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit" })}</span>{" · "}
              <button type="button" onClick={reintentar} className="inline-flex min-h-11 items-center gap-1 underline sm:min-h-0 underline-offset-2">
                <RefreshCw aria-hidden="true" size={12} />Actualizar
              </button>
            </p>
          )}
          <ErrorArmarPedido pedido={pedido} cerrar={cerrar} className="mt-2" />
          {ordenadas.length === 0 ? (
            <p className="mt-2 rounded-xl border border-borde bg-tarjeta p-4 text-secundario">{lista.length === 0 ? "Todavía no hay AP registrados." : "Ningún AP coincide con los filtros."}</p>
          ) : (
            <>
              <div className="mt-2 overflow-x-auto rounded-xl border border-borde bg-tarjeta">
                <table className="w-full min-w-[60rem] border-collapse text-sm">
                  <caption className="solo-lector">AP ePMP; los encabezados ordenan la tabla</caption>
                  <thead>
                    <tr className="text-left text-secundario">
                      {COLUMNAS.map((c) => <Encabezado key={c.clave} col={c} orden={estado} ordenar={ordenar} />)}
                      <th scope="col" className="px-2 py-1 font-normal"><span className="solo-lector">Acciones</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {p.filas.map((a) => (
                      <tr key={a.mac} className="border-t border-borde">
                        <th scope="row" className="px-2 py-1 text-left font-normal">
                          <Link to={`/ap/${encodeURIComponent(a.mac)}`} className="inline-flex min-h-11 flex-col justify-center font-medium underline underline-offset-2 sm:min-h-0">
                            {a.nombre || a.mac}
                          </Link>
                          {a.nombre && <span className="numero block text-xs text-secundario">{a.mac}</span>}
                        </th>
                        <td className="px-2 py-1"><EstadoApNoc estado={a.estado} /></td>
                        <td className="numero px-2 py-1 text-right">{Number.isFinite(a.clientes) ? miles(a.clientes) : <span className="text-secundario">sin dato</span>}</td>
                        <td className="numero px-2 py-1 text-right">{miles(a.alarmas7d)}</td>
                        <td className="px-2 py-1">{sinDato(a.torre)}</td>
                        <td className="px-2 py-1">{sinDato(a.red)}</td>
                        <td className="whitespace-nowrap px-2 py-1">{sinDato(a.modelo)}</td>
                        <td className="whitespace-nowrap px-2 py-1">{sinDato(a.firmware)}</td>
                        <td className="numero whitespace-nowrap px-2 py-1">{sinDato(a.ip)}</td>
                        <td className="px-2 py-1 text-right"><MenuFila ap={a} ocupado={ocupado(`ap:${a.mac}`)} armar={deAp} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Paginas p={p} irA={irAPagina} />
            </>
          )}
          {pedido?.texto && <DialogoPedido texto={pedido.texto} aviso={pedido.aviso} alCerrar={cerrar} />}
        </>
      )}
    </section>
  );
}
