import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Loader2 } from "lucide-react";
import ChipGravedad from "./ChipGravedad.jsx";
import GraficoArea from "./GraficoArea.jsx";
import ResumenAlarma from "./ResumenAlarma.jsx";
import { useApi } from "../hooks/useApi.js";
import { marcasDeAlarma, primerApDeVista, rangoAlarma, seriesAlarma, textoCompactada } from "../utils/alarma.js";
import { PERIODO_CLIENTES_MS, eventosAMarcas, periodoEfectivo, puntosSerie, queryRango } from "../utils/ap.js";
import { textoClientes, textoDonde } from "../utils/alarmasNoc.js";
import { fechaLocal } from "../utils/evento.js";

const SYNC = "ahora";
const SERIES_CLIENTES = [
  { clave: "valores", nombre: "En línea", color: "var(--color-m-clientes)" },
  { clave: "offline", nombre: "Fuera de línea", color: "var(--color-sin-datos)", trazo: "5 3" },
];
const ALTO = 200;

const Cargando = () => (
  <p role="status" className="flex items-center gap-2 text-sm text-secundario"><Loader2 aria-hidden="true" size={16} className="animate-spin" />Cargando</p>
);
const SinDatos = ({ children = "Sin datos de clientes para esta alarma." }) => (
  <p className="rounded-lg border border-borde bg-fondo p-3 text-sm text-secundario">{children}</p>
);

// Serie del AP en las últimas 6 h (cuando la alarma todavía no tiene línea de tiempo guardada).
// El ancla se fija al montar: el padre la monta con key = mac.
function CurvaAp({ mac }) {
  const [ancla] = useState(() => Date.now());
  const api = useApi(mac ? `/api/ap/${encodeURIComponent(mac)}${queryRango("6h", ancla)}` : null);
  const d = api.datos;
  const vista = useMemo(() => {
    if (!d?.clientes) return null;
    const pc = periodoEfectivo(PERIODO_CLIENTES_MS, d.clientes.ts, d.reducido);
    return { filas: puntosSerie(d.clientes.ts, { valores: d.clientes.valores, offline: d.clientes.offline }, pc), marcas: eventosAMarcas(d.eventos, d.rango) };
  }, [d]);
  if (!mac || api.error) return <SinDatos />;
  if (!vista) return <Cargando />;
  return <GraficoArea filas={vista.filas} series={SERIES_CLIENTES} rango={d.rango} marcas={vista.marcas} syncId={SYNC} alto={ALTO} titulo="clientes" unidad="clientes" />;
}

// Curva de clientes: la línea de tiempo guardada de la alarma (de un incidente, la de su primer evento); si todavía no
// existe (404), la serie del AP de las últimas 6 h.
function CurvaClientes({ eventoId, mac }) {
  const api = useApi(eventoId ? `/api/alarmas/${encodeURIComponent(eventoId)}` : null);
  const al = api.datos;
  const vistas = useMemo(() => (al ? { filas: seriesAlarma(al).clientes, rango: rangoAlarma(al), marcas: marcasDeAlarma(al) } : null), [al]);
  if (!eventoId || api.error?.tipo === "no_encontrado") return <CurvaAp key={mac ?? ""} mac={mac} />;
  if (api.error) return <SinDatos>No se pudo cargar la curva de clientes: {api.error.message}</SinDatos>;
  if (!al) return <Cargando />;
  if (textoCompactada(al)) return <SinDatos>{textoCompactada(al)}</SinDatos>;
  return <GraficoArea filas={vistas.filas} series={SERIES_CLIENTES} rango={vistas.rango} marcas={vistas.marcas} syncId={SYNC} alto={ALTO} titulo="clientes" unidad="clientes" />;
}

