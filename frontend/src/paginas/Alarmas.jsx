import { useEffect, useId, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { AlertOctagon, CheckCircle2, GitCompare, Loader2, OctagonAlert, TriangleAlert } from "lucide-react";
import Etiqueta from "../componentes/Etiqueta.jsx";
import { useApi } from "../hooks/useApi.js";
import { CAUSAS, etiquetaCausa } from "../utils/alarma.js";
import {
  CLAVES_FILTRO, POR_PAGINA, alternarId, filtrosActivos, motivoComparar, paginasDe, queryAlarmas, queryApi, textoTotal, urlComparar,
} from "../utils/alarmas.js";
import { CLASES, duracion, fechaLocal } from "../utils/evento.js";

const ESTADOS = {
  abierto: { tono: "critico", Icono: OctagonAlert, texto: "Abierta" },
  reconocido: { tono: "atencion", Icono: TriangleAlert, texto: "Reconocida" },
  cerrado: { tono: "normal", Icono: CheckCircle2, texto: "Cerrada" },
};
const CAMPO = "mt-1 block min-h-11 w-full rounded border border-borde bg-fondo px-2 text-sm sm:min-h-9";
const BOTON = "min-h-11 rounded border border-borde px-3 text-sm sm:min-h-9";

const leerFiltros = (params) => ({ ...Object.fromEntries(CLAVES_FILTRO.map((k) => [k, params.get(k) ?? ""])), pagina: params.get("pagina") ?? "" });

function Campo({ id, etiqueta, children }) {
  return (
    <div>
      <label htmlFor={id} className="text-sm text-secundario">{etiqueta}</label>
      {children}
    </div>
  );
}

// El borrador vive aquí; la URL manda: al cambiar los filtros de la URL el formulario se vuelve a montar (key).
function Filtros({ filtros, aplicar }) {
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
      onSubmit={(e) => { e.preventDefault(); aplicar(borrador); }}
      aria-label="Filtros de alarmas"
      className="mt-3 grid grid-cols-1 gap-3 rounded border border-borde bg-tarjeta p-3 sm:grid-cols-2 lg:grid-cols-4"
    >
      {texto("desde", "Desde", { type: "date" })}
      {texto("hasta", "Hasta", { type: "date" })}
      {texto("red", "Red")}
      {texto("torre", "Torre")}
      {texto("mac", "AP (MAC)", { placeholder: "AA:BB:CC:DD:EE:FF", maxLength: 17 })}
      {lista("clase", "Clase", Object.entries(CLASES))}
      {lista("causa", "Clasificación", CAUSAS.map((c) => [c.clave, c.etiqueta]))}
      {lista("estado", "Estado", Object.entries(ESTADOS).map(([v, e]) => [v, e.texto]))}
      <div className="flex items-end gap-2 sm:col-span-2 lg:col-span-4">
        <button type="submit" className={`${BOTON} bg-texto font-semibold text-fondo`}>Filtrar</button>
        <button type="button" className={BOTON} onClick={() => aplicar({})}>Limpiar</button>
      </div>
    </form>
  );
}

function Fila({ f, marcada, alternar }) {
  const estado = ESTADOS[f.estado];
  const causa = etiquetaCausa(f.causa);
  const nombre = f.nombre ?? f.mac;
  return (
    <tr className="border-t border-borde align-middle">
      <td className="w-11 p-0">
        <label className="grid min-h-11 min-w-11 cursor-pointer place-items-center">
          <input type="checkbox" checked={marcada} onChange={() => alternar(f.id)} aria-label={`Elegir ${nombre} para comparar`} className="size-5" />
        </label>
      </td>
      <td className="numero whitespace-nowrap px-2 py-1">{fechaLocal(f.inicioTs).slice(0, 16)}</td>
      <th scope="row" className="px-2 py-1 text-left font-normal">
        <Link to={`/alarmas/${encodeURIComponent(f.id)}`} className="font-medium underline underline-offset-2">{nombre}</Link>
        {f.nombre && <span className="numero block text-xs text-secundario">{f.mac}</span>}
      </th>
      <td className="px-2 py-1">{f.torre ?? "sin dato"}<span className="block text-xs text-secundario">{f.red ?? "sin dato"}</span></td>
      <td className="whitespace-nowrap px-2 py-1">{CLASES[f.clase] ?? "sin dato"}</td>
      <td className="numero whitespace-nowrap px-2 py-1 text-right">{f.clientesAntes ?? "?"} → {f.clientesMin ?? "?"}</td>
      <td className="numero whitespace-nowrap px-2 py-1">{duracion(f.inicioTs, f.finTs)}</td>
      <td className="whitespace-nowrap px-2 py-1">{causa ?? <span className="text-secundario">Sin clasificar</span>}</td>
      <td className="px-2 py-1">
        {estado ? <Etiqueta tono={estado.tono} icono={estado.Icono}>{estado.texto}</Etiqueta> : <Etiqueta>sin dato</Etiqueta>}
      </td>
    </tr>
  );
}

