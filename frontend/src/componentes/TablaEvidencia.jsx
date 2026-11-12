import { AlertTriangle, CheckCircle2, Clock, HelpCircle } from "lucide-react";
import { fechaLocal, filasCambios, filasEvidencia, filasSm, resumenClientes } from "../utils/evento.js";

const ICONO_ESTADO = {
  normal: { Icono: CheckCircle2, color: "text-normal-texto" },
  fuera: { Icono: AlertTriangle, color: "text-atencion-texto" },
  sin_referencia: { Icono: HelpCircle, color: "text-sin-datos" },
  viejo: { Icono: Clock, color: "text-atencion-texto" },
};

const COLUMNAS = ["Valor", "Antes", "Inicio", "Después", "Normal", "Antigüedad", "Estado"];

function ListaSm({ evidencia, abierto }) {
  const { filas, colapsada, parcial } = filasSm(evidencia, abierto);
  const tabla = (
    <table className="w-full text-left text-sm">
      <thead className="text-secundario"><tr><th className="px-3 py-1">MAC</th><th className="px-3 py-1">Motivo</th><th className="px-3 py-1">Volvió a los</th></tr></thead>
      <tbody>
        {filas.map((c) => (
          <tr key={c.mac} className="border-t border-borde">
            <td className="numero px-3 py-1">{c.mac}</td><td className="px-3 py-1">{c.motivo}</td><td className="numero px-3 py-1">{c.volvio}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
  return (
    <section aria-labelledby="titulo-sm" className="mt-6">
      <h2 id="titulo-sm" className="text-lg font-semibold">Clientes afectados</h2>
      <p className="mt-1 text-sm">Cantidad: <span className="numero">{resumenClientes(evidencia)}</span></p>
      {parcial && <p className="mt-1 text-sm text-atencion-texto">detalle de clientes parcial</p>}
      {filas.length > 0 && (
        <div className="mt-2 overflow-x-auto rounded border border-borde bg-tarjeta">
          {colapsada ? (
            <details><summary className="cursor-pointer px-3 py-2 text-sm">Mostrar la lista de {filas.length} clientes</summary>{tabla}</details>
          ) : tabla}
        </div>
      )}
    </section>
  );
}

// Tabla comparativa del evento. Todo valor lleva su antigüedad respecto del inicio; un dato viejo se dice como tal.
export default function TablaEvidencia({ evidencia, abierto = false }) {
  if (!evidencia) {
    return <p className="mt-2 rounded border border-borde bg-tarjeta p-3 text-sm text-secundario">detalle no conservado</p>;
  }
  const filas = filasEvidencia(evidencia);
  const cambios = filasCambios(evidencia);
  return (
    <>
      <section aria-labelledby="titulo-evidencia" className="mt-6">
        <h2 id="titulo-evidencia" className="text-lg font-semibold">Valores del AP al inicio</h2>
        <div className="mt-2 overflow-x-auto rounded border border-borde bg-tarjeta">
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
      </section>
      <section aria-labelledby="titulo-cambios" className="mt-6">
        <h2 id="titulo-cambios" className="text-lg font-semibold">Cambios discretos antes del inicio</h2>
        {cambios.length === 0 ? <p className="mt-1 text-sm text-secundario">Sin cambios en frecuencia, ancho de canal, potencia, firmware, GPS ni DFS.</p> : (
          <ul className="mt-2 rounded border border-borde bg-tarjeta">
            {cambios.map((c) => (
              <li key={`${c.titulo ?? c.nombre}-${c.ts}`} className="border-t border-borde px-3 py-2 text-sm first:border-t-0">
                <span title={c.titulo ?? undefined} className="font-medium">{c.nombre}</span>: {c.antes} a {c.despues}
                <span className="numero text-secundario"> ({fechaLocal(c.ts)})</span>
              </li>
            ))}
          </ul>
        )}
      </section>
      <ListaSm evidencia={evidencia} abierto={abierto} />
    </>
  );
}
