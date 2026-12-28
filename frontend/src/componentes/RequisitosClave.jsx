import { Check, Circle } from "lucide-react";
import { MIN_CLAVE } from "../utils/usuarios.js";

// Qué falta para que la contraseña nueva sirva, al día mientras se escribe.
export default function RequisitosClave({ clave, repetir }) {
  const items = [[`${MIN_CLAVE} caracteres o más`, clave.length >= MIN_CLAVE], ["Las dos coinciden", clave !== "" && clave === repetir]];
  return (
    <ul aria-label="Requisitos de la contraseña" className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
      {items.map(([texto, ok]) => {
        const Icono = ok ? Check : Circle;
        return (
          <li key={texto} className={`flex items-center gap-1.5 ${ok ? "text-normal-texto" : "text-secundario"}`}>
            <Icono aria-hidden="true" size={14} />{texto}<span className="solo-lector">{ok ? ": listo" : ": falta"}</span>
          </li>
        );
      })}
    </ul>
  );
}
