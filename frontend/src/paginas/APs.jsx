import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  ArrowDown, ArrowDownUp, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight, ClipboardList, ExternalLink, ListFilter, Loader2, MoreHorizontal, RefreshCw, Search,
} from "lucide-react";
import Ayuda from "../componentes/Ayuda.jsx";
import { ErrorArmarPedido } from "../componentes/BotonPedido.jsx";
import AvisoActualizacion from "../componentes/AvisoActualizacion.jsx";
import CargaApi from "../componentes/CargaApi.jsx";
import DialogoPedido from "../componentes/DialogoPedido.jsx";
import EstadoApNoc from "../componentes/EstadoApNoc.jsx";
import { useApi } from "../hooks/useApi.js";
import { usePedido } from "../hooks/usePedido.js";
import {
  COLUMNAS_APS, ESTADOS_AP, contarPorEstado, estadoApsDeUrl, filtrarApsNoc, opcionesFiltro, ordenarApsNoc, ordenSiguiente, paginarAps, sortAria, urlDeEstadoAps,
} from "../utils/aps.js";
import { rangoPeriodo } from "../utils/periodo.js";
import { miles } from "../utils/resumenReportes.js";

const REFRESCO_MS = 60000;
const ITEM = "flex min-h-11 w-full items-center gap-2 rounded px-3 text-left text-sm hover:bg-fondo sm:min-h-9";
const sinDato = (v) => (typeof v === "string" && v !== "" ? v : "sin dato");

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
        className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-borde hover:bg-fondo sm:min-h-8 sm:min-w-8">
        {ocupado ? <Loader2 aria-hidden="true" size={16} className="animate-spin" /> : <MoreHorizontal aria-hidden="true" size={16} />}
      </button>
      <div ref={menu} id={id} popover="auto" aria-label={`Acciones de ${nombre}`}
        className="m-0 inset-auto w-52 rounded-lg border border-borde bg-tarjeta p-1 text-texto shadow-flotante">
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
            className={`campo block w-full pl-8`} />
        </div>
      </div>
      <div>
        <label htmlFor={idRed} className="block text-sm text-secundario">Red</label>
        {/* Al cambiar de red, la torre elegida puede no ser de esa red: se limpia. */}
        <select id={idRed} value={estado.red} onChange={(e) => cambiar({ red: e.target.value, torre: "" })} className={`campo mt-1`}>
          <option value="">Todas</option>
          {redes.map((r) => <option key={r} value={r}>{r}</option>)}
        </select>
      </div>
      <div>
        <label htmlFor={idTorre} className="block text-sm text-secundario">Torre</label>
        <select id={idTorre} value={estado.torre} onChange={(e) => cambiar({ torre: e.target.value })} className={`campo mt-1 max-w-[14rem]`}>
          <option value="">Todas</option>
          {torres.map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
      </div>
      {hayFiltro && <button type="button" className="boton" onClick={() => cambiar({ q: "", red: "", torre: "", estado: "" })}>Limpiar filtros</button>}
    </div>
  );
}

// Un contador por estado, que además filtra. Cuentan lo que dejan pasar los otros filtros; apretar el prendido lo quita.
function Estados({ conteo, elegido, elegir }) {
  const total = Object.values(conteo).reduce((s, n) => s + n, 0);
  return (
    <div role="group" aria-label="Filtrar por estado" className="mt-3 flex flex-wrap gap-2">
      {[{ clave: "", texto: "Todos", n: total }, ...ESTADOS_AP.map((e) => ({ ...e, n: conteo[e.clave] }))].map((e) => (
        <button key={e.clave} type="button" aria-pressed={elegido === e.clave} onClick={() => elegir(elegido === e.clave ? "" : e.clave)} className="chip">
          {e.texto}<span className="numero opacity-75">{miles(e.n)}</span>
        </button>
      ))}
    </div>
  );
}

// En el celular no hay encabezados que ordenen: una lista hace lo mismo.
function OrdenCelular({ estado, cambiar }) {
  const id = useId();
  const valor = estado.columna ? `${estado.columna}|${estado.sentido}` : "";
  return (
    <div className="mt-2 flex items-center gap-2 text-sm md:hidden">
      <ArrowDownUp aria-hidden="true" size={16} className="text-secundario" />
      <label htmlFor={id} className="text-secundario">Ordenar</label>
      <select id={id} value={valor} className="campo flex-1"
        onChange={(e) => { const [columna, sentido] = e.target.value.split("|"); cambiar({ columna: columna || null, sentido: sentido ?? "asc" }); }}>
        <option value="">Con alarma primero</option>
        {["asc", "desc"].flatMap((s) => COLUMNAS_APS.map((c) => <option key={`${c.clave}|${s}`} value={`${c.clave}|${s}`}>{c.texto} {s === "asc" ? "↑" : "↓"}</option>))}
      </select>
    </div>
  );
}

function Paginas({ p, irA }) {
  if (p.paginas <= 1) return null;
  return (
    <nav aria-label="Páginas de la lista" className="mt-2 flex flex-wrap items-center gap-2">
      <button type="button" className="boton" disabled={p.pagina <= 1} onClick={() => irA(p.pagina - 1)}>
        <ChevronLeft aria-hidden="true" size={16} />Anterior
      </button>
      <span className="numero text-sm">Página {p.pagina} de {p.paginas}</span>
      <button type="button" className="boton" disabled={p.pagina >= p.paginas} onClick={() => irA(p.pagina + 1)}>
        Siguiente<ChevronRight aria-hidden="true" size={16} />
      </button>
    </nav>
  );
}

