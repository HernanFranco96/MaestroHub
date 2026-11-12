import { describirCambio, fechaHora } from "../utils/ajustes.js";

// Últimos cambios: quién, cuándo y qué. Viene del servidor, del más reciente al más antiguo.
export default function HistorialAjustes({ historial }) {
  return (
    <section aria-labelledby="titulo-historial" className="mt-8">
      <h2 id="titulo-historial" className="text-lg font-semibold">Cambios recientes</h2>
      {historial.length === 0 ? (
        <p className="mt-2 text-sm text-secundario">Todavía no se cambió nada: se usan los valores iniciales.</p>
      ) : (
        <ol className="mt-2 divide-y divide-borde rounded-xl border border-borde bg-tarjeta text-sm">
          {historial.map((h) => (
            <li key={h._id ?? `${h.ts}-${h.usuario}`} className="px-3 py-2">
              <p><b>{h.usuario}</b> <span className="text-secundario">· {fechaHora(h.ts)}</span></p>
              <ul className="mt-1 list-disc pl-5">
                {describirCambio(h).map((linea) => <li key={linea}>{linea}</li>)}
              </ul>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
