import { useId, useState } from "react";
import { Info } from "lucide-react";

// Botón "i" con ayuda corta. Se abre con foco, mouse o toque; Escape la cierra. Reemplaza los párrafos de ayuda.
export default function Ayuda({ texto }) {
  const id = useId();
  const [fijo, setFijo] = useState(false);
  const [sobre, setSobre] = useState(false);
  const abierto = fijo || sobre;
  return (
    <span
      className="relative inline-flex"
      onMouseEnter={() => setSobre(true)}
      onMouseLeave={() => setSobre(false)}
    >
      <button
        type="button"
        aria-label="Ayuda"
        aria-describedby={abierto ? id : undefined}
        aria-expanded={abierto}
        onClick={() => setFijo((v) => !v)}
        onBlur={() => setFijo(false)}
        onKeyDown={(e) => { if (e.key === "Escape") { setFijo(false); setSobre(false); } }}
        className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-full text-secundario hover:text-texto md:min-h-6 md:min-w-6"
      >
        <Info aria-hidden="true" size={16} />
      </button>
      <span
        id={id}
        role="tooltip"
        hidden={!abierto}
        className="absolute left-0 top-full z-20 mt-1 w-64 max-w-[calc(100vw-2rem)] rounded-lg border border-borde bg-tarjeta p-2 text-xs font-normal normal-case text-texto shadow-flotante"
      >
        {texto}
      </span>
    </span>
  );
}
