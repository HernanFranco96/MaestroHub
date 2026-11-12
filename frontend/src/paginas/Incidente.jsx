import { Link, useParams } from "react-router-dom";
import { HelpCircle } from "lucide-react";
import AccionesEvento from "../componentes/AccionesEvento.jsx";
import BloqueRepite from "../componentes/BloqueRepite.jsx";
import CargaApi from "../componentes/CargaApi.jsx";
import EstadoBadge from "../componentes/EstadoBadge.jsx";
import LineaTiempo from "../componentes/LineaTiempo.jsx";
import { useApi } from "../hooks/useApi.js";
import { fechaLocal, filasApsIncidente, lineaIncidente, textoClientesIncidente, textoRepeticiones, textoRepite, urlCsv } from "../utils/evento.js";

// Pantalla de un incidente: alcance, clientes afectados, cada AP con sus episodios y una línea de tiempo fusionada.
export default function Incidente() {
  const { id } = useParams();
  const api = useApi(`/api/incidentes/${encodeURIComponent(id)}`);
  if (api.error || !api.datos) return <CargaApi {...api} queEs="Incidente" />;

  const i = api.datos;
  const aps = filasApsIncidente(i.eventos);
  const alcance = i.alcance === "red" ? "red" : "torre";
  const repite = textoRepite(i.repeticiones, i.inicioTs, i.ultimaRepeticionTs);
  return (
    <div>
      <h1 className="text-xl font-semibold">Incidente de {alcance}: {i.clave}</h1>
      <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-secundario">
        <EstadoBadge estado={i.estado} />
        <span>{aps.length} AP</span>
        <span className="numero">{fechaLocal(i.inicioTs)} a {i.finTs ? fechaLocal(i.finTs) : "sigue abierto"}</span>
        {repite && <span>{repite}</span>}
      </p>
      {i.rotulo && (
        <p className="mt-3 flex items-center gap-2 rounded border border-atencion bg-tarjeta p-3 text-atencion-texto">
          <HelpCircle aria-hidden="true" size={18} />{i.rotulo}
        </p>
      )}
      <dl className="mt-3 grid grid-cols-2 gap-2 md:grid-cols-4">
        <div className="rounded border border-borde bg-tarjeta px-3 py-2"><dt className="text-sm text-secundario">Clientes afectados (todos los AP)</dt><dd className="numero">{textoClientesIncidente(i.clientesAfectados)}</dd></div>
        <div className="rounded border border-borde bg-tarjeta px-3 py-2"><dt className="text-sm text-secundario">AP afectados</dt><dd className="numero">{aps.length}</dd></div>
      </dl>
      <AccionesEvento base={`/api/incidentes/${encodeURIComponent(i.id)}`} estado={i.estado} puedeCerrar={false} csv={urlCsv({ incidenteId: i.id })} alHecho={api.reintentar} />
      {alcance === "torre" && (
        <BloqueRepite filas={[{ etiqueta: `Incidentes de la torre ${i.clave} en 30 días (incluye este)`, valor: textoRepeticiones(i.repeticionesPrevias?.torre30d), enlace: "Ver en Reportes", to: `/reportes?torre=${encodeURIComponent(i.clave)}` }]} />
      )}
      <section aria-labelledby="titulo-tiempo" className="mt-6">
        <h2 id="titulo-tiempo" className="mb-2 text-lg font-semibold">Línea de tiempo</h2>
        <p className="mb-2 text-sm text-secundario">Una fila por tanda de caídas: los AP que empezaron con menos de 60 s de diferencia.</p>
        <LineaTiempo etiqueta="Caídas del incidente en orden de inicio" items={lineaIncidente(i.eventos)} />
      </section>
      <section aria-labelledby="titulo-aps" className="mt-6">
        <h2 id="titulo-aps" className="mb-2 text-lg font-semibold">AP del incidente</h2>
        <ul className="rounded border border-borde bg-tarjeta">
          {aps.map((a) => (
            <li key={a.id} className="border-t border-borde px-3 py-2 first:border-t-0">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <Link to={a.to} className="font-medium underline underline-offset-2">{a.nombre}</Link>
                <span className="text-sm text-secundario">{a.clase} · {a.veces} · clientes: <span className="numero">{a.clientes}</span></span>
                <EstadoBadge estado={a.estado} />
              </div>
              <ol className="mt-1 text-sm text-secundario">
                {a.episodios.map((ep) => <li key={ep.clave} className="numero">{ep.inicio} a {ep.fin}</li>)}
              </ol>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
