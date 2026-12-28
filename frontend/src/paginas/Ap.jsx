import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { ListFilter, Loader2, RefreshCw } from "lucide-react";
import AvisoActualizacion from "../componentes/AvisoActualizacion.jsx";
import AvisoListaNegra from "../componentes/AvisoListaNegra.jsx";
import BotonPedido, { ErrorArmarPedido } from "../componentes/BotonPedido.jsx";
import Ayuda from "../componentes/Ayuda.jsx";
import CargaApi from "../componentes/CargaApi.jsx";
import DialogoPedido from "../componentes/DialogoPedido.jsx";
import EstadoApNoc from "../componentes/EstadoApNoc.jsx";
import FilaMetrica from "../componentes/FilaMetrica.jsx";
import GraficoArea from "../componentes/GraficoArea.jsx";
import ListaEventosAp from "../componentes/ListaEventosAp.jsx";
import Migas from "../componentes/Migas.jsx";
import SelectorRango from "../componentes/SelectorRango.jsx";
import TablaSerie from "../componentes/TablaSerie.jsx";
import { pedirJson, useApi } from "../hooks/useApi.js";
import { useTitulo } from "../hooks/useTitulo.js";
import { usePedido } from "../hooks/usePedido.js";
import {
  PERIODO_CLIENTES_MS, PERIODO_METRICAS_MS, eventosAMarcas, estadoActual, identidadVista, normalizarRango, periodoEfectivo,
  puntosSerie, queryRango, textoPeriodo,
} from "../utils/ap.js";
import { estadoCabeceraAp, resumenCabeceraAp } from "../utils/aps.js";
import { formatearAntiguedad } from "../utils/formato.js";
import { METRICAS_AP, formatoValor, resumenMetrica, valorActual } from "../utils/metricas.js";
import { rangoPeriodo } from "../utils/periodo.js";
import { cargarAlarmasPedido, enlaceAlarmas, fechaCorta, miles, textoMotivo } from "../utils/resumenReportes.js";

const SYNC = "ap";
const REFRESCO_APS_MS = 60000;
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
        <h1 className="text-2xl font-semibold tracking-tight">AP no conocido</h1>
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

// Alarmas agrupadas del AP en los últimos 7 días (todas las páginas, sin prolongadas) para la cabecera.
function useAlarmasSemana(mac, rango) {
  const [estado, setEstado] = useState({ clave: null, alarmas: null, error: null });
  const [intento, setIntento] = useState(0);
  // El reintento recarga sin tirar lo ya mostrado: la clave de vigencia no lleva el intento.
  const clave = `${mac}|${rango.desde}`;
  useEffect(() => {
    const c = new AbortController();
    cargarAlarmasPedido({ mac, desde: rango.desde, hasta: rango.hasta }, pedirJson, c.signal).then(
      (alarmas) => setEstado({ clave, alarmas, error: null }),
      (error) => { if (error?.name !== "AbortError") setEstado({ clave, alarmas: null, error }); },
    );
    return () => c.abort();
  }, [clave, intento, mac, rango.desde, rango.hasta]);
  const vigente = estado.clave === clave;
  return { alarmas: vigente ? estado.alarmas : null, error: vigente ? estado.error : null, reintentar: () => setIntento((n) => n + 1) };
}

function Dato({ titulo, children }) {
  return (
    <div className="tarjeta min-w-0 px-4 py-3">
      <dt className="text-sm text-secundario">{titulo}</dt>
      <dd className="text-lg font-semibold">{children}</dd>
    </div>
  );
}

// Botón del pedido a campo de los últimos 7 días, con su cuadro y su error.
function PedidoAp({ mac, nombre, identidad, rango }) {
  const aps = useMemo(() => [{ ...identidad, mac: identidad.mac ?? mac }], [identidad, mac]);
  const { pedido, ocupado, cerrar, deAp } = usePedido({ rango, red: "", aps });
  return (
    <>
      <BotonPedido nombre={nombre} ocupado={ocupado(`ap:${aps[0].mac}`)} onClick={() => deAp({ mac: aps[0].mac, nombre, torre: identidad.torre ?? null })} />
      <ErrorArmarPedido pedido={pedido} cerrar={cerrar} className="order-last w-full" />
      {pedido?.texto && <DialogoPedido texto={pedido.texto} aviso={pedido.aviso} alCerrar={cerrar} />}
    </>
  );
}