// APs como vista operativa (GET /api/aps): estado, clientes y alarmas de 7 días por AP, con orden, filtros y página en
// la URL; desde cada fila se va a la ficha, a sus alarmas o se arma el pedido a campo de los últimos 7 días.
export default function APs() {
  const api = useApi("/api/aps", { conservar: true });
  const { reintentar } = api;
  // La lista se renueva sola cada minuto mientras la pestaña se ve; la hora dice de cuándo son los datos.
  const horaDatos = api.actualizadoTs;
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
  const sinEstado = useMemo(() => filtrarApsNoc(lista, { q, red, torre }), [lista, q, red, torre]);
  const conteo = useMemo(() => contarPorEstado(sinEstado), [sinEstado]);
  const ordenadas = useMemo(
    () => ordenarApsNoc(filtrarApsNoc(sinEstado, { estado: est }), { columna, sentido }),
    [sinEstado, est, columna, sentido],
  );
  const p = paginarAps(ordenadas, estado.pagina);

  // Filtros y orden vuelven a la página 1. El texto del buscador reemplaza la entrada del historial (no una por tecla).
  const cambiar = (cambio, reemplazar = false) => setParams(urlDeEstadoAps({ ...estado, ...cambio, pagina: 1 }), { replace: reemplazar });
  const ordenar = (col) => cambiar(ordenSiguiente(estado, col));
  const irAPagina = (n) => setParams(urlDeEstadoAps({ ...estado, pagina: n }));
  const armando = pedido && !pedido.texto && !pedido.error ? lista.find((a) => `ap:${a.mac}` === pedido.clave) : null;

  return (
    <section>
      <h1 className="flex items-center gap-1 text-2xl font-semibold tracking-tight">
        APs
        <Ayuda texto="Los AP ePMP con su estado actual (última muestra de la hora), clientes en línea y alarmas de los últimos 7 días. Por defecto, primero los que tienen alarma activa y después los sin contacto." />
      </h1>
      {(api.error || !api.datos) ? (
        <div className="mt-3"><CargaApi {...api} queEs="La lista de AP" /></div>
      ) : (
        <>
          <Estados conteo={conteo} elegido={est} elegir={(e) => cambiar({ estado: e })} />
          <Filtros estado={estado} lista={lista} cambiar={cambiar} />
          <OrdenCelular estado={estado} cambiar={cambiar} />
          <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4">
          <p role="status" className="text-sm text-secundario">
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
          </div>
          <AvisoActualizacion errorRecarga={api.errorRecarga} actualizadoTs={horaDatos} className="mt-1" />
          <ErrorArmarPedido pedido={pedido} cerrar={cerrar} className="mt-2" />
          {ordenadas.length === 0 ? (
            <p className="mt-2 tarjeta p-4 text-secundario">{lista.length === 0 ? "Todavía no hay AP registrados." : "Ningún AP coincide con los filtros."}</p>
          ) : (
            <>
              <div className="mt-2 overflow-x-auto tarjeta">
                <table className="w-full border-collapse text-sm max-md:block md:min-w-[60rem]">
                  <caption className="solo-lector">AP ePMP; los encabezados ordenan la tabla</caption>
                  <thead className="max-md:hidden">
                    <tr className="text-left text-secundario">
                      {COLUMNAS_APS.map((c) => <Encabezado key={c.clave} col={c} orden={estado} ordenar={ordenar} />)}
                      <th scope="col" className="px-2 py-1 font-normal"><span className="solo-lector">Acciones</span></th>
                    </tr>
                  </thead>
                  {/* En el celular cada AP es una tarjeta: la misma tabla, reacomodada con grid. */}
                  <tbody className="max-md:block">
                    {p.filas.map((a) => (
                      <tr key={a.mac} className="border-t border-borde hover:bg-fondo max-md:grid max-md:grid-cols-[1fr_auto_2.75rem] max-md:items-center max-md:gap-x-2 max-md:p-2">
                        <th scope="row" className="px-2 py-1 text-left font-normal">
                          <Link to={`/ap/${encodeURIComponent(a.mac)}`} className="inline-flex min-h-11 flex-col justify-center font-medium underline underline-offset-2 sm:min-h-0">
                            {a.nombre || a.mac}
                          </Link>
                          {a.nombre && <span className="numero block text-xs text-secundario">{a.mac}</span>}
                        </th>
                        <td className="px-2 py-1 max-md:p-0"><EstadoApNoc estado={a.estado} /></td>
                        <td className="numero px-2 py-1 text-right max-md:col-start-2 max-md:row-start-2 max-md:p-0">{Number.isFinite(a.clientes) ? miles(a.clientes) : <span className="text-secundario">sin dato</span>}<span className="text-xs text-secundario md:hidden"> clientes</span></td>
                        <td className="numero px-2 py-1 text-right max-md:col-start-2 max-md:row-start-3 max-md:p-0">{miles(a.alarmas7d)}<span className="text-xs text-secundario md:hidden"> alarmas 7 d</span></td>
                        <td className="px-2 py-1 max-md:col-start-1 max-md:row-start-2 max-md:py-0">{sinDato(a.torre)}</td>
                        <td className="px-2 py-1 max-md:hidden">{sinDato(a.red)}</td>
                        <td className="whitespace-nowrap px-2 py-1 max-md:hidden">{sinDato(a.modelo)}</td>
                        <td className="whitespace-nowrap px-2 py-1 max-md:hidden">{sinDato(a.firmware)}</td>
                        <td className="numero whitespace-nowrap px-2 py-1 max-md:col-start-1 max-md:row-start-3 max-md:py-0 max-md:text-xs max-md:text-secundario">{sinDato(a.ip)}</td>
                        <td className="px-2 py-1 text-right max-md:col-start-3 max-md:row-span-3 max-md:row-start-1 max-md:p-0"><MenuFila ap={a} ocupado={ocupado(`ap:${a.mac}`)} armar={deAp} /></td>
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
