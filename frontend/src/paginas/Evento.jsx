import { Link, useParams } from "react-router-dom";
import AccionesEvento from "../componentes/AccionesEvento.jsx";
import BloqueRepite from "../componentes/BloqueRepite.jsx";
import CargaApi from "../componentes/CargaApi.jsx";
import EstadoBadge from "../componentes/EstadoBadge.jsx";
import LineaTiempo from "../componentes/LineaTiempo.jsx";
import TablaEvidencia from "../componentes/TablaEvidencia.jsx";
import { useApi } from "../hooks/useApi.js";
import { CLASES, episodioConEvidencia, fechaLocal, itemsEpisodios, resumenClientes, textoAfirmar, textoInicio, textoRepeticiones, urlCsv } from "../utils/evento.js";

const CIERRES = { recuperado: "recuperado", sin_recuperacion: "sin recuperación", operador: "cerrado por un operador", excluido: "excluido" };

// Pantalla de un evento: cuándo empezó, qué afectó y qué estaba fuera de lo normal.
export default function Evento() {
  const { id } = useParams();
  const api = useApi(`/api/eventos/${encodeURIComponent(id)}`);
  if (api.error || !api.datos) return <CargaApi {...api} queEs="Evento" />;

  const e = api.datos;
  const episodio = episodioConEvidencia(e.episodios);
  return (
    <div>
      <h1 className="text-xl font-semibold">{CLASES[e.clase] ?? "Evento"}: {e.nombreAp ?? e.mac}</h1>
      <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-secundario">
        <EstadoBadge estado={e.estado} />
        <span className="numero">{e.mac}</span>
        {e.torre && <span>Torre {e.torre}</span>}
        {e.cierre && <span>{CIERRES[e.cierre] ?? e.cierre}</span>}
        {e.repeticiones > 1 && <span>se repitió {e.repeticiones} veces</span>}
        {e.incidenteId && <Link to={`/incidentes/${encodeURIComponent(e.incidenteId)}`} className="underline underline-offset-2">Ver incidente</Link>}
      </p>
      <p className="mt-3 rounded border border-borde bg-tarjeta p-3">{textoAfirmar(e.clase, e.confirmada, e.motivosConfirmacion)}</p>
      <dl className="mt-3 grid grid-cols-2 gap-2 md:grid-cols-4">
        <div className="rounded border border-borde bg-tarjeta px-3 py-2"><dt className="text-sm text-secundario">Empezó</dt><dd className="numero">{textoInicio(e.inicioTs, e.inicioIncierto === true)}</dd></div>
        <div className="rounded border border-borde bg-tarjeta px-3 py-2"><dt className="text-sm text-secundario">Terminó</dt><dd className="numero">{e.finTs ? fechaLocal(e.finTs) : "sigue abierto"}</dd></div>
        <div className="rounded border border-borde bg-tarjeta px-3 py-2"><dt className="text-sm text-secundario">Referencia de clientes</dt><dd className="numero">{e.referencia ?? "sin dato"}</dd></div>
        {typeof e.clientesAlCierre === "number" && <div className="rounded border border-borde bg-tarjeta px-3 py-2"><dt className="text-sm text-secundario">Clientes en línea al cerrar</dt><dd className="numero">{e.clientesAlCierre}</dd></div>}
        <div className="rounded border border-borde bg-tarjeta px-3 py-2"><dt className="text-sm text-secundario">Clientes afectados</dt><dd className="numero">{resumenClientes(episodio?.evidencia)}</dd></div>
      </dl>
      <AccionesEvento base={`/api/eventos/${encodeURIComponent(e.id)}`} estado={e.estado} puedeCerrar csv={urlCsv({ mac: e.mac })} alHecho={api.reintentar} />
      <section aria-labelledby="titulo-tiempo" className="mt-6">
        <h2 id="titulo-tiempo" className="mb-2 text-lg font-semibold">Línea de tiempo</h2>
        <LineaTiempo etiqueta="Episodios del evento" items={itemsEpisodios(e.episodios)} />
      </section>
      <BloqueRepite filas={[
        { etiqueta: "Eventos de este AP en 30 días (incluye este)", valor: textoRepeticiones(e.repeticionesPrevias?.ap30d), enlace: "Ver AP", to: `/ap/${encodeURIComponent(e.mac)}` },
        ...(e.torre ? [{ etiqueta: `Eventos de la torre ${e.torre} en 30 días`, valor: textoRepeticiones(e.repeticionesPrevias?.torre30d), enlace: "Ver en Reportes", to: `/reportes?torre=${encodeURIComponent(e.torre)}` }] : []),
      ]} />
      <TablaEvidencia evidencia={episodio?.evidencia ?? null} abierto={episodio?.finTs == null} />
    </div>
  );
}
