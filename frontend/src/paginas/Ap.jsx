import { useEffect, useMemo, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { CheckCircle2, HelpCircle, Loader2, RefreshCw, Siren } from "lucide-react";
import AvisoListaNegra from "../componentes/AvisoListaNegra.jsx";
import Ayuda from "../componentes/Ayuda.jsx";
import CargaApi from "../componentes/CargaApi.jsx";
import Etiqueta from "../componentes/Etiqueta.jsx";
import FilaMetrica from "../componentes/FilaMetrica.jsx";
import GraficoArea from "../componentes/GraficoArea.jsx";
import ListaEventosAp from "../componentes/ListaEventosAp.jsx";
import SelectorRango from "../componentes/SelectorRango.jsx";
import TablaSerie from "../componentes/TablaSerie.jsx";
import { useApi } from "../hooks/useApi.js";
import {
  PERIODO_CLIENTES_MS, PERIODO_METRICAS_MS, eventosAMarcas, estadoActual, identidadVista, normalizarRango, periodoEfectivo,
  puntosSerie, queryRango, textoPeriodo,
} from "../utils/ap.js";
import { formatearAntiguedad } from "../utils/formato.js";
import { METRICAS_AP, formatoValor, resumenMetrica, valorActual } from "../utils/metricas.js";

const SYNC = "ap";
const SERIES_CLIENTES = [
  { clave: "valores", nombre: "En línea", color: "var(--color-m-clientes)" },
  { clave: "offline", nombre: "Fuera de línea", color: "var(--color-sin-datos)", trazo: "5 3" },
];
const COLUMNAS_CLIENTES = SERIES_CLIENTES.map(({ clave, nombre }) => ({ clave, nombre }));
const hora = (ts) => new Date(ts).toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit" });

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
      <div role="alert" className="rounded-xl border border-critico bg-tarjeta p-4">
        <p className="font-medium text-critico-texto">El servidor no aceptó el rango o la dirección pedida.</p>
        {selector}
      </div>
    );
  }
  return <><CargaApi {...api} queEs="AP" />{api.error && selector}</>;
}

// Etiqueta de estado de la cabecera: lo que se ve ahora (última muestra real), con ícono y texto.
function EstadoAp({ estado, ultimo, marcas }) {
  const abierta = marcas.findLast((m) => m.finTs == null);
  if (estado.texto === "sin datos") return <Etiqueta icono={HelpCircle}>Sin datos</Etiqueta>;
  if (estado.texto === "Sin contacto") return <Etiqueta tono="critico" icono={Siren}>{abierta ? `Sin contacto desde ${hora(abierta.inicioTs)}` : "Sin contacto"}</Etiqueta>;
  const n = ultimo?.clientes;
  if (n === 0) return <Etiqueta tono="critico" icono={Siren}>{abierta ? `Sin clientes desde ${hora(abierta.inicioTs)}` : "Sin clientes"}</Etiqueta>;
  return <Etiqueta tono="normal" icono={CheckCircle2}>Normal{Number.isFinite(n) ? ` · ${n} cliente${n === 1 ? "" : "s"}` : ""}</Etiqueta>;
}

