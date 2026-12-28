import { Link, useParams } from "react-router-dom";
import { HelpCircle } from "lucide-react";
import AccionesEvento from "../componentes/AccionesEvento.jsx";
import Ayuda from "../componentes/Ayuda.jsx";
import Cifra from "../componentes/Cifra.jsx";
import ChipGravedad from "../componentes/ChipGravedad.jsx";
import CargaApi from "../componentes/CargaApi.jsx";
import LineaTiempo from "../componentes/LineaTiempo.jsx";
import Migas from "../componentes/Migas.jsx";
import PildoraEstado from "../componentes/PildoraEstado.jsx";
import ResumenAlarma from "../componentes/ResumenAlarma.jsx";
import { useApi } from "../hooks/useApi.js";
import { useMinuto } from "../hooks/useMinuto.js";
import { useTitulo } from "../hooks/useTitulo.js";
import { textoClientes, textoEstado } from "../utils/alarmasNoc.js";
import { formatearAntiguedad } from "../utils/formato.js";
import { fechaLocal, filasApsIncidente, lineaIncidente, textoClientesIncidente, textoRepeticiones, textoRepite, urlCsv } from "../utils/evento.js";

// Pantalla de un incidente: alcance, clientes afectados, cada AP con sus episodios y una línea de tiempo fusionada.
export default function Incidente() {
  const { id } = useParams();
  const api = useApi(`/api/incidentes/${encodeURIComponent(id)}`);
  // Motivo probable y estado al día. Sin vista (404) la página se arma con lo guardado.
  const resumen = useApi(`/api/alarmas/vista/${encodeURIComponent(id)}`);
  const ahora = useMinuto();
  useTitulo(api.datos ? `Incidente ${api.datos.clave}` : null);
  if (api.error || !api.datos) return <CargaApi {...api} queEs="Incidente" />;

  const i = api.datos;
  const aps = filasApsIncidente(i.eventos);
  const alcance = i.alcance === "red" ? "red" : "torre";
  const repite = textoRepite(i.repeticiones, i.inicioTs, i.ultimaRepeticionTs);
  const vista = resumen.datos;
  const recargar = () => { api.reintentar(); resumen.reintentar(); };
  return (
    <div>
      <Migas enlaces={[{ to: "/alarmas", texto: "Alarmas" }]} actual={fechaLocal(i.inicioTs)} />
      <div className="mt-4 flex flex-wrap items-center gap-2">
        {vista && <ChipGravedad gravedad={vista.gravedad} />}
        <PildoraEstado estado={vista?.estado ?? i.estado} texto={vista ? textoEstado(vista) : null} />
        {repite && <span className="text-sm text-secundario">{repite}</span>}
      </div>
      <h1 className="mt-2 text-2xl font-semibold tracking-tight">Incidente de {alcance}: {i.clave}</h1>
      {i.rotulo && (
        <p className="mt-3 flex items-center gap-2 rounded-xl border border-atencion bg-tarjeta p-3 text-atencion-texto">
          <HelpCircle aria-hidden="true" size={18} />{i.rotulo}
        </p>
      )}
      <AccionesEvento base={`/api/incidentes/${encodeURIComponent(i.id)}`} estado={vista?.estado ?? i.estado} puedeCerrar={false} csv={urlCsv({ incidenteId: i.id })} alHecho={recargar} />
      <div className={`mt-2 ${vista ? "grid items-start gap-4 lg:grid-cols-2" : ""}`}>
      {vista && <ResumenAlarma key={vista.id} vista={vista} alCambiar={recargar} soloMotivo />}
      <dl className={`grid grid-cols-1 gap-2 sm:grid-cols-2 ${vista ? "" : "md:grid-cols-4"}`}>
        <Cifra titulo="Clientes afectados" ayuda="Suma de los clientes que cayeron en todos los AP del incidente." detalle={vista ? `en línea: ${textoClientes(vista)}` : undefined}>{textoClientesIncidente(i.clientesAfectados)}</Cifra>
        <Cifra titulo="AP afectados" detalle={vista?.apTorre != null ? `de ${vista.apTorre} de la torre` : undefined}>{aps.length}</Cifra>
        {alcance === "torre" && (
          <Cifra titulo="Incidentes de la torre en 30 días" ayuda="Incluye este." detalle={<Link to={`/reportes?vista=avanzado&torre=${encodeURIComponent(i.clave)}`} className="underline underline-offset-2">Ver en Reportes</Link>}>
            {textoRepeticiones(i.repeticionesPrevias?.torre30d)}
          </Cifra>
        )}
        <Cifra titulo="Duración" detalle={i.finTs ? `terminó ${fechaLocal(i.finTs)}` : "sigue en curso"}>{formatearAntiguedad(((i.finTs ?? ahora) - i.inicioTs) / 1000)}</Cifra>
      </dl>
      </div>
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
                <tr key={a.id} className="border-t border-borde align-top hover:bg-fondo">
                  <th scope="row" className="px-2 py-1 text-left font-normal">
                    <Link to={a.to} className="font-medium underline underline-offset-2">{a.nombre}</Link>
                  </th>
                  <td className="whitespace-nowrap px-2 py-1">{a.clase}</td>
                  <td className="whitespace-nowrap px-2 py-1">{a.veces}</td>
                  <td className="numero px-2 py-1 text-right">{a.clientes}</td>
                  <td className="px-2 py-1"><PildoraEstado estado={a.estado} /></td>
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