// Panel derecho de Ahora: la alarma elegida con su curva de clientes, motivo probable, señales y acciones.
// vistaLista: la vista que trae /api/ahora (cifras al día, sin señales); el detalle (con señales) se pide aparte.
// alResolver(id): avisa el id que devolvió el servidor (un evento que ahora es parte de un incidente devuelve el incidente).
export default function PanelAlarma({ id, vistaLista, alCambiar, alResolver }) {
  const detalle = useApi(id ? `/api/alarmas/vista/${encodeURIComponent(id)}` : null);
  const d = detalle.datos;
  useEffect(() => {
    if (d?.id && d.id !== id) alResolver?.(d.id);
  }, [d, id, alResolver]);

  // Cifras de la lista (se renuevan con cada ronda) y señales del detalle, si son la misma alarma.
  const vista = vistaLista && d?.id === vistaLista.id ? { ...d, ...vistaLista, senales: d.senales } : vistaLista ?? d;
  if (!vista) {
    if (detalle.error) return <SinDatos>No se pudo cargar la alarma: {detalle.error.message}</SinDatos>;
    return <Cargando />;
  }
  const cambiar = () => { detalle.reintentar(); alCambiar?.(); };
  // Título y curva salen del mismo AP (el primero de la alarma), no de listas distintas.
  const ap = primerApDeVista(vista);
  const titulo = vista.alcance === "ap" ? "Clientes del AP" : `Clientes de ${ap?.nombre ?? ap?.mac ?? "el primer AP"} (primer AP de la alarma)`;

  return (
    <div className="space-y-3">
      <ResumenAlarma key={vista.id} vista={vista} alCambiar={cambiar} />
      <section aria-label="Curva de clientes" className="rounded-xl border border-borde bg-tarjeta p-4">
        <h3 className="mb-2 text-sm font-semibold text-secundario">
          {titulo}{typeof vista.inicioTs === "number" ? ` · desde ${fechaLocal(vista.inicioTs)}` : ""}
        </h3>
        <CurvaClientes key={vista.id} eventoId={ap?.eventoId ?? null} mac={ap?.mac ?? null} />
      </section>
    </div>
  );
}

// Sin alarmas activas: las últimas cerradas, para ver qué acaba de pasar.
export function UltimasCerradas() {
  const api = useApi("/api/alarmas?agrupar=1&estado=cerrado");
  const filas = api.datos?.filas?.slice(0, 6) ?? [];
  return (
    <section aria-labelledby="titulo-cerradas" className="rounded-xl border border-borde bg-tarjeta p-4">
      <h2 id="titulo-cerradas" className="text-sm font-semibold uppercase tracking-wide text-secundario">Últimas alarmas cerradas</h2>
      {api.error ? (
        <p className="mt-2 text-sm text-critico-texto">No se pudieron cargar: {api.error.message}</p>
      ) : !api.datos ? (
        <div className="mt-2"><Cargando /></div>
      ) : filas.length === 0 ? (
        <p className="mt-2 text-sm text-secundario">Ninguna alarma cerrada todavía.</p>
      ) : (
        <ul className="mt-2">
          {filas.map((v) => {
            const enlace = v.alcance === "ap" ? `/alarmas/${encodeURIComponent(v.eventoIds?.[0] ?? v.id)}` : `/incidentes/${encodeURIComponent(v.id)}`;
            return (
              <li key={v.id} className="flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-borde py-2 text-sm first:border-t-0">
                <Link to={enlace} className="min-w-0 flex-1 basis-48 truncate font-medium underline underline-offset-2">{textoDonde(v)}</Link>
                <ChipGravedad gravedad={v.gravedad} />
                <span className="numero text-secundario">{textoClientes(v)} · {typeof v.finTs === "number" ? `cerró ${fechaLocal(v.finTs)}` : `desde ${fechaLocal(v.inicioTs)}`}</span>
              </li>
            );
          })}
        </ul>
      )}
      <Link to="/alarmas" className="mt-2 inline-block text-sm underline underline-offset-2">Ver todas las alarmas</Link>
    </section>
  );
}
