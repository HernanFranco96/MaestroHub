import { RANGOS } from "../utils/ap.js";

const NOMBRES = { "6h": "6 h", "24h": "24 h", "7d": "7 d", "10d": "10 d" };

// Grupo de botones con aria-pressed. El rango vive en la URL (?rango=24h), lo guarda quien lo usa.
export default function SelectorRango({ valor, alCambiar }) {
  return (
    <div role="group" aria-label="Rango de tiempo" className="inline-flex overflow-hidden rounded-lg border border-borde bg-tarjeta">
      {Object.keys(RANGOS).map((r) => (
        <button key={r} type="button" aria-pressed={valor === r} onClick={() => alCambiar(r)}
          className={`min-h-11 border-l border-borde px-3 text-sm first:border-l-0 sm:min-h-9 ${valor === r ? "bg-acento font-semibold text-sobre-acento" : "hover:bg-fondo"}`}>
          {NOMBRES[r]}
        </button>
      ))}
    </div>
  );
}
