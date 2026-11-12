import { Link } from "react-router-dom";
import { duracion, fechaLocal, textoInicio } from "../utils/evento.js";

// Línea de tiempo compacta: una fila por episodio o evento, con inicio, fin y duración en hora local.
// items: [{ clave, inicioTs, finTs, titulo, nota, to }]
export default function LineaTiempo({ items, etiqueta }) {
  if (!items?.length) return <p className="text-sm text-secundario">Sin episodios registrados.</p>;
  return (
    <ol aria-label={etiqueta} className="rounded-xl border border-borde bg-tarjeta">
      {items.map((it) => (
        <li key={it.clave} className="flex flex-wrap items-baseline gap-x-4 gap-y-1 border-t border-borde px-3 py-2 first:border-t-0">
          <span className="numero text-sm">
            {textoInicio(it.inicioTs, it.inicioIncierto === true)} <span className="text-secundario">a</span> {it.finTs ? fechaLocal(it.finTs) : "sin fin"}
          </span>
          {it.inicioIncierto !== true && <span className="text-sm text-secundario">{duracion(it.inicioTs, it.finTs)}</span>}
          {it.to ? <Link to={it.to} className="font-medium underline underline-offset-2">{it.titulo}</Link> : <span className="font-medium">{it.titulo}</span>}
          {it.nota && <span className="text-sm text-sin-datos">{it.nota}</span>}
        </li>
      ))}
    </ol>
  );
}
