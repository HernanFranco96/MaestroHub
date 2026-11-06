import { Link } from "react-router-dom";
import { fechaLocal, textoInicio } from "../utils/evento.js";

// Eventos del AP en el rango, con el mismo número (E1, E2...) que sus marcas en los gráficos.
export default function ListaEventosAp({ marcas }) {
  return (
    <section aria-labelledby="titulo-eventos-ap" className="mt-6">
      <h2 id="titulo-eventos-ap" className="text-lg font-semibold">Eventos de este AP en el rango</h2>
      {marcas.length === 0 ? (
        <p className="mt-2 rounded border border-borde bg-tarjeta p-3 text-sm">Sin eventos en este rango.</p>
      ) : (
        <ul className="mt-2 rounded border border-borde bg-tarjeta">
          {marcas.map((m) => (
            <li key={m.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 border-t border-borde px-3 py-2 first:border-t-0">
              <span className="numero font-semibold">{m.etiqueta}</span>
              <Link to={`/eventos/${encodeURIComponent(m.id)}`} className="underline underline-offset-2">{m.texto.replace(/^E\d+: /, "")}</Link>
              <span className="numero text-sm text-secundario">{textoInicio(m.inicioTs, m.inicioIncierto === true)}{m.finTs ? ` a ${fechaLocal(m.finTs)}` : " en adelante"}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
