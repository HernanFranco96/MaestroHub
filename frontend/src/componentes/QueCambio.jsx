import { AlertTriangle, CheckCircle2, Clock, HelpCircle, OctagonAlert } from "lucide-react";
import { fechaLocal, filasCambios, filasEvidencia, textoFueraDeLoNormal } from "../utils/evento.js";
import Ayuda from "./Ayuda.jsx";
import Etiqueta from "./Etiqueta.jsx";

const ICONO_ESTADO = {
  normal: { Icono: CheckCircle2, color: "text-normal-texto" },
  fuera: { Icono: AlertTriangle, color: "text-atencion-texto" },
  sin_referencia: { Icono: HelpCircle, color: "text-sin-datos" },
  viejo: { Icono: Clock, color: "text-atencion-texto" },
};
const COLUMNAS = ["Valor", "Antes", "Inicio", "Después", "Normal", "Antigüedad", "Estado"];

// Valores del AP antes, al inicio y después, contra su rango normal; todo valor lleva su antigüedad. Los datos viejos se dicen como tales.
function TablaValores({ evidencia }) {
  const filas = filasEvidencia(evidencia);
  const cambios = filasCambios(evidencia);
  return (
    <div className="mt-2 space-y-3">
      <p className="text-sm">{textoFueraDeLoNormal(evidencia)}</p>
      <div className="overflow-x-auto rounded-lg border border-borde">
        <table className="w-full text-left text-sm">
          <caption className="solo-lector">Valores del AP antes, al inicio y después del evento, contra su rango normal</caption>
          <thead className="text-secundario"><tr>{COLUMNAS.map((c) => <th key={c} scope="col" className="px-3 py-2 font-medium">{c}</th>)}</tr></thead>
          <tbody>
            {filas.map((f) => {
              const { Icono, color } = ICONO_ESTADO[f.estado] ?? ICONO_ESTADO.sin_referencia;
              return (
                <tr key={f.campo} className="border-t border-borde">
                  <th scope="row" title={f.titulo ?? undefined} className="px-3 py-2 font-medium">{f.nombre}</th>
                  <td className="numero px-3 py-2">{f.antes}</td>
                  <td className="numero px-3 py-2">{f.inicio}</td>
                  <td className="numero px-3 py-2">{f.despues}</td>
                  <td className="numero px-3 py-2">{f.normal}</td>
                  <td className={`px-3 py-2 ${f.viejo ? "text-atencion-texto" : ""}`}>{f.antiguedad}</td>
                  <td className={`px-3 py-2 ${color}`}><span className="inline-flex items-center gap-1.5"><Icono aria-hidden="true" size={14} />{f.estadoTexto}</span></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div>
        <h3 className="text-sm font-medium">Cambios discretos antes del inicio</h3>
        {cambios.length === 0 ? <p className="mt-1 text-sm text-secundario">Sin cambios en frecuencia, ancho de canal, potencia, firmware, GPS ni DFS.</p> : (
          <ul className="mt-1 rounded-lg border border-borde">
            {cambios.map((c) => (
              <li key={`${c.titulo ?? c.nombre}-${c.ts}`} className="border-t border-borde px-3 py-2 text-sm first:border-t-0">
                <span title={c.titulo ?? undefined} className="font-medium">{c.nombre}</span>: {c.antes} a {c.despues}
                <span className="numero text-secundario"> ({fechaLocal(c.ts)})</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

// "Qué cambió": etiquetas cortas (con ícono y texto) y, plegada, la tabla completa de evidencia del episodio elegido.
// episodios: [{ numero, episodio }] con evidencia; elegido: el de esa lista que se ve; ocultos: hay episodios sin detalle.
export default function QueCambio({ etiquetas, evidencia, episodios, elegido, alElegir, ocultos }) {
  return (
    <section aria-labelledby="titulo-cambio" className="rounded-xl border border-borde bg-tarjeta p-4">
      <h2 id="titulo-cambio" className="flex items-center gap-1 text-base font-semibold">
        Qué cambió
        <Ayuda texto="Valores fuera de su rango normal y cambios que coinciden en el tiempo con la alarma. Solo marcan coincidencias: no explican por qué pasó." />
      </h2>
      {episodios.length > 1 && (
        <p className="mt-2 flex flex-wrap items-center gap-2 text-sm">
          <label htmlFor="episodio">Episodio</label>
          <select id="episodio" value={elegido} onChange={(ev) => alElegir(Number(ev.target.value))} className="min-h-11 rounded border border-borde bg-tarjeta px-2 sm:min-h-9">
            {episodios.map((o) => <option key={o.episodio.inicioTs} value={o.episodio.inicioTs}>{o.numero}. {fechaLocal(o.episodio.inicioTs)}</option>)}
          </select>
          {ocultos && <span className="text-secundario">Los episodios del medio no conservan el detalle.</span>}
        </p>
      )}
      {etiquetas.length > 0 ? (
        <ul className="mt-2 flex flex-wrap gap-2">
          {etiquetas.map((e, i) => (
            <li key={`${i}-${e.texto}`}><Etiqueta tono={e.tono} icono={e.tono === "critico" ? OctagonAlert : AlertTriangle}>{e.texto}</Etiqueta></li>
          ))}
        </ul>
      ) : (
        <p className="mt-2 text-sm text-secundario">{evidencia ? "Ningún valor fuera de lo normal ni cambios en el AP." : "Sin detalle conservado de este episodio."}</p>
      )}
      {evidencia ? (
        <details className="mt-3">
          <summary className="inline-flex min-h-11 cursor-pointer items-center text-sm underline underline-offset-2 sm:min-h-9">Ver valores del AP al inicio</summary>
          <TablaValores evidencia={evidencia} />
        </details>
      ) : (
        <p className="mt-2 rounded-lg border border-borde bg-fondo p-3 text-sm text-secundario">detalle no conservado</p>
      )}
    </section>
  );
}
