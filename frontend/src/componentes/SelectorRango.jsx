import { RANGOS } from "../utils/ap.js";

const NOMBRES = { "6h": "6 h", "24h": "24 h", "7d": "7 d", "10d": "10 d" };

// Grupo de botones con aria-pressed. El rango vive en la URL (?rango=24h), lo guarda quien lo usa.
export default function SelectorRango({ valor, alCambiar }) {
  return (
    <div role="group" aria-label="Rango de tiempo" className="segmentos">
      {Object.keys(RANGOS).map((r) => (
        <button key={r} type="button" aria-pressed={valor === r} onClick={() => alCambiar(r)}>{NOMBRES[r]}</button>
      ))}
    </div>
  );
}
