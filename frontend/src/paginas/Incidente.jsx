import { Link, useParams } from "react-router-dom";
import { HelpCircle } from "lucide-react";
import AccionesEvento from "../componentes/AccionesEvento.jsx";
import BloqueRepite from "../componentes/BloqueRepite.jsx";
import CargaApi from "../componentes/CargaApi.jsx";
import EstadoBadge from "../componentes/EstadoBadge.jsx";
import LineaTiempo from "../componentes/LineaTiempo.jsx";
import { useApi } from "../hooks/useApi.js";
import { CLASES, eventosPorInicio, fechaLocal, itemsIncidente, textoRepeticiones, urlCsv } from "../utils/evento.js";

// Pantalla de un incidente: alcance, cuántos eventos reúne y a qué AP afectó, en orden de inicio.
export default function Incidente() {
  const { id } = useParams();
  const api = useApi(`/api/incidentes/${encodeURIComponent(id)}`);
  if (api.error || !api.datos) return <CargaApi {...api} queEs="Incidente" />;

  const i = api.datos;
  const eventos = eventosPorInicio(i.eventos);
  const alcance = i.alcance === "red" ? "red" : "torre";
  return (
    <div>
      <h1 className="text-xl font-semibold">Incidente de {alcance}: {i.clave}</h1>
      <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-secundario">
        <EstadoBadge estado={i.estado} />
        <span>{eventos.length} {eventos.length === 1 ? "evento" : "eventos"}</span>
        <span className="numero">{fechaLocal(i.inicioTs)} a {i.finTs ? fechaLocal(i.finTs) : "sigue abierto"}</span>
        {i.repeticiones > 1 && <span>se repitió {i.repeticiones} veces</span>}
      </p>
      {i.rotulo && (
        <p className="mt-3 flex items-center gap-2 rounded border border-atencion bg-tarjeta p-3 text-atencion">
          <HelpCircle aria-hidden="true" size={18} />{i.rotulo}
        </p>
      )}
      <AccionesEvento base={`/api/incidentes/${encodeURIComponent(i.id)}`} estado={i.estado} puedeCerrar={false} csv={urlCsv({ incidenteId: i.id })} alHecho={api.reintentar} />
      {alcance === "torre" && (
        <BloqueRepite filas={[{ etiqueta: `Incidentes de la torre ${i.clave} en 30 días (incluye este)`, valor: textoRepeticiones(i.repeticionesPrevias?.torre30d), enlace: "Ver en Reportes", to: `/reportes?torre=${encodeURIComponent(i.clave)}` }]} />
      )}
      <section aria-labelledby="titulo-eventos" className="mt-6">
        <h2 id="titulo-eventos" className="mb-2 text-lg font-semibold">Eventos del incidente</h2>
        <ul className="rounded border border-borde bg-tarjeta">
          {eventos.map((e) => (
            <li key={e.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-borde px-3 py-2 first:border-t-0">
              <Link to={`/eventos/${encodeURIComponent(e.id)}`} className="font-medium underline underline-offset-2">{e.nombreAp ?? e.mac}</Link>
              <span className="text-sm text-secundario">{CLASES[e.clase] ?? "Evento"} · {e.torre ?? "sin torre"} · <span className="numero">{fechaLocal(e.inicioTs)}</span></span>
              <EstadoBadge estado={e.estado} />
            </li>
          ))}
        </ul>
      </section>
      <section aria-labelledby="titulo-tiempo" className="mt-6">
        <h2 id="titulo-tiempo" className="mb-2 text-lg font-semibold">Línea de tiempo</h2>
        <LineaTiempo etiqueta="Eventos del incidente en orden de inicio" items={itemsIncidente(eventos)} />
      </section>
    </div>
  );
}
