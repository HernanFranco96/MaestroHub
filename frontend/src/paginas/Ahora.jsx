import { useCallback, useMemo } from "react";
import { Link, useOutletContext, useSearchParams } from "react-router-dom";
import { AlertOctagon, AlertTriangle, CheckCircle2, EyeOff, Loader2 } from "lucide-react";
import Ayuda from "../componentes/Ayuda.jsx";
import GrillaAps from "../componentes/GrillaAps.jsx";
import ListaAlarmasActivas from "../componentes/ListaAlarmasActivas.jsx";
import PanelAlarma, { UltimasCerradas } from "../componentes/PanelAlarma.jsx";
import { useApi } from "../hooks/useApi.js";
import { useEstadoFrescura, useFrescura } from "../hooks/useTiempoReal.js";
import { avisoCeguera } from "../utils/ahora.js";
import { enlaceDetalleVista } from "../utils/alarma.js";
import { alarmaPerdida, elegida, formatoMiles, fraseEstado, variacionHora } from "../utils/ahoraNoc.js";
import { formatearAntiguedad } from "../utils/formato.js";

const NIVEL = {
  bien: { caja: "border-normal bg-normal-fondo", texto: "text-normal-texto", Icono: CheckCircle2 },
  atencion: { caja: "border-atencion bg-atencion-fondo", texto: "text-atencion-texto", Icono: AlertTriangle },
  critico: { caja: "border-critico bg-critico-fondo", texto: "text-critico-texto", Icono: AlertOctagon },
  sin_datos: { caja: "border-borde bg-tarjeta", texto: "text-critico-texto", Icono: EyeOff },
};

// Edad de los datos, recalculada cada segundo; aparte para que solo se redibuje esta línea.
function EnVivo({ ultimaTs, conectado }) {
  const { estado, edadS } = useFrescura(ultimaTs, conectado);
  const edad = edadS == null ? "sin muestras todavía" : `datos de hace ${formatearAntiguedad(edadS)}`;
  if (estado === "vigente") {
    return <span className="inline-flex items-center gap-1.5"><span aria-hidden="true" className="size-2 rounded-full bg-normal" />En vivo · {edad}</span>;
  }
  const viejos = estado === "sin_datos";
  return (
    <span className={`inline-flex items-center gap-1.5 font-medium ${viejos ? "text-critico-texto" : "text-atencion-texto"}`}>
      <AlertTriangle aria-hidden="true" size={14} />{viejos ? "Datos viejos" : "Datos demorados"} · {edad}
    </span>
  );
}

// La URL pedía una alarma que ya no está activa: se avisa en vez de mostrar otra en silencio. El enlace va a su detalle
// (la vista se pide aparte porque una cerrada ya no viene en la lista; si no se encuentra, se prueba como alarma de AP).
function AvisoAlarmaCerrada({ id }) {
  const { datos } = useApi(`/api/alarmas/vista/${encodeURIComponent(id)}`);
  const enlace = datos ? enlaceDetalleVista(datos) : `/alarmas/${encodeURIComponent(id)}`;
  return (
    <p role="status" className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl border border-atencion bg-atencion-fondo p-3 text-sm font-medium text-atencion-texto">
      <AlertTriangle aria-hidden="true" size={16} className="shrink-0" />
      Esa alarma ya no está entre las activas.
      <Link to={enlace} className="underline underline-offset-2">Ver su detalle</Link>
    </p>
  );
}

function Kpi({ valor, etiqueta }) {
  return (
    <div className="flex flex-col-reverse text-right">
      <dt className="text-xs text-secundario">{etiqueta}</dt>
      <dd className="numero text-lg font-semibold leading-tight">{valor}</dd>
    </div>
  );
}

// Franja superior: una frase con el estado (la única región que se anuncia) y las cifras de la red.
function Franja({ ronda, conectado, activas, conDatos, errorActivas }) {
  const frase = fraseEstado(activas, { error: errorActivas });
  const nivel = conDatos ? frase.nivel : "sin_datos";
  const texto = conDatos ? frase.texto : activas.length ? `Sin datos vigentes · ${frase.texto}` : "Sin datos vigentes: no se puede confirmar si hay pérdidas";
  const { caja, texto: color, Icono } = NIVEL[nivel];
  const r = ronda.resumen;
  const num = (v) => (conDatos && typeof v === "number" ? formatoMiles(v) : "sin datos");
  const variacion = conDatos ? variacionHora(ronda.grilla) : null;
  const textoVariacion = variacion == null ? "sin dato" : `${variacion > 0 ? "+" : variacion < 0 ? "−" : ""}${Math.abs(variacion)} %`;
  const aps = conDatos && typeof r?.apsEnLinea === "number" && typeof r?.aps === "number" ? `${formatoMiles(r.apsEnLinea)}/${formatoMiles(r.aps)}` : "sin datos";

  return (
    <div className={`mt-3 flex flex-wrap items-center gap-x-6 gap-y-3 rounded-xl border p-3 ${caja}`}>
      <div className="min-w-0 flex-1 basis-64">
        <p className="text-xs text-secundario"><EnVivo ultimaTs={ronda.ultimaTs} conectado={conectado} /></p>
        <p aria-live="polite" aria-atomic="true" className={`mt-0.5 flex items-center gap-2 text-lg font-semibold ${color}`}>
          <Icono aria-hidden="true" size={20} className="shrink-0" />{texto}
        </p>
      </div>
      <dl className="flex flex-wrap gap-x-6 gap-y-2">
        <Kpi valor={aps} etiqueta="AP en línea" />
        <Kpi valor={num(r?.clientes)} etiqueta="clientes en línea" />
        <Kpi valor={textoVariacion} etiqueta="vs. hace 1 h" />
      </dl>
    </div>
  );
}

