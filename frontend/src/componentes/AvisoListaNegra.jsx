import { EyeOff } from "lucide-react";

// Un AP en lista negra se ve solo por enlace directo (así un administrador puede sacarlo desde Ajustes).
export default function AvisoListaNegra() {
  return (
    <p className="mt-2 flex items-center gap-1.5 text-sm text-atencion-texto">
      <EyeOff aria-hidden="true" size={16} className="shrink-0" />En lista negra: no se muestra ni se cuenta.
    </p>
  );
}
