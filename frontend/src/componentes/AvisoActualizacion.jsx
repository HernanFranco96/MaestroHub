import { AlertTriangle } from "lucide-react";
import { textoAvisoActualizacion } from "../utils/frescura.js";

// Aviso chico cuando una recarga falló y se siguen viendo los datos anteriores.
export default function AvisoActualizacion({ errorRecarga, actualizadoTs, className = "" }) {
  if (!errorRecarga) return null;
  return (
    <p role="status" className={`flex items-center gap-1.5 text-xs text-critico-texto ${className}`}>
      <AlertTriangle aria-hidden="true" size={14} />{textoAvisoActualizacion(actualizadoTs)}
    </p>
  );
}