// Pantalla principal del NOC. Estado en vivo desde Marco (useOutletContext): franja, alarmas activas a la izquierda,
// la elegida a la derecha (?alarma=<id>) y la grilla abajo. Con frescura "sin_datos" ninguna cifra se presenta como vigente.
export default function Ahora() {
  const { conectado, ronda, alarmasActivas, alarmasActivasError, error, recargar } = useOutletContext();
  const [params, setParams] = useSearchParams();
  const frescura = useEstadoFrescura(ronda?.ultimaTs ?? null, conectado);
  const activas = useMemo(() => alarmasActivas ?? [], [alarmasActivas]);
  const idUrl = params.get("alarma");
  const elegidaId = elegida(activas, idUrl);
  const cerrada = alarmaPerdida(alarmasActivas, idUrl, alarmasActivasError !== true);
  const vistaElegida = activas.find((a) => a.id === elegidaId) ?? null;
  const macsConAlarma = useMemo(() => new Set(activas.flatMap((a) => a.macs ?? [])), [activas]);

  const elegir = useCallback((id) => setParams((p) => {
    const n = new URLSearchParams(p);
    n.set("alarma", id);
    return n;
  }, { replace: true }), [setParams]);

  if (!ronda) {
    return error ? (
      <div role="alert" className="rounded-xl border border-critico bg-tarjeta p-4">
        <p className="flex items-center gap-2 font-medium text-critico-texto">
          <AlertOctagon aria-hidden="true" size={18} />
          No se pudo cargar la pantalla: {error.message}
        </p>
        <button type="button" onClick={recargar} className="mt-3 min-h-11 rounded border border-borde px-3 text-sm sm:min-h-9">Reintentar</button>
      </div>
    ) : (
      <p role="status" className="flex items-center gap-2 text-secundario"><Loader2 aria-hidden="true" size={16} className="animate-spin" />Cargando</p>
    );
  }

  const vigente = frescura === "vigente";
  const conDatos = frescura !== "sin_datos";
  const aviso = avisoCeguera(ronda, ronda.salud);

  return (
    <div>
      <h1 className="flex items-center gap-1 text-xl font-semibold">Ahora<Ayuda texto="Pérdidas de clientes ePMP en curso: a la izquierda las alarmas activas (la más grave primero), a la derecha la elegida y abajo la grilla de la última hora." /></h1>
      {error && (
        <p role="alert" className="mt-2 flex items-center gap-2 text-sm text-critico-texto">
          <AlertOctagon aria-hidden="true" size={16} />
          No se pudo actualizar: {error.message}
        </p>
      )}
      {aviso && (
        <div role="alert" className="mt-3 flex items-start gap-2 rounded-xl border border-critico bg-tarjeta p-3">
          <EyeOff aria-hidden="true" size={18} className="mt-0.5 shrink-0 text-critico-texto" />
          <p className="font-medium text-critico-texto">{aviso.texto}</p>
        </div>
      )}
      {cerrada && <AvisoAlarmaCerrada key={cerrada} id={cerrada} />}
      <Franja ronda={ronda} conectado={conectado} activas={activas} conDatos={conDatos} errorActivas={alarmasActivasError === true} />

      <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(280px,360px)_1fr]">
        <ListaAlarmasActivas
          alarmas={activas} elegidaId={elegidaId} alElegir={elegir} sinContacto={ronda.sinContactoProlongado} vigente={vigente}
          errorLectura={alarmasActivasError === true}
        />
        <div className="min-w-0">
          {elegidaId
            ? <PanelAlarma id={elegidaId} vistaLista={vistaElegida} alCambiar={recargar} alResolver={elegir} />
            : <UltimasCerradas />}
        </div>
      </div>

      <GrillaAps grilla={ronda.grilla} vigente={conDatos} macsConAlarma={macsConAlarma} />
    </div>
  );
}