export default function Alarmas() {
  const [params, setParams] = useSearchParams();
  const navegar = useNavigate();
  const idMotivo = useId();
  const filtros = leerFiltros(params);
  const pagina = Math.max(1, Number.parseInt(filtros.pagina, 10) || 1);
  const claveFiltros = queryAlarmas({ ...filtros, pagina: 1 });
  const { datos, error, cargando, reintentar } = useApi(`/api/alarmas${queryApi(filtros)}`);

  // Se muestran las últimas filas buenas mientras llega la página nueva.
  const [previas, setPrevias] = useState(null);
  useEffect(() => { if (datos) setPrevias(datos); }, [datos]);
  const vista = datos ?? previas;

  // La selección sigue a través de las páginas mientras los filtros no cambien.
  const [seleccion, setSeleccion] = useState({ clave: claveFiltros, ids: [] });
  const ids = seleccion.clave === claveFiltros ? seleccion.ids : [];
  const alternar = (id) => setSeleccion({ clave: claveFiltros, ids: alternarId(ids, id) });
  const motivo = motivoComparar(ids.length);

  const irA = (nuevos) => setParams(new URLSearchParams(queryAlarmas(nuevos)));
  const aplicar = (f) => irA({ ...f, pagina: 1 });
  const paginas = paginasDe(vista?.total);
  const hayMas = paginas ? pagina < paginas : (vista?.filas.length ?? 0) >= POR_PAGINA;
  const filas = useMemo(() => vista?.filas ?? [], [vista]);

  return (
    <section>
      <h1 className="text-xl font-semibold">Alarmas</h1>
      <Filtros key={claveFiltros} filtros={filtros} aplicar={aplicar} />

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
              {filtrosActivos(filtros) > 0 && " con estos filtros"}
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
              {filtrosActivos(filtros) > 0 ? "Ninguna alarma coincide con estos filtros." : "Todavía no hay alarmas guardadas."}
            </p>
          ) : (
            <div className={`mt-2 overflow-x-auto rounded border border-borde bg-tarjeta ${cargando ? "opacity-60" : ""}`} aria-busy={cargando}>
              <table className="w-full min-w-[56rem] border-collapse text-sm">
                <caption className="solo-lector">Alarmas guardadas, la más reciente primero</caption>
                <thead>
                  <tr className="text-left text-secundario">
                    <th scope="col" className="px-0 py-1 font-normal"><span className="solo-lector">Elegir</span></th>
                    {["Inicio", "AP", "Torre / red", "Clase"].map((c) => <th key={c} scope="col" className="px-2 py-1 font-normal">{c}</th>)}
                    <th scope="col" className="px-2 py-1 text-right font-normal">Clientes</th>
                    {["Duración", "Clasificación", "Estado"].map((c) => <th key={c} scope="col" className="px-2 py-1 font-normal">{c}</th>)}
                  </tr>
                </thead>
                <tbody>{filas.map((f) => <Fila key={f.id} f={f} marcada={ids.includes(f.id)} alternar={alternar} />)}</tbody>
              </table>
            </div>
          )}

          {(pagina > 1 || hayMas) && (
            <nav aria-label="Páginas" className="mt-3 flex items-center justify-between gap-2">
              <button type="button" disabled={pagina <= 1} onClick={() => irA({ ...filtros, pagina: pagina - 1 })} className={`${BOTON} disabled:opacity-50`}>Anterior</button>
              <span className="numero text-sm text-secundario">Página {pagina}{paginas ? ` de ${paginas}` : ""}</span>
              <button type="button" disabled={!hayMas} onClick={() => irA({ ...filtros, pagina: pagina + 1 })} className={`${BOTON} disabled:opacity-50`}>Siguiente</button>
            </nav>
          )}
        </>
      )}
    </section>
  );
}
