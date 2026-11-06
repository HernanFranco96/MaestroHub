import { AlertOctagon } from "lucide-react";
import { borde, CLASE_CAMPO } from "../utils/ajustes.js";

// Mensaje de error junto al campo; el campo apunta a él con aria-describedby.
export function MensajeError({ id, texto }) {
  if (!texto) return null;
  return (
    <p id={id} className="mt-1 flex items-start gap-1.5 text-sm text-critico-texto">
      <AlertOctagon aria-hidden="true" size={16} className="mt-0.5 shrink-0" />
      <span>{texto}</span>
    </p>
  );
}

// Un umbral: etiqueta visible, número con su unidad, qué efecto tiene y el error si lo hay.
export default function CampoAjuste({ campo, valor, error, onCambio }) {
  const id = `ajuste-${campo.clave}`;
  return (
    <div className="grid gap-1 py-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] sm:gap-4">
      <div>
        <label htmlFor={id} className="font-medium">{campo.etiqueta}</label>
        <div className="mt-1 flex items-center gap-2">
          <input
            id={id} type="text" inputMode="numeric" autoComplete="off" value={valor}
            aria-invalid={Boolean(error)} aria-describedby={`${id}-efecto${error ? ` ${id}-error` : ""}`}
            onChange={(e) => onCambio(campo.clave, e.target.value)}
            className={`${CLASE_CAMPO} numero w-24 text-right ${borde(error)}`}
          />
          <span className="text-sm text-secundario">{campo.unidad}</span>
        </div>
        <MensajeError id={`${id}-error`} texto={error} />
      </div>
      <p id={`${id}-efecto`} className="text-sm text-secundario">
        {campo.efecto} <span className="whitespace-nowrap">Valores permitidos: {campo.min} a {campo.max}{campo.unidad === "min" ? " minutos" : ""}.</span>
      </p>
    </div>
  );
}
