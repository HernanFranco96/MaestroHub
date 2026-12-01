import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useOutletContext, useSearchParams } from "react-router-dom";
import { AlertOctagon, CheckCircle2, ChevronDown, ChevronRight, GitCompare, Loader2, OctagonAlert, Search, TriangleAlert, X } from "lucide-react";
import ChipGravedad from "../componentes/ChipGravedad.jsx";
import Etiqueta from "../componentes/Etiqueta.jsx";
import { pedirJson, useApi } from "../hooks/useApi.js";
import { CAUSAS, esIncidenteVista, etiquetaCausa } from "../utils/alarma.js";
import {
  ATAJOS, POR_PAGINA, alternarId, atajosDeUrl, filtrosDeUrl, motivoComparar, msHastaMedianoche, paginasDe, paramsDeAtajos, queryPagina, textoTotal, urlComparar,
} from "../utils/alarmas.js";
import { ETIQUETA_TIPO, textoClientes, textoClientesAp, textoEstado } from "../utils/alarmasNoc.js";
import { opcionesFiltro } from "../utils/ahora.js";
import { duracion, fechaLocal } from "../utils/evento.js";

const ESTADOS = {
  abierto: { tono: "critico", Icono: OctagonAlert, texto: "Abierta" },
  reconocido: { tono: "atencion", Icono: TriangleAlert, texto: "Reconocida" },
  cerrado: { tono: "normal", Icono: CheckCircle2, texto: "Cerrada" },
};
// Borde izquierdo con el color de la gravedad (clases completas: Tailwind no ve nombres armados).
const BORDE = { critica: "border-l-g-critica", alta: "border-l-g-alta", media: "border-l-g-media", info: "border-l-g-info" };
const CAMPO = "mt-1 block min-h-11 w-full rounded border border-borde bg-fondo px-2 text-sm sm:min-h-9";
const BOTON = "min-h-11 rounded border border-borde px-3 text-sm sm:min-h-9";
const CHIP = "inline-flex min-h-11 items-center gap-1 rounded-full border px-3 text-sm sm:min-h-8";
const CHIP_APAGADO = `${CHIP} border-borde bg-tarjeta hover:bg-fondo`;
const CHIP_PRENDIDO = `${CHIP} border-acento bg-acento text-sobre-acento`;
// Campos de «Más filtros» (el buscador `q` va aparte).
const CLAVES_FORM = ["desde", "hasta", "red", "torre", "mac", "tipo", "causa", "estado"];

const cuantosForm = (filtros) => CLAVES_FORM.filter((k) => filtros[k]).length;

function Campo({ id, etiqueta, children }) {
  return (
    <div>
      <label htmlFor={id} className="text-sm text-secundario">{etiqueta}</label>
      {children}
    </div>
  );
}

