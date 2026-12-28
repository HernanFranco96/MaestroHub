import { useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { AlertTriangle, GitCompare, Loader2, Tag } from "lucide-react";
import AccionesEvento from "../componentes/AccionesEvento.jsx";
import AvisoListaNegra from "../componentes/AvisoListaNegra.jsx";
import Ayuda from "../componentes/Ayuda.jsx";
import ChipGravedad from "../componentes/ChipGravedad.jsx";
import CargaApi from "../componentes/CargaApi.jsx";
import Etiqueta from "../componentes/Etiqueta.jsx";
import FilaMetrica from "../componentes/FilaMetrica.jsx";
import GraficoArea from "../componentes/GraficoArea.jsx";
import LineaTiempo from "../componentes/LineaTiempo.jsx";
import Migas from "../componentes/Migas.jsx";
import PildoraEstado from "../componentes/PildoraEstado.jsx";
import QueCambio from "../componentes/QueCambio.jsx";
import ResumenAlarma from "../componentes/ResumenAlarma.jsx";
import TablaClientes from "../componentes/TablaClientes.jsx";
import TablaSerie from "../componentes/TablaSerie.jsx";
import { useApi } from "../hooks/useApi.js";
import { useMinuto } from "../hooks/useMinuto.js";
import { useTitulo } from "../hooks/useTitulo.js";
import { etiquetaCausa, etiquetasCambio, filasClientes, marcasDeAlarma, rangoAlarma, seriesAlarma, textoCompactada, textoParcial, textoSinAlarma } from "../utils/alarma.js";
import { clientesDelAp, textoEstado, vistaEsDelAp } from "../utils/alarmasNoc.js";
import { formatearAntiguedad } from "../utils/formato.js";
import {
  CLASES, episodiosConEvidencia, fechaLocal, itemsEpisodios, resumenClientes, textoAfirmar, textoInicio, textoRepeticiones, textoRepite, urlCsv, duracion,
} from "../utils/evento.js";
import { formatoValor } from "../utils/metricas.js";

const SYNC = "alarma";
const CIERRES = { recuperado: "recuperado", sin_recuperacion: "sin recuperación", operador: "cerrado por un operador", excluido: "en lista negra", unidad_borrada: "ya no existe en el sistema" };
const SERIES_CLIENTES = [
  { clave: "valores", nombre: "En línea", color: "var(--color-m-clientes)" },
  { clave: "offline", nombre: "Fuera de línea", color: "var(--color-sin-datos)", trazo: "5 3" },
];
const COLUMNAS_CLIENTES = SERIES_CLIENTES.map(({ clave, nombre }) => ({ clave, nombre }));

function Cifra({ titulo, children, detalle }) {
  return (
    <div className="tarjeta px-4 py-3">
      <dt className="text-sm text-secundario">{titulo}</dt>
      <dd className="numero text-xl font-semibold">{children}</dd>
      {detalle && <dd className="text-xs text-secundario">{detalle}</dd>}
    </div>
  );
}

const sinDato = (v) => (Number.isFinite(v) ? String(v) : "sin dato");

// Una alarma guardada: qué pasó, cuándo y a quiénes afectó, con la línea de tiempo de -6 h a +1 h y lo que cambió.
export default function Alarma() {
  const { id } = useParams();
  const url = encodeURIComponent(id);
  const evento = useApi(`/api/eventos/${url}`);
  const alarma = useApi(`/api/alarmas/${url}`);
  // Motivo probable y estado al día. Sin vista (alarmas muy viejas: 404) la página se arma con lo guardado.
  const resumen = useApi(`/api/alarmas/vista/${url}`);
  const ahora = useMinuto(); // la duración de una alarma en curso sigue al día
  const [elegido, setElegido] = useState(null); // inicioTs del episodio a ver; null = el último con evidencia
  const al = alarma.datos;
  const e = evento.datos;
  const vistas = useMemo(() => (al ? { series: seriesAlarma(al), rango: rangoAlarma(al), marcas: marcasDeAlarma(al) } : null), [al]);

  useTitulo(e ? `Alarma de ${e.nombreAp ?? e.mac}` : null);

  if (evento.error || !e) return <CargaApi {...evento} queEs="Alarma" />;

  const recargar = () => { evento.reintentar(); alarma.reintentar(); resumen.reintentar(); };
  const opciones = episodiosConEvidencia(e.episodios);
  const actual = opciones.find((o) => o.episodio.inicioTs === elegido) ?? opciones.at(-1) ?? null;
  const episodio = actual?.episodio ?? null;
  const evidencia = episodio?.evidencia ?? null;
  const filas = filasClientes(al, { inicioTs: e.inicioTs, episodios: episodio ? [episodio] : [] }, episodio);
  const parcial = textoParcial(al);
  const repite = textoRepite(e.repeticiones, e.inicioTs, e.ultimaRepeticionTs ?? e.episodios?.at(-1)?.inicioTs);
  const nombre = e.nombreAp ?? al?.nombre ?? e.mac;
  const ident = al?.identidad ?? {};
  const datos = [e.mac, e.torre && `Torre ${e.torre}`, ident.red && `Red ${ident.red}`, ident.modelo, ident.ip, ident.firmware].filter(Boolean);
  const clasif = al?.clasificacion ?? null;
  const causa = etiquetaCausa(clasif?.causa);
  const noArmada = alarma.error?.tipo === "no_encontrado";
  // Si el AP es parte de un incidente la vista es la de toda la torre: va en su propia tarjeta, sin mezclar cifras ni estado.
  const vista = resumen.datos;
  const propia = vistaEsDelAp(vista);
  const estado = propia ? vista.estado : e.estado;
  const antes = al?.resumen?.clientesAntes ?? e.referencia;

  return (
    <div className="space-y-4">
      <Migas enlaces={[{ to: "/alarmas", texto: "Alarmas" }, { to: `/ap/${encodeURIComponent(e.mac)}`, texto: nombre }]} actual={fechaLocal(e.inicioTs)} />

      <header>
        <div className="flex flex-wrap items-center gap-2">
          {propia && <ChipGravedad gravedad={vista.gravedad} />}
          <PildoraEstado estado={estado} texto={propia ? textoEstado(vista) : e.cierre ? `Cerrada · ${CIERRES[e.cierre] ?? e.cierre}` : null} />
          {e.clase === "ap_sin_contacto" && !e.confirmada && <Etiqueta tono="atencion" icono={AlertTriangle}>Sin confirmar</Etiqueta>}
          <Etiqueta icono={Tag}>{causa ? `Causa: ${causa}` : "Sin clasificar"}</Etiqueta>
          {repite && <span className="text-sm text-secundario">{repite}</span>}
          {e.incidenteId && <Link to={`/incidentes/${encodeURIComponent(e.incidenteId)}`} className="text-sm underline underline-offset-2">Ver incidente</Link>}
        </div>
        <h1 className="mt-2 flex flex-wrap items-center gap-x-1 break-words text-2xl font-semibold tracking-tight">
          {CLASES[e.clase] ?? "Evento"} · {nombre}
          <Ayuda texto={textoAfirmar(e.clase, e.confirmada, e.motivosConfirmacion)} />
        </h1>
        <p className="mt-2 text-sm text-secundario">
          {datos.map((d, i) => <span key={d}>{i > 0 && " · "}<span className="numero break-all">{d}</span></span>)}
        </p>
        {clasif?.nota && <p className="mt-1 break-words text-sm"><span className="text-secundario">Nota: </span>{clasif.nota}</p>}
        {(e.listaNegra === true || al?.listaNegra === true) && <AvisoListaNegra />}
      </header>

      <AccionesEvento base={`/api/eventos/${url}`} estado={estado} puedeCerrar csv={urlCsv({ mac: e.mac })} alHecho={recargar} alarmaId={e.id} sinCausa={propia}
        clasificacion={{ actual: clasif, historial: al?.historialClasificacion ?? [] }}>
        <Link to={`/comparar?ids=${url}`} className="boton"><GitCompare aria-hidden="true" size={16} />Comparar</Link>
      </AccionesEvento>

      <div className={vista ? "grid items-start gap-4 lg:grid-cols-2" : ""}>
      {vista && <ResumenAlarma key={vista.id} vista={vista} alCambiar={recargar} soloMotivo={propia} historial={propia ? al?.historialClasificacion ?? [] : []} />}
      <dl className={`grid grid-cols-1 gap-2 sm:grid-cols-2 ${vista ? "" : "md:grid-cols-4"}`}>
        <Cifra titulo="Clientes" detalle={`referencia: ${sinDato(e.referencia)}`}>{clientesDelAp(vista, e.id, { antes, min: al?.resumen?.clientesMin })}</Cifra>
        <Cifra titulo="Inicio" detalle={e.finTs ? `terminó ${fechaLocal(e.finTs)}` : undefined}>{textoInicio(e.inicioTs, e.inicioIncierto === true)}</Cifra>
        <Cifra titulo="Duración" detalle={typeof e.clientesAlCierre === "number" ? `${e.clientesAlCierre} en línea al cerrar` : e.finTs ? undefined : "sigue en curso"}>{e.finTs ? duracion(e.inicioTs, e.finTs) : formatearAntiguedad((ahora - e.inicioTs) / 1000)}</Cifra>
        <div className="tarjeta px-4 py-3">
          <dt className="flex items-center gap-1 text-sm text-secundario">Repeticiones en 30 días<Ayuda texto="Eventos del mismo AP y de su torre en los últimos 30 días; el del AP incluye este." /></dt>
          <dd className="numero text-xl font-semibold">AP {textoRepeticiones(e.repeticionesPrevias?.ap30d)}{e.torre && <> · torre {textoRepeticiones(e.repeticionesPrevias?.torre30d)}</>}</dd>
          <dd className="flex flex-wrap gap-x-3 text-xs">
            <Link to={`/ap/${encodeURIComponent(e.mac)}`} className="underline underline-offset-2">Ver AP</Link>
            {e.torre && <Link to={`/reportes?vista=avanzado&torre=${encodeURIComponent(e.torre)}`} className="underline underline-offset-2">Ver en Reportes</Link>}
          </dd>
        </div>
      </dl>
      </div>

      <section aria-labelledby="titulo-tiempo" className="tarjeta p-4">
        <h2 id="titulo-tiempo" className="mb-2 flex items-center gap-1 text-base font-semibold">
          Línea de tiempo guardada
          <Ayuda texto="De 6 h antes a 1 h después. La franja roja es la alarma; los cortes en la línea son tramos sin datos. El valor de la derecha es el último antes de que empiece; sale en rojo si ya estaba fuera de lo normal de este AP." />
        </h2>
        {alarma.cargando || (!al && !alarma.error) ? (
          <p role="status" className="flex items-center gap-2 text-sm text-secundario"><Loader2 aria-hidden="true" size={16} className="animate-spin" />Cargando</p>
        ) : noArmada ? (
          <p role="status" className="rounded-lg border border-borde bg-fondo p-3 text-sm text-secundario">{textoSinAlarma(e.inicioTs, Date.now())}</p>
        ) : textoCompactada(al) ? (
          <p role="status" className="rounded-lg border border-borde bg-fondo p-3 text-sm text-secundario">{textoCompactada(al)}</p>
        ) : alarma.error ? (
          <div role="alert" className="rounded-lg border border-critico p-3 text-sm">
            <p className="text-critico-texto">No se pudo cargar la línea de tiempo: {alarma.error.message}</p>
            <button type="button" onClick={alarma.reintentar} className="boton mt-2">Reintentar</button>
          </div>
        ) : (
          <>
            {(parcial || al.completo?.ap === false) && (
              <p role="status" className="mb-2 flex flex-wrap items-center gap-x-2 text-sm text-atencion-texto">
                <AlertTriangle aria-hidden="true" size={14} />
                {parcial}{parcial && al.completo?.ap === false && " · "}{al.completo?.ap === false && "La línea de tiempo se sigue armando"}
              </p>
            )}
            <GraficoArea filas={vistas.series.clientes} series={SERIES_CLIENTES} rango={vistas.rango} marcas={vistas.marcas} syncId={SYNC} titulo="clientes" unidad="clientes" />
            <div className="mt-2">
              {vistas.series.metricas.map(({ metrica, filas: f, actual: valor, fuera }) => (
                <FilaMetrica key={metrica.id} metrica={metrica} filas={f} rango={vistas.rango} marcas={vistas.marcas} syncId={SYNC} actual={valor} fuera={fuera} />
              ))}
            </div>
            <details className="mt-3 text-sm">
              <summary className="inline-flex min-h-11 items-center underline underline-offset-2 sm:min-h-9">Ver los datos en tablas</summary>
              <TablaSerie titulo="Ver clientes en tabla" filas={vistas.series.clientes} columnas={COLUMNAS_CLIENTES} />
              {vistas.series.metricas.map(({ metrica, filas: f }) => (
                <TablaSerie key={metrica.id} titulo={`Ver ${metrica.nombre.toLowerCase()} en tabla (${metrica.unidad})`} filas={f}
                  columnas={metrica.series.map((clave, i) => ({ clave, nombre: metrica.nombres?.[i] ?? metrica.nombre, formato: (v) => (v === null ? "sin dato" : formatoValor(clave, v)) }))} />
              ))}
            </details>
          </>
        )}
      </section>

      <section aria-labelledby="titulo-clientes" className="tarjeta p-4">
        <h2 id="titulo-clientes" className="flex items-center gap-1 text-base font-semibold">
          Clientes afectados{actual && opciones.length > 1 ? ` (episodio ${actual.numero})` : ""}
          <Ayuda texto="Clientes que cayeron con la alarma: señal antes de caer, motivo que informa el equipo y si volvieron. Al elegir uno se ven sus curvas de señal." />
        </h2>
        <p className="mt-1 mb-2 text-sm">Cantidad: <span className="numero">{resumenClientes(evidencia)}</span></p>
        {(parcial || evidencia?.parcial === true) && <p className="mb-2 text-sm text-atencion-texto">{parcial ?? "detalle de clientes parcial"}</p>}
        {filas.length > 0
          ? <TablaClientes filas={filas} alarma={al} rango={vistas?.rango ?? { desde: e.inicioTs, hasta: e.inicioTs }} marcas={vistas?.marcas ?? []} />
          : <p className="text-sm text-secundario">Sin detalle de clientes en esta alarma.</p>}
      </section>

      <QueCambio etiquetas={etiquetasCambio(evidencia, al, e.clase)} evidencia={evidencia} episodios={opciones} elegido={actual?.episodio.inicioTs} alElegir={setElegido}
        ocultos={(e.episodios?.length ?? 0) > opciones.length} />

      {(e.episodios?.length ?? 0) > 1 && (
        <section aria-labelledby="titulo-episodios" className="tarjeta p-4">
          <h2 id="titulo-episodios" className="mb-2 text-base font-semibold">Episodios del evento</h2>
          <LineaTiempo etiqueta="Episodios del evento" items={itemsEpisodios(e.episodios)} />
        </section>
      )}
    </div>
  );
}