// Cifras de la ficha: clientes ahora, alarmas de los últimos 7 días, motivo más frecuente y última alarma.
function ResumenSemana({ mac, clientes, semana, rango }) {
  const r = semana.alarmas ? resumenCabeceraAp(semana.alarmas) : null;
  const gris = (t) => <span className="text-base font-normal text-secundario">{t}</span>;
  const pendiente = gris(semana.error ? "sin dato" : "cargando…");
  return (
    <section aria-label="Resumen de los últimos 7 días">
      <dl className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-4">
        <Dato titulo="Clientes ahora">{Number.isFinite(clientes) ? <span className="numero">{miles(clientes)}</span> : gris("sin dato")}</Dato>
        <Dato titulo="Alarmas en 7 días">
          {r ? <Link to={enlaceAlarmas({ mac, desde: rango.desde, hasta: rango.hasta })} className="numero underline underline-offset-2">{miles(r.alarmas)}</Link> : pendiente}
        </Dato>
        <Dato titulo="Motivo más frecuente">
          {r ? (r.motivo ? <>{textoMotivo(r.motivo)} <span className="numero text-sm font-normal text-secundario">({r.motivo.n} de {r.alarmas})</span></> : gris(r.alarmas ? "sin motivo probable" : "sin alarmas")) : pendiente}
        </Dato>
        <Dato titulo="Última alarma">
          {r ? (r.ultima ? <Link to={`/alarmas/${encodeURIComponent(r.ultima.id)}`} className="numero underline underline-offset-2">{fechaCorta(r.ultima.inicioTs)}</Link> : gris("ninguna en 7 días")) : pendiente}
        </Dato>
      </dl>
      {semana.error && (
        <div role="alert" className="mt-2 flex flex-wrap items-center gap-2 text-sm text-critico-texto">
          No se pudieron cargar las alarmas de los últimos 7 días: {semana.error.message}
          <button type="button" className="boton" onClick={semana.reintentar}>Reintentar</button>
        </div>
      )}
    </section>
  );
}

