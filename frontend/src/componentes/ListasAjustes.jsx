import { Plus, Trash2 } from "lucide-react";
import Ayuda from "./Ayuda.jsx";
import { MensajeError } from "./CampoAjuste.jsx";
import { borde, CLASE_CAMPO, MAX_EXCLUIDOS } from "../utils/ajustes.js";

const FILA_VACIA = { modelo: "", caidaPct: "", caidaMin: "" };

// Umbrales propios de algunos modelos: reemplazan solo la caída mínima en % y en clientes de los AP de ese modelo.
export function TablaModelos({ modelos, errores, onCambio }) {
  const cambiar = (i, k, v) => onCambio(modelos.map((f, j) => (j === i ? { ...f, [k]: v } : f)));
  const celda = (i, k, etiqueta, ancho) => {
    const id = `modelo-${i}-${k}`;
    const error = errores[`modelo.${i}.${k}`];
    return (
      <td className="px-2 py-1 align-top">
        <input
          id={id} type="text" inputMode={k === "modelo" ? "text" : "numeric"} autoComplete="off" aria-label={`${etiqueta}, fila ${i + 1}`}
          value={modelos[i][k]} aria-invalid={Boolean(error)} aria-describedby={error ? `${id}-error` : undefined}
          onChange={(e) => cambiar(i, k, e.target.value)} placeholder={k === "modelo" ? "Ej.: ePMP 3000" : "como general"}
          className={`${CLASE_CAMPO} ${ancho} ${borde(error)}`}
        />
        <MensajeError id={`${id}-error`} texto={error} />
      </td>
    );
  };
  return (
    <section aria-labelledby="titulo-modelos" className="mt-8">
      <h2 id="titulo-modelos" className="flex items-center gap-1 text-lg font-semibold">
        Umbrales por modelo
        <Ayuda texto="Para los AP de un modelo que necesite otra sensibilidad. El nombre debe ser igual al que informa el equipo. Lo que se deje vacío usa el valor general." />
      </h2>
      <MensajeError id="error-modelos" texto={errores.modelos} />
      <div className="mt-2 overflow-x-auto rounded-xl border border-borde bg-tarjeta">
        <table className="w-full border-collapse text-sm">
          <caption className="solo-lector">Umbrales por modelo</caption>
          <thead>
            <tr className="text-left text-secundario">
              <th scope="col" className="px-2 py-1 font-normal">Modelo</th>
              <th scope="col" className="px-2 py-1 font-normal">Caída mínima (%)</th>
              <th scope="col" className="px-2 py-1 font-normal">Clientes que deben perderse</th>
              <th scope="col" className="px-2 py-1 font-normal"><span className="solo-lector">Quitar</span></th>
            </tr>
          </thead>
          <tbody>
            {modelos.map((f, i) => (
              <tr key={i} className="border-t border-borde">
                {celda(i, "modelo", "Modelo", "w-44")}
                {celda(i, "caidaPct", "Caída mínima en %", "numero w-24 text-right")}
                {celda(i, "caidaMin", "Clientes que deben perderse", "numero w-24 text-right")}
                <td className="px-2 py-1 align-top">
                  <button type="button" onClick={() => onCambio(modelos.filter((_, j) => j !== i))} aria-label={`Quitar la fila ${i + 1}`}
                    className="inline-flex min-h-11 min-w-11 items-center justify-center rounded border border-borde hover:bg-fondo sm:min-h-9 sm:min-w-9">
                    <Trash2 aria-hidden="true" size={16} />
                  </button>
                </td>
              </tr>
            ))}
            {modelos.length === 0 && <tr><td colSpan={4} className="px-2 py-2 text-secundario">Ningún modelo tiene umbrales propios.</td></tr>}
          </tbody>
        </table>
      </div>
      <button type="button" onClick={() => onCambio([...modelos, FILA_VACIA])}
        className="mt-2 inline-flex min-h-11 items-center gap-1.5 rounded border border-borde px-3 text-sm hover:bg-tarjeta sm:min-h-9">
        <Plus aria-hidden="true" size={16} />Agregar modelo
      </button>
    </section>
  );
}

// Equipos que no se evalúan: no generan eventos, pero sus muestras se siguen guardando y se ven marcadas como excluidas.
export function CajaExcluidos({ texto, error, onCambio }) {
  return (
    <section aria-labelledby="titulo-excluidos" className="mt-8">
      <h2 id="titulo-excluidos" className="flex items-center gap-1 text-lg font-semibold">
        Equipos excluidos
        <Ayuda texto={`Estos AP no generan eventos ni alarmas y los eventos que tengan abiertos se cierran como excluidos. Sus datos se siguen guardando y se ven marcados. Hasta ${MAX_EXCLUIDOS}.`} />
      </h2>
      <p className="text-sm text-secundario">Un equipo por línea o separados por comas, con su MAC (AA:BB:CC:DD:EE:FF).</p>
      <label htmlFor="ajuste-excluidos" className="mt-2 block text-sm font-medium">MAC de los equipos excluidos</label>
      <textarea
        id="ajuste-excluidos" rows={5} value={texto} spellCheck={false} autoComplete="off"
        aria-invalid={Boolean(error)} aria-describedby={error ? "error-excluidos" : undefined}
        onChange={(e) => onCambio(e.target.value)}
        className={`mt-1 w-full max-w-md rounded border bg-fondo px-2 py-1 font-mono text-sm text-texto ${borde(error)}`}
      />
      <MensajeError id="error-excluidos" texto={error} />
    </section>
  );
}
