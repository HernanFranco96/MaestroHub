import { useEffect, useMemo, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { Loader2, RefreshCw } from "lucide-react";
import CargaApi from "../componentes/CargaApi.jsx";
import GraficoSerie from "../componentes/GraficoSerie.jsx";
import ListaEventosAp from "../componentes/ListaEventosAp.jsx";
import SelectorRango from "../componentes/SelectorRango.jsx";
import { useApi } from "../hooks/useApi.js";
import {
  PERIODO_CLIENTES_MS, PERIODO_METRICAS_MS, eventosAMarcas, estadoActual, identidadVista, normalizarRango, periodoEfectivo,
  puntosSerie, queryRango, textoPeriodo,
} from "../utils/ap.js";
import { formatearAntiguedad } from "../utils/formato.js";

const SYNC = "ap";
const CLIENTES = [{ clave: "valores", nombre: "Clientes en línea" }, { clave: "offline", nombre: "Clientes fuera de línea" }];
const METRICAS = [
  { id: "cpu", titulo: "CPU", unidad: "%", series: [{ clave: "cpu", nombre: "CPU" }] },
  { id: "tput", titulo: "Throughput", unidad: "kbps", series: [{ clave: "dlTPut", nombre: "Bajada" }, { clave: "ulTPut", nombre: "Subida" }] },
  { id: "util", titulo: "Utilización de trama de bajada", unidad: "%", decimales: true, series: [{ clave: "frameDl", nombre: "Utilización" }] },
  { id: "retrans", titulo: "Retransmisión de bajada", unidad: "%", decimales: true, series: [{ clave: "retransDl", nombre: "Retransmisión" }] },
];

function ErrorPedido({ api, rango, alCambiar }) {
  if (api.error?.tipo === "no_encontrado") {
    return (
      <section>
        <h1 className="text-xl font-semibold">AP no conocido</h1>
        <p className="mt-2 text-secundario">Ese AP no está entre los que conoce la herramienta. Puede que la dirección esté mal escrita.</p>
        <Link to="/" className="mt-3 inline-block underline underline-offset-2">Volver a Ahora</Link>
      </section>
    );
  }
  const selector = <div className="mt-3"><SelectorRango valor={rango} alCambiar={alCambiar} /></div>;
  if (api.error?.status === 400) {
    return (
      <div role="alert" className="rounded border border-critico bg-tarjeta p-4">
        <p className="font-medium text-critico-texto">El servidor no aceptó el rango o la dirección pedida.</p>
        {selector}
      </div>
    );
  }
  return <><CargaApi {...api} queEs="AP" />{api.error && selector}</>;
}

// Historia de un AP: clientes con eventos marcados y gráficos de métricas sincronizados.
export default function Ap() {
  const { mac } = useParams();
  const [params, setParams] = useSearchParams();
  const rango = normalizarRango(params.get("rango"));
  const [ancla, setAncla] = useState(() => Date.now());
  const [reloj, setReloj] = useState(() => Date.now());
  // Al cambiar de rango useApi no devuelve datos: se conservan los últimos de este AP mientras carga.
  const [previos, setPrevios] = useState(null);
  const api = useApi(`/api/ap/${encodeURIComponent(mac)}${queryRango(rango, ancla)}`);
  if (api.datos && previos?.datos !== api.datos) setPrevios({ mac, datos: api.datos });
  const d = api.datos ?? (!api.error && previos?.mac === mac ? previos.datos : null);
  useEffect(() => {
    const t = setInterval(() => setReloj(Date.now()), 15000);
    return () => clearInterval(t);
  }, []);
  // El rango pedido se ancla al momento de elegirlo o de actualizar; si no, la URL cambiaría en cada render.
  const cambiar = (r) => {
    setAncla(Date.now());
    setParams({ rango: r }, { replace: true });
  };

  const vistas = useMemo(() => {
    if (!d) return null;
    const pc = periodoEfectivo(PERIODO_CLIENTES_MS, d.clientes.ts, d.reducido);
    const pm = periodoEfectivo(PERIODO_METRICAS_MS, d.metricas.ts, d.reducido);
    const serie = (m) => Object.fromEntries(m.series.map((s) => [s.clave, d.metricas.series?.[s.clave] ?? []]));
    return {
      clientes: puntosSerie(d.clientes.ts, { valores: d.clientes.valores, offline: d.clientes.offline }, pc),
      metricas: Object.fromEntries(METRICAS.map((m) => [m.id, puntosSerie(d.metricas.ts, serie(m), pm)])),
      marcas: eventosAMarcas(d.eventos, d.rango),
      textoClientes: textoPeriodo(pc, d.reducido),
      textoMetricas: textoPeriodo(pm, d.reducido),
    };
  }, [d]);

  if (!d) return <ErrorPedido api={api} rango={rango} alCambiar={cambiar} />;
  const estado = estadoActual(d.ultimo, reloj);
  const ayudaReducido = d.reducido ? ` Datos reducidos a ${Math.max(d.clientes.ts.length, d.metricas.ts.length)} puntos.` : "";

  return (
    <div aria-busy={api.cargando}>
      <h1 className="text-xl font-semibold">{d.identidad.nombre ?? d.identidad.mac}</h1>
      <p className="mt-1 text-sm text-secundario">
        Estado actual: <b className="text-texto">{estado.texto}</b>
        {estado.edadS !== null && ` (última muestra hace ${formatearAntiguedad(estado.edadS)})`}
      </p>
      <dl className="mt-3 grid grid-cols-2 gap-2 md:grid-cols-4">
        {identidadVista(d.identidad).map(([k, v]) => (
          <div key={k} className="rounded border border-borde bg-tarjeta px-3 py-2"><dt className="text-sm text-secundario">{k}</dt><dd className="numero break-all">{v}</dd></div>
        ))}
      </dl>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <SelectorRango valor={rango} alCambiar={cambiar} />
        <button type="button" onClick={() => setAncla(Date.now())} className="inline-flex min-h-11 items-center gap-1.5 rounded border border-borde px-3 text-sm hover:bg-tarjeta sm:min-h-9">
          <RefreshCw aria-hidden="true" size={16} />Actualizar
        </button>
        {api.cargando && <p role="status" className="flex items-center gap-2 text-sm text-secundario"><Loader2 aria-hidden="true" size={16} className="animate-spin" />Cargando el rango nuevo; se ven los datos anteriores</p>}
      </div>
      <p className="mt-2 text-sm text-secundario">CPU y throughput se actualizan cada 5 minutos. Los cortes en la línea son tramos sin datos.{ayudaReducido}</p>

      <GraficoSerie id="clientes" titulo="Clientes" unidad="clientes" series={CLIENTES} filas={vistas.clientes} rango={d.rango} marcas={vistas.marcas} syncId={SYNC}
        ayuda={`${vistas.textoClientes} Las marcas ▲ E1, E2... son los eventos del AP; coinciden en el tiempo con lo que se ve, no lo explican.`} />
      {METRICAS.map((m) => (
        <GraficoSerie key={m.id} id={m.id} titulo={m.titulo} unidad={m.unidad} decimales={m.decimales} series={m.series} filas={vistas.metricas[m.id]}
          rango={d.rango} marcas={vistas.marcas} syncId={SYNC} ayuda={vistas.textoMetricas} />
      ))}
      <ListaEventosAp marcas={vistas.marcas} />
    </div>
  );
}
