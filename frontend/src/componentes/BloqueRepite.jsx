import { Link } from "react-router-dom";

// "¿Se repite?": cuántas veces pasó lo mismo en los últimos 30 días, con enlace para verlas.
// filas: [{ etiqueta, valor, enlace, to }]
export default function BloqueRepite({ filas }) {
  return (
    <section aria-labelledby="titulo-repite" className="mt-6">
      <h2 id="titulo-repite" className="text-lg font-semibold">¿Se repite?</h2>
      <ul className="mt-2 rounded border border-borde bg-tarjeta">
        {filas.map((f) => (
          <li key={f.etiqueta} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 border-t border-borde px-3 py-2 first:border-t-0">
            <span className="text-sm">{f.etiqueta}:</span>
            <span className="numero font-semibold">{f.valor}</span>
            <Link to={f.to} className="text-sm underline underline-offset-2">{f.enlace}</Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
