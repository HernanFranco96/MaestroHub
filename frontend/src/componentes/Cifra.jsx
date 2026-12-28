// Tarjeta de una cifra: título pequeño, valor grande y un detalle opcional. Va dentro de un <dl>.
// ayuda: texto corto para el botón "Ayuda" junto al título.
import Ayuda from "./Ayuda.jsx";

export default function Cifra({ titulo, children, detalle, ayuda, sinDatos = false }) {
  return (
    <div className="tarjeta px-4 py-3">
      <dt className="flex items-center gap-1 text-sm text-secundario">{titulo}{ayuda && <Ayuda texto={ayuda} />}</dt>
      <dd className={`numero text-[1.75rem] leading-tight font-semibold ${sinDatos ? "text-sin-datos" : ""}`}>{children}</dd>
      {detalle && <dd className="text-xs text-secundario">{detalle}</dd>}
    </div>
  );
}
