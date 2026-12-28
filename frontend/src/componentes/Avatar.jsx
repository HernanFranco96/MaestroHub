import { iniciales } from "../utils/usuarios.js";

// Círculo con las iniciales. Es solo un adorno: el nombre va siempre escrito al lado.
export default function Avatar({ nombre, className = "size-9 text-sm" }) {
  return <span aria-hidden="true" className={`inline-flex shrink-0 items-center justify-center rounded-full bg-g-media-fondo font-semibold text-g-media-texto ${className}`}>{iniciales(nombre)}</span>;
}