// Historia de un AP: cabecera, clientes con las alarmas como franjas y una fila fina por métrica, todo con cursor sincronizado.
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
    const series = d.metricas.series ?? {};
    const filasMetrica = (m) => puntosSerie(d.metricas.ts, Object.fromEntries(m.series.map((c) => [c, series[c] ?? []])), pm);
    return {
      clientes: puntosSerie(d.clientes.ts, { valores: d.clientes.valores, offline: d.clientes.offline }, pc),
      metricas: METRICAS_AP.map((m) => {
        const { texto, fuera } = resumenMetrica(m, series);
        return { metrica: m, filas: filasMetrica(m), actual: texto, fuera };
      }),
      frecuencia: valorActual(series.rfFreq),
      marcas: eventosAMarcas(d.eventos, d.rango),
      textoClientes: textoPeriodo(pc, d.reducido),
      textoMetricas: textoPeriodo(pm, d.reducido),
    };
  }, [d]);

  if (!d) return <ErrorPedido api={api} rango={rango} alCambiar={cambiar} />;
  const estado = estadoActual(d.ultimo, reloj);
  const nombre = d.identidad.nombre ?? d.identidad.mac;
  const datos = identidadVista(d.identidad).filter(([k]) => k !== "Nombre");
  if (vistas.frecuencia !== null) datos.splice(4, 0, ["Frecuencia", `${vistas.frecuencia} MHz`]);
  const ayudaReducido = d.reducido ? ` Datos reducidos a ${Math.max(d.clientes.ts.length, d.metricas.ts.length)} puntos.` : "";

  return (
    <div aria-busy={api.cargando} className="space-y-4">
      <header className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <h1 className="break-all text-xl font-semibold">{nombre}</h1>
            <EstadoAp estado={estado} ultimo={d.ultimo} marcas={vistas.marcas} />
          </div>
          <p className="mt-1 text-sm text-secundario">
            {datos.map(([k, v], i) => <span key={k}>{i > 0 && " · "}<span className="numero break-all" title={k}>{v}</span></span>)}
            {estado.edadS !== null && <span> · última muestra hace {formatearAntiguedad(estado.edadS)}</span>}
          </p>
          {d.listaNegra === true && <AvisoListaNegra />}
        </div>
        <div className="flex items-center gap-2">
          <SelectorRango valor={rango} alCambiar={cambiar} />
          <button type="button" onClick={() => setAncla(Date.now())} className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-borde bg-tarjeta px-3 text-sm hover:bg-fondo sm:min-h-9">
            <RefreshCw aria-hidden="true" size={16} />Actualizar
          </button>
        </div>
      </header>
      {api.cargando && <p role="status" className="flex items-center gap-2 text-sm text-secundario"><Loader2 aria-hidden="true" size={16} className="animate-spin" />Cargando el rango nuevo; se ven los datos anteriores</p>}

      <section aria-labelledby="titulo-clientes" className="rounded-xl border border-borde bg-tarjeta p-4">
        <h2 id="titulo-clientes" className="mb-2 flex items-center gap-1 text-base font-semibold">
          Clientes
          <Ayuda texto={`${vistas.textoClientes} Las franjas rojas son alarmas del AP (E1, E2...): coinciden en el tiempo con lo que se ve, no lo explican. Los cortes en la línea son tramos sin datos.${ayudaReducido}`} />
        </h2>
        <GraficoArea filas={vistas.clientes} series={SERIES_CLIENTES} rango={d.rango} marcas={vistas.marcas} syncId={SYNC} titulo="clientes" unidad="clientes" />
      </section>

      <section aria-labelledby="titulo-metricas" className="rounded-xl border border-borde bg-tarjeta p-4">
        <h2 id="titulo-metricas" className="mb-1 flex items-center gap-1 text-base font-semibold">
          Métricas
          <Ayuda texto={`${vistas.textoMetricas} El valor de la derecha es el último dato; se resalta si se aleja de lo habitual de este AP en el rango. Al pasar el cursor, todas marcan el mismo instante.`} />
        </h2>
        {vistas.metricas.map(({ metrica, filas, actual, fuera }) => (
          <FilaMetrica key={metrica.id} metrica={metrica} filas={filas} rango={d.rango} marcas={vistas.marcas} syncId={SYNC} actual={actual} fuera={fuera} />
        ))}
      </section>

      <ListaEventosAp marcas={vistas.marcas} />

      <section aria-label="Datos en tabla" className="rounded-xl border border-borde bg-tarjeta px-4 py-2">
        <TablaSerie titulo="Ver clientes en tabla" filas={vistas.clientes} columnas={COLUMNAS_CLIENTES} />
        {vistas.metricas.map(({ metrica, filas }) => (
          <TablaSerie key={metrica.id} titulo={`Ver ${metrica.nombre.toLowerCase()} en tabla (${metrica.unidad})`} filas={filas}
            columnas={metrica.series.map((clave, i) => ({ clave, nombre: metrica.nombres?.[i] ?? metrica.nombre, formato: (v) => (v === null ? "sin dato" : formatoValor(clave, v)) }))} />
        ))}
      </section>
    </div>
  );
}