// Historia de un AP: cabecera, clientes con las alarmas como franjas y una fila fina por métrica, todo con cursor sincronizado.
export default function Ap() {
  const { mac } = useParams();
  const [params, setParams] = useSearchParams();
  const rango = normalizarRango(params.get("rango"));
  const [ancla, setAncla] = useState(() => Date.now());
  const [reloj, setReloj] = useState(() => Date.now());
  // Últimos 7 días de la cabecera y del pedido: días completos en hora local, como Reportes; el reloj se toma al entrar.
  const [inicio] = useState(() => Date.now());
  const semanaRango = useMemo(() => rangoPeriodo("7d", inicio), [inicio]);
  const semana = useAlarmasSemana(mac, semanaRango);
  // Estado y clientes de la cabecera: la misma fila que muestra la lista APs.
  const apsApi = useApi("/api/aps", { conservar: true });
  const { reintentar: recargarAps } = apsApi;
  // Al cambiar de rango useApi no devuelve datos: se conservan los últimos de este AP mientras carga.
  const [previos, setPrevios] = useState(null);
  const api = useApi(`/api/ap/${encodeURIComponent(mac)}${queryRango(rango, ancla)}`);
  if (api.datos && previos?.datos !== api.datos) setPrevios({ mac, datos: api.datos });
  const d = api.datos ?? (!api.error && previos?.mac === mac ? previos.datos : null);
  // Cada vez que la ficha trae datos nuevos, la cabecera (estado y clientes de /api/aps) se vuelve a pedir; useApi cancela el
  // pedido anterior, así que no se apilan.
  const vistosAps = useRef(null);
  useEffect(() => {
    if (!api.datos || vistosAps.current === api.datos) return;
    if (vistosAps.current !== null) recargarAps();
    vistosAps.current = api.datos;
  }, [api.datos, recargarAps]);
  useEffect(() => {
    const t = setInterval(() => setReloj(Date.now()), 15000);
    return () => clearInterval(t);
  }, []);
  // Estado y clientes de la cabecera se renuevan cada minuto, como la lista de APs; useApi conserva lo anterior mientras carga.
  useEffect(() => {
    const t = setInterval(() => { if (document.visibilityState === "visible") recargarAps(); }, REFRESCO_APS_MS);
    return () => clearInterval(t);
  }, [recargarAps]);
  // El rango pedido se ancla al momento de elegirlo o de actualizar; si no, la URL cambiaría en cada render.
  const cambiar = (r) => {
    setAncla(Date.now());
    setParams({ rango: r }, { replace: true });
  };

  // «Actualizar»: la ficha (que arrastra la cabecera) y las alarmas de 7 días.
  const { reintentar: recargarSemana } = semana;
  const actualizar = () => {
    setAncla(Date.now());
    recargarSemana();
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

  useTitulo(d ? d.identidad.nombre ?? d.identidad.mac : null);

  if (!d) return <ErrorPedido api={api} rango={rango} alCambiar={cambiar} />;
  const estado = estadoActual(d.ultimo, reloj);
  const cabecera = estadoCabeceraAp({ aps: apsApi.datos, mac, local: estado, clientesLocal: d.ultimo?.clientes });
  // Con alarma o sin contacto, desde cuándo: la alarma abierta del rango, si la hay.
  const abierta = vistas.marcas.findLast((m) => m.finTs == null);
  const desde = abierta && (cabecera.estado === "alarma" || cabecera.estado === "sin_contacto") ? `desde ${hora(abierta.inicioTs)}` : null;
  const nombre = d.identidad.nombre ?? d.identidad.mac;
  const datos = identidadVista(d.identidad).filter(([k]) => k !== "Nombre");
  if (vistas.frecuencia !== null) datos.splice(4, 0, ["Frecuencia", `${vistas.frecuencia} MHz`]);
  const ayudaReducido = d.reducido ? ` Datos reducidos a ${Math.max(d.clientes.ts.length, d.metricas.ts.length)} puntos.` : "";

  return (
    <div aria-busy={api.cargando} className="space-y-4">
      <Migas enlaces={[{ to: "/aps", texto: "APs" }, ...(d.identidad.torre ? [{ to: `/aps?torre=${encodeURIComponent(d.identidad.torre)}`, texto: d.identidad.torre }] : [])]} actual={nombre} />
      <header>
        <EstadoApNoc estado={cabecera.estado} detalle={desde} />
        <h1 className="mt-2 break-words text-2xl font-semibold tracking-tight">{nombre}</h1>
        <p className="mt-2 text-sm text-secundario">
          {datos.map(([k, v], i) => <span key={k}>{i > 0 && " · "}<span className="numero inline-block max-w-full break-words" title={k}>{v}</span></span>)}
          {estado.edadS !== null && <span> · última muestra hace {formatearAntiguedad(estado.edadS)}</span>}
        </p>
        {d.listaNegra === true && <AvisoListaNegra />}
        <AvisoActualizacion errorRecarga={apsApi.errorRecarga} actualizadoTs={apsApi.actualizadoTs} className="mt-1" />
      </header>
      <div className="barra-fija flex flex-wrap items-center gap-2">
        <SelectorRango valor={rango} alCambiar={cambiar} />
        <PedidoAp mac={mac} nombre={nombre} identidad={d.identidad} rango={semanaRango} />
        <Link to={`/alarmas?mac=${encodeURIComponent(d.identidad.mac ?? mac)}`} className="boton"><ListFilter aria-hidden="true" size={16} />Ver alarmas</Link>
        <button type="button" onClick={actualizar} className="boton"><RefreshCw aria-hidden="true" size={16} />Actualizar</button>
      </div>
      <ResumenSemana mac={mac} semana={semana} rango={semanaRango} clientes={cabecera.clientes} />
      {api.cargando && <p role="status" className="flex items-center gap-2 text-sm text-secundario"><Loader2 aria-hidden="true" size={16} className="animate-spin" />Cargando el rango nuevo; se ven los datos anteriores</p>}

      <section aria-labelledby="titulo-clientes" className="tarjeta p-4">
        <h2 id="titulo-clientes" className="mb-2 flex items-center gap-1 text-base font-semibold">
          Clientes
          <Ayuda texto={`${vistas.textoClientes} Las franjas rojas son alarmas del AP (E1, E2...): coinciden en el tiempo con lo que se ve, no lo explican. Los cortes en la línea son tramos sin datos.${ayudaReducido}`} />
        </h2>
        <GraficoArea filas={vistas.clientes} series={SERIES_CLIENTES} rango={d.rango} marcas={vistas.marcas} syncId={SYNC} titulo="clientes" unidad="clientes" />
      </section>

      <section aria-labelledby="titulo-metricas" className="tarjeta p-4">
        <h2 id="titulo-metricas" className="mb-1 flex items-center gap-1 text-base font-semibold">
          Métricas
          <Ayuda texto={`${vistas.textoMetricas} El valor de la derecha es el último dato; se resalta si se aleja de lo habitual de este AP en el rango. Al pasar el cursor, todas marcan el mismo instante.`} />
        </h2>
        {vistas.metricas.map(({ metrica, filas, actual, fuera }) => (
          <FilaMetrica key={metrica.id} metrica={metrica} filas={filas} rango={d.rango} marcas={vistas.marcas} syncId={SYNC} actual={actual} fuera={fuera} />
        ))}
      </section>

      <ListaEventosAp marcas={vistas.marcas} />

      <details className="tarjeta px-4 py-2 text-sm">
        <summary className="inline-flex min-h-11 items-center underline underline-offset-2 sm:min-h-9">Ver los datos en tablas</summary>
        <TablaSerie titulo="Ver clientes en tabla" filas={vistas.clientes} columnas={COLUMNAS_CLIENTES} />
        {vistas.metricas.map(({ metrica, filas }) => (
          <TablaSerie key={metrica.id} titulo={`Ver ${metrica.nombre.toLowerCase()} en tabla (${metrica.unidad})`} filas={filas}
            columnas={metrica.series.map((clave, i) => ({ clave, nombre: metrica.nombres?.[i] ?? metrica.nombre, formato: (v) => (v === null ? "sin dato" : formatoValor(clave, v)) }))} />
        ))}
      </details>
    </div>
  );
}
