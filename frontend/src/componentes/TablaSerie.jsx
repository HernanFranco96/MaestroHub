import { filasTabla } from "../utils/ap.js";
import { fechaLocal, textoValor } from "../utils/evento.js";

// Los mismos datos del gráfico en tabla (alternativa para lector de pantalla y para copiar valores).
export default function TablaSerie({ titulo, filas, columnas }) {
  const tabla = filasTabla(filas);
  return (
    <details className="text-sm">
      <summary className="min-h-11 cursor-pointer py-2 sm:min-h-9">{titulo}</summary>
      {tabla.recortada && <p className="text-secundario">Se muestran solo las últimas {tabla.filas.length} filas de {filas.length}.</p>}
      <div className="mt-1 max-h-72 overflow-auto rounded-lg border border-borde">
        <table className="w-full border-collapse">
          <caption className="solo-lector">{titulo}</caption>
          <thead>
            <tr className="text-left text-secundario">
              <th scope="col" className="sticky top-0 bg-tarjeta px-2 py-1 font-normal">Fecha y hora</th>
              {columnas.map((c) => <th key={c.clave} scope="col" className="sticky top-0 bg-tarjeta px-2 py-1 text-right font-normal">{c.nombre}</th>)}
            </tr>
          </thead>
          <tbody>
            {tabla.filas.map((f) => (
              <tr key={f.ts} className="border-t border-borde">
                <th scope="row" className="px-2 py-1 text-left font-normal">{fechaLocal(f.ts)}</th>
                {columnas.map((c) => <td key={c.clave} className="numero px-2 py-1 text-right">{c.formato ? c.formato(f[c.clave]) : textoValor(f[c.clave])}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}