// El borrador vive aquí; la URL manda: al cambiar los filtros de la URL el formulario se vuelve a montar (key).
function Filtros({ id, filtros, aplicar, limpiar }) {
  const base = useId();
  const [borrador, setBorrador] = useState(filtros);
  const poner = (k) => (e) => setBorrador((b) => ({ ...b, [k]: e.target.value }));
  const texto = (k, etiqueta, extra = {}) => (
    <Campo id={`${base}-${k}`} etiqueta={etiqueta}>
      <input id={`${base}-${k}`} className={CAMPO} value={borrador[k]} onChange={poner(k)} {...extra} />
    </Campo>
  );
  const lista = (k, etiqueta, opciones) => (
    <Campo id={`${base}-${k}`} etiqueta={etiqueta}>
      <select id={`${base}-${k}`} className={CAMPO} value={borrador[k]} onChange={poner(k)}>
        <option value="">Todas</option>
        {opciones.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
      </select>
    </Campo>
  );
  return (
    <form
      id={id}
      onSubmit={(e) => { e.preventDefault(); aplicar(borrador); }}
      aria-label="Más filtros de alarmas"
      className="mt-2 grid grid-cols-1 gap-3 rounded border border-borde bg-tarjeta p-3 sm:grid-cols-2 lg:grid-cols-4"
    >
      {texto("desde", "Desde", { type: "date" })}
      {texto("hasta", "Hasta", { type: "date" })}
      {texto("red", "Red")}
      {texto("torre", "Torre")}
      {texto("mac", "AP (MAC)", { placeholder: "AA:BB:CC:DD:EE:FF", maxLength: 17 })}
      {lista("tipo", "Tipo", Object.entries(ETIQUETA_TIPO))}
      {lista("causa", "Clasificación", CAUSAS.map((c) => [c.clave, c.etiqueta]))}
      {lista("estado", "Estado", Object.entries(ESTADOS).map(([v, e]) => [v, e.texto]))}
      <div className="flex items-end gap-2 sm:col-span-2 lg:col-span-4">
        <button type="submit" className={`${BOTON} bg-texto font-semibold text-fondo`}>Filtrar</button>
        <button type="button" className={BOTON} onClick={limpiar}>Limpiar</button>
      </div>
    </form>
  );
}

// «Red: todas»: lista de las redes que conoce la grilla de Ahora para elegir una; sin redes conocidas abre «Más filtros».
function SelectorRed({ redes, elegir, abrirMasFiltros }) {
  const [abierto, setAbierto] = useState(false);
  const id = useId();
  const caja = useRef(null);
  useEffect(() => {
    if (!abierto) return undefined;
    const fuera = (e) => { if (!caja.current?.contains(e.target)) setAbierto(false); };
    const tecla = (e) => { if (e.key === "Escape") setAbierto(false); };
    document.addEventListener("pointerdown", fuera);
    document.addEventListener("keydown", tecla);
    return () => { document.removeEventListener("pointerdown", fuera); document.removeEventListener("keydown", tecla); };
  }, [abierto]);
  const alClic = () => (redes.length ? setAbierto((a) => !a) : abrirMasFiltros());
  return (
    <div ref={caja} className="relative">
      <button type="button" onClick={alClic} aria-expanded={redes.length ? abierto : undefined} aria-controls={abierto ? id : undefined} className={CHIP_APAGADO}>
        Red: todas<ChevronDown aria-hidden="true" size={14} />
      </button>
      {abierto && (
        <ul id={id} aria-label="Redes" className="absolute left-0 z-20 mt-1 max-h-64 min-w-40 overflow-y-auto rounded border border-borde bg-tarjeta py-1 shadow-lg">
          {redes.map((r) => (
            <li key={r}>
              <button type="button" onClick={() => { setAbierto(false); elegir(r); }} className="block min-h-11 w-full px-3 text-left text-sm hover:bg-fondo sm:min-h-9">{r}</button>
            </li>
          ))}
          <li className="border-t border-borde">
            <button type="button" onClick={() => { setAbierto(false); abrirMasFiltros(); }} className="block min-h-11 w-full px-3 text-left text-sm text-secundario hover:bg-fondo sm:min-h-9">Otra red…</button>
          </li>
        </ul>
      )}
    </div>
  );
}

// Buscador único (AP, torre o MAC): se aplica con Enter o el botón; vaciarlo y aplicar quita la búsqueda.
function Buscador({ inicial, buscar }) {
  const id = useId();
  const [texto, setTexto] = useState(inicial);
  return (
    <form role="search" onSubmit={(e) => { e.preventDefault(); buscar(texto.trim()); }} className="mt-3 flex gap-2">
      <label htmlFor={id} className="solo-lector">Buscar AP, torre o MAC</label>
      <input
        id={id} type="search" value={texto} maxLength={64} onChange={(e) => setTexto(e.target.value)} placeholder="Buscar AP, torre o MAC…"
        className="block min-h-11 w-full rounded border border-borde bg-tarjeta px-3 text-sm sm:min-h-9"
      />
      <button type="submit" className={`${BOTON} inline-flex items-center gap-1`}><Search aria-hidden="true" size={16} />Buscar</button>
    </form>
  );
}

function Casilla({ id, nombre, marcada, alternar }) {
  return (
    <label className="grid min-h-11 min-w-11 cursor-pointer place-items-center">
      <input type="checkbox" checked={marcada} onChange={() => alternar(id)} aria-label={`Elegir ${nombre} para comparar`} className="size-5" />
    </label>
  );
}

// Una alarma (de torre, de red o de AP). La de torre se despliega con sus AP; las casillas llevan ids de EVENTO (Comparar).
function Grupo({ v, idsElegidos, alternar, abierta, alternarAbierta }) {
  const base = useId();
  const incidente = esIncidenteVista(v);
  const eventoId = v.eventoIds?.[0] ?? null;
  const detalle = incidente ? `/incidentes/${encodeURIComponent(v.id)}` : eventoId ? `/alarmas/${encodeURIComponent(eventoId)}` : null;
  const estado = ESTADOS[v.estado];
  const causa = etiquetaCausa(v.causa);
  const aps = v.aps ?? [];
  const idsHijos = aps.map((_, i) => `${base}-ap${i}`);
  const cuantos = `${v.apAfectados ?? aps.length}${v.apTorre != null ? ` de ${v.apTorre}` : ""} AP`;

  return (
    <tbody>
      <tr className="border-t border-borde align-top">
        <td className={`w-11 border-l-4 p-0 ${BORDE[v.gravedad] ?? BORDE.info}`}>
          {!incidente && eventoId && <Casilla id={eventoId} nombre={v.nombre} marcada={idsElegidos.includes(eventoId)} alternar={alternar} />}
        </td>
        <td className="px-2 py-2"><ChipGravedad gravedad={v.gravedad} /></td>
        <td className="whitespace-nowrap px-2 py-2">
          <span className="numero">{fechaLocal(v.inicioTs).slice(0, 16)}</span>
          <span className="numero block text-xs text-secundario">{duracion(v.inicioTs, v.finTs)}</span>
        </td>
        <th scope="row" className="px-2 py-2 text-left font-normal">
          {detalle ? <Link to={detalle} className="font-medium underline underline-offset-2">{v.nombre}</Link> : <span className="font-medium">{v.nombre}</span>}
          {v.rotulo && (
            <span className="mt-0.5 flex items-center gap-1 text-xs font-medium text-atencion-texto">
              <TriangleAlert aria-hidden="true" size={12} className="shrink-0" />{v.rotulo}
            </span>
          )}
          <span className="block text-xs text-secundario">
            {[incidente ? null : v.torre, v.red].filter(Boolean).join(" · ") || (incidente ? "" : "sin torre")}
          </span>
          {incidente && aps.length > 0 && (
            <button
              type="button" onClick={alternarAbierta} aria-expanded={abierta} aria-controls={abierta ? idsHijos.join(" ") : undefined}
              className="mt-1 inline-flex min-h-11 items-center gap-1 text-xs text-secundario underline underline-offset-2 sm:min-h-6"
            >
              {abierta ? <ChevronDown aria-hidden="true" size={14} /> : <ChevronRight aria-hidden="true" size={14} />}
              {cuantos}{abierta ? "" : ` · ver ${aps.length === 1 ? "el AP" : `los ${aps.length}`}`}
            </button>
          )}
          {incidente && aps.length === 0 && <span className="block text-xs text-secundario">{cuantos}</span>}
        </th>
        <td className="numero whitespace-nowrap px-2 py-2 font-semibold">{textoClientes(v)}</td>
        <td className="px-2 py-2">
          <span className="font-medium">{ETIQUETA_TIPO[v.tipo] ?? v.tipo ?? "sin dato"}</span>
          {v.motivo?.texto && <span className="block text-xs text-secundario">{v.motivo.texto}</span>}
          <span className="block text-xs text-secundario">{causa ? `Clasificada: ${causa}` : "Sin clasificar"}</span>
        </td>
        <td className="px-2 py-2">
          {estado ? <Etiqueta tono={estado.tono} icono={estado.Icono}>{textoEstado(v)}</Etiqueta> : <Etiqueta>sin dato</Etiqueta>}
        </td>
      </tr>
      {abierta && aps.map((a, i) => (
        <tr key={a.eventoId ?? a.mac ?? i} id={idsHijos[i]} className="bg-fondo text-secundario">
          <td className={`w-11 border-l-4 p-0 ${BORDE[v.gravedad] ?? BORDE.info}`}>
            {a.eventoId && <Casilla id={a.eventoId} nombre={a.nombre ?? a.mac} marcada={idsElegidos.includes(a.eventoId)} alternar={alternar} />}
          </td>
          <td colSpan={6} className="px-2 py-1 pl-6">
            {a.eventoId
              ? <Link to={`/alarmas/${encodeURIComponent(a.eventoId)}`} className="font-medium text-texto underline underline-offset-2">{a.nombre ?? a.mac}</Link>
              : <span className="font-medium text-texto">{a.nombre ?? a.mac}</span>}
            {a.nombre && <span className="numero ml-2 text-xs">{a.mac}</span>}
            <span className="numero ml-3">{textoClientesAp(v, a)}</span>
          </td>
        </tr>
      ))}
    </tbody>
  );
}

// Cantidad de cada atajo que no está prendido: la lista con ese atajo sumado, página 1 (solo `total`). Como mucho 4 pedidos
// por cambio de filtros; los prendidos usan el total de la lista que ya se muestra.
function useCantidades(clave, ahora) {
  const [estado, setEstado] = useState({ clave: null, cantidades: {} });
  useEffect(() => {
    const atajos = atajosDeUrl(clave, ahora);
    const filtros = { ...filtrosDeUrl(clave), pagina: 1 };
    const pedir = ATAJOS.filter((a) => !a.sinCantidad && !atajos.has(a.clave));
    const control = new AbortController();
    Promise.allSettled(pedir.map((a) => pedirJson(`/api/alarmas?${paramsDeAtajos(new Set([...atajos, a.clave]), filtros, ahora)}`, control.signal))).then((r) => {
      if (control.signal.aborted) return;
      const cantidades = {};
      r.forEach((x, i) => { if (x.status === "fulfilled" && Number.isFinite(x.value?.total)) cantidades[pedir[i].clave] = x.value.total; });
      setEstado({ clave, cantidades });
    });
    return () => control.abort();
  }, [clave, ahora]);
  return estado.clave === clave ? estado.cantidades : {};
}

export default function Alarmas() {
  const [params, setParams] = useSearchParams();
  const navegar = useNavigate();
  const idMotivo = useId();
  const idMas = useId();
  const { ronda } = useOutletContext() ?? {};
  const redes = useMemo(() => opcionesFiltro(ronda?.grilla?.filas).redes, [ronda?.grilla?.filas]);
  const busqueda = params.toString();
  // «Hoy» cuenta desde la medianoche: pasada la medianoche se renueva solo, sin recargar la página.
  const [ahora, setAhora] = useState(() => Date.now());
  useEffect(() => {
    const t = setTimeout(() => setAhora(Date.now()), msHastaMedianoche(ahora) + 1000);
    return () => clearTimeout(t);
  }, [ahora]);
  const atajos = useMemo(() => atajosDeUrl(busqueda, ahora), [busqueda, ahora]);
  const filtros = useMemo(() => filtrosDeUrl(busqueda), [busqueda]);
  const pagina = Math.max(1, Number.parseInt(filtros.pagina, 10) || 1);
  const claveFiltros = queryPagina(atajos, { ...filtros, pagina: 1 });
  const { datos, error, cargando, reintentar } = useApi(`/api/alarmas?${paramsDeAtajos(atajos, filtros, ahora)}`);
  const cantidades = useCantidades(claveFiltros, ahora);

  // Se muestran las últimas filas buenas mientras llega la página nueva.
  const [previas, setPrevias] = useState(null);
  useEffect(() => { if (datos) setPrevias(datos); }, [datos]);
  const vista = datos ?? previas;

  // La selección sigue a través de las páginas mientras los filtros no cambien.
  const [seleccion, setSeleccion] = useState({ clave: claveFiltros, ids: [] });
  const ids = seleccion.clave === claveFiltros ? seleccion.ids : [];
  const alternar = (id) => setSeleccion({ clave: claveFiltros, ids: alternarId(ids, id) });
  const motivo = motivoComparar(ids.length);

  const [abiertas, setAbiertas] = useState(() => new Set());
  const alternarAbierta = (id) => setAbiertas((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const [masFiltros, setMasFiltros] = useState(() => cuantosForm(filtros) > 0);

  const irA = (nuevosAtajos, nuevos) => setParams(new URLSearchParams(queryPagina(nuevosAtajos, nuevos)));
  const alternarAtajo = (clave) => {
    const n = new Set(atajos);
    if (n.has(clave)) n.delete(clave); else n.add(clave);
    irA(n, { ...filtros, pagina: 1 });
  };
  const paginas = paginasDe(vista?.total);
  const hayMas = paginas ? pagina < paginas : (vista?.filas.length ?? 0) >= POR_PAGINA;
  const filas = useMemo(() => vista?.filas ?? [], [vista]);
  const hayFiltros = atajos.size > 0 || cuantosForm(filtros) > 0 || Boolean(filtros.q);
  const enForm = cuantosForm(filtros);

  return (
    <section>
      <h1 className="text-xl font-semibold">Alarmas</h1>

      <div role="group" aria-label="Atajos de filtro" className="mt-3 flex flex-wrap items-center gap-2">
        {ATAJOS.map((a) => {
          const prendido = atajos.has(a.clave);
          const n = a.sinCantidad ? null : prendido ? vista?.total : cantidades[a.clave];
          return (
            <button key={a.clave} type="button" aria-pressed={prendido} onClick={() => alternarAtajo(a.clave)} className={prendido ? CHIP_PRENDIDO : CHIP_APAGADO}>
              {a.etiqueta}
              {Number.isFinite(n) && <span className="numero opacity-75">{n}</span>}
            </button>
          );
        })}
        {filtros.red ? (
          <button type="button" onClick={() => irA(atajos, { ...filtros, red: "", pagina: 1 })} className={CHIP_PRENDIDO} aria-label={`Quitar el filtro de red ${filtros.red}`}>
            Red: {filtros.red}<X aria-hidden="true" size={14} />
          </button>
        ) : (
          <SelectorRed redes={redes} elegir={(r) => irA(atajos, { ...filtros, red: r, pagina: 1 })} abrirMasFiltros={() => setMasFiltros(true)} />
        )}
        <button
          type="button" aria-expanded={masFiltros} aria-controls={masFiltros ? idMas : undefined} onClick={() => setMasFiltros((m) => !m)}
          className="ml-auto inline-flex min-h-11 items-center gap-1 text-sm text-acento underline-offset-2 hover:underline sm:min-h-8"
        >
          Más filtros{enForm > 0 && ` (${enForm})`}
          <ChevronDown aria-hidden="true" size={14} className={masFiltros ? "rotate-180" : ""} />
        </button>
      </div>

      {masFiltros && (
        <Filtros
          key={claveFiltros} id={idMas} filtros={filtros}
          aplicar={(f) => irA(atajos, { ...f, q: filtros.q, pagina: 1 })}
          limpiar={() => irA(atajos, { q: filtros.q })}
        />
      )}
      <Buscador key={`q-${filtros.q}`} inicial={filtros.q} buscar={(q) => irA(atajos, { ...filtros, q, pagina: 1 })} />

      {error && (
        <div role="alert" className="mt-4 rounded border border-critico bg-tarjeta p-4">
          <p className="flex items-center gap-2 font-medium text-critico-texto"><AlertOctagon aria-hidden="true" size={18} />No se pudo cargar: {error.message}</p>
          <button type="button" onClick={reintentar} className={`mt-3 ${BOTON}`}>Reintentar</button>
        </div>
      )}

      {!error && !vista && <p role="status" className="mt-4 flex items-center gap-2 text-secundario"><Loader2 aria-hidden="true" size={16} className="animate-spin" />Cargando</p>}

      {!error && vista && (
        <>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
            <p role="status" className="text-sm text-secundario">
              {textoTotal(vista.total, vista.filas.length, pagina)}
              {hayFiltros && " con estos filtros"}
              {cargando && <Loader2 aria-label="Actualizando" size={14} className="ml-2 inline animate-spin" />}
            </p>
            <div className="flex items-center gap-2">
              {ids.length > 0 && <span className="text-sm">{ids.length} elegidas</span>}
              {ids.length > 0 && <button type="button" className={BOTON} onClick={() => setSeleccion({ clave: claveFiltros, ids: [] })}>Quitar</button>}
              <button
                type="button"
                disabled={motivo !== null}
                aria-describedby={idMotivo}
                onClick={() => navegar(urlComparar(ids))}
                className={`${BOTON} inline-flex items-center gap-1 bg-texto font-semibold text-fondo disabled:opacity-50`}
              >
                <GitCompare aria-hidden="true" size={16} />Comparar ({ids.length})
              </button>
            </div>
          </div>
          <p id={idMotivo} className="mt-1 text-right text-xs text-secundario">{motivo ?? ""}</p>

          {filas.length === 0 ? (
            <p className="mt-4 rounded border border-borde bg-tarjeta p-4 text-secundario">
              {hayFiltros ? "Ninguna alarma coincide con estos filtros." : "Todavía no hay alarmas guardadas."}
            </p>
          ) : (
            <div className={`mt-2 overflow-x-auto rounded border border-borde bg-tarjeta ${cargando ? "opacity-60" : ""}`} aria-busy={cargando}>
              <table className="w-full min-w-[56rem] border-collapse text-sm">
                <caption className="solo-lector">Alarmas por torre o por AP, la más reciente primero. Las de torre se despliegan con sus AP.</caption>
                <thead>
                  <tr className="text-left text-xs uppercase tracking-wide text-secundario">
                    <th scope="col" className="px-0 py-1 font-normal"><span className="solo-lector">Elegir</span></th>
                    {["Gravedad", "Cuándo", "Dónde", "Clientes", "Tipo y motivo", "Estado"].map((c) => <th key={c} scope="col" className="px-2 py-1 font-normal">{c}</th>)}
                  </tr>
                </thead>
                {filas.map((v) => (
                  <Grupo key={v.id} v={v} idsElegidos={ids} alternar={alternar} abierta={abiertas.has(v.id)} alternarAbierta={() => alternarAbierta(v.id)} />
                ))}
              </table>
            </div>
          )}

          {(pagina > 1 || hayMas) && (
            <nav aria-label="Páginas" className="mt-3 flex items-center justify-between gap-2">
              <button type="button" disabled={pagina <= 1} onClick={() => irA(atajos, { ...filtros, pagina: pagina - 1 })} className={`${BOTON} disabled:opacity-50`}>Anterior</button>
              <span className="numero text-sm text-secundario">Página {pagina}{paginas ? ` de ${paginas}` : ""}</span>
              <button type="button" disabled={!hayMas} onClick={() => irA(atajos, { ...filtros, pagina: pagina + 1 })} className={`${BOTON} disabled:opacity-50`}>Siguiente</button>
            </nav>
          )}
        </>
      )}
    </section>
  );
}
