import { Link, useParams } from "react-router-dom";
import { HelpCircle } from "lucide-react";
import AccionesEvento from "../componentes/AccionesEvento.jsx";
import Ayuda from "../componentes/Ayuda.jsx";
import Cifra from "../componentes/Cifra.jsx";
import CargaApi from "../componentes/CargaApi.jsx";
import EstadoBadge from "../componentes/EstadoBadge.jsx";
import LineaTiempo from "../componentes/LineaTiempo.jsx";
import ResumenAlarma from "../componentes/ResumenAlarma.jsx";
import { useApi } from "../hooks/useApi.js";
import { useTitulo } from "../hooks/useTitulo.js";
import { fechaLocal, filasApsIncidente, lineaIncidente, textoClientesIncidente, textoRepeticiones, textoRepite, urlCsv } from "../utils/evento.js";

// Pantalla de un incidente: alcance, clientes afectados, cada AP con sus episodios y una línea de tiempo fusionada.
export default function Incidente() {
  const { id } = useParams();
  const api = useApi(`/api/incidentes/${encodeURIComponent(id)}`);
  // Cabecera con motivo probable (la misma de «Ahora»). Si no hay vista (404) no se muestra nada más.
  const resumen = useApi(`/api/alarmas/vista/${encodeURIComponent(id)}`);
  useTitulo(api.datos ? `Incidente ${api.datos.clave}` : null);
  if (api.error || !api.datos) return <CargaApi {...api} queEs="Incidente" />;

  const i = api.datos;
  const aps = filasApsIncidente(i.eventos);
  const alcance = i.alcance === "red" ? "red" : "torre";
  const repite = textoRepite(i.repeticiones, i.inicioTs, i.ultimaRepeticionTs);
  const recargar = () => { api.reintentar(); resumen.reintentar(); };
  return (
    <div>
      {resumen.datos && <div className="mb-4"><ResumenAlarma key={resumen.datos.id} vista={resumen.datos} alCambiar={recargar} /></div>}
      <h1 className="text-2xl font-semibold tracking-tight">Incidente de {alcance}: {i.clave}</h1>
      <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-secundario">
        <EstadoBadge estado={i.estado} />
        <span>{aps.length} AP</span>
        <span className="numero">{fechaLocal(i.inicioTs)} a {i.finTs ? fechaLocal(i.finTs) : "sigue abierto"}</span>
        {repite && <span>{repite}</span>}
      </p>
      {i.rotulo && (
        <p className="mt-3 flex items-center gap-2 rounded-xl border border-atencion bg-tarjeta p-3 text-atencion-texto">
          <HelpCircle aria-hidden="true" size={18} />{i.rotulo}
        </p>
      )}
      <dl className="mt-3 grid grid-cols-2 gap-2 md:grid-cols-4">
        <Cifra titulo="Clientes afectados" ayuda="Suma de los clientes que cayeron en todos los AP del incidente.">{textoClientesIncidente(i.clientesAfectados)}</Cifra>
        <Cifra titulo="AP afectados">{aps.length}</Cifra>
        {alcance === "torre" && (
          <Cifra titulo="Incidentes de la torre en 30 días" ayuda="Incluye este." detalle={<Link to={`/reportes?vista=avanzado&torre=${encodeURIComponent(i.clave)}`} className="underline underline-offset-2">Ver en Reportes</Link>}>
            {textoRepeticiones(i.repeticionesPrevias?.torre30d)}
          </Cifra>
        )}
      </dl>
      <AccionesEvento base={`/api/incidentes/${encodeURIComponent(i.id)}`} estado={i.estado} puedeCerrar={false} csv={urlCsv({ incidenteId: i.id })} alHecho={recargar} />
      <section aria-labelledby="titulo-tiempo" className="mt-6">
        <h2 id="titulo-tiempo" className="mb-2 flex items-center gap-1 text-lg font-semibold">
          Línea de tiempo
          <Ayuda texto="Una fila por tanda de caídas: los AP que empezaron con menos de 60 s de diferencia." />
        </h2>
        <LineaTiempo etiqueta="Caídas del incidente en orden de inicio" items={lineaIncidente(i.eventos)} />
      </section>
      <section aria-labelledby="titulo-aps" className="mt-6">
        <h2 id="titulo-aps" className="mb-2 text-lg font-semibold">AP del incidente</h2>
        <div className="overflow-x-auto tarjeta">
          <table className="w-full min-w-[40rem] border-collapse text-sm">
            <caption className="solo-lector">AP del incidente con sus episodios</caption>
            <thead>
              <tr className="text-left text-secundario">
                {["AP", "Clase", "Veces"].map((c) => <th key={c} scope="col" className="px-2 py-1 font-normal">{c}</th>)}
                <th scope="col" className="px-2 py-1 text-right font-normal">Clientes</th>
                <th scope="col" className="px-2 py-1 font-normal">Estado</th>
                <th scope="col" className="px-2 py-1 font-normal">Episodios</th>
              </tr>
            </thead>
            <tbody>
              {aps.map((a) => (
                <tr key={a.id} className="border-t border-borde align-top">
                  <th scope="row" className="px-2 py-1 text-left font-normal">
                    <Link to={a.to} className="font-medium underline underline-offset-2">{a.nombre}</Link>
                  </th>
                  <td className="whitespace-nowrap px-2 py-1">{a.clase}</td>
                  <td className="whitespace-nowrap px-2 py-1">{a.veces}</td>
                  <td className="numero px-2 py-1 text-right">{a.clientes}</td>
                  <td className="px-2 py-1"><EstadoBadge estado={a.estado} /></td>
                  <td className="px-2 py-1">
                    <ol className="text-secundario">
                      {a.episodios.map((ep) => <li key={ep.clave} className="numero whitespace-nowrap">{ep.inicio} a {ep.fin}</li>)}
                    </ol>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
