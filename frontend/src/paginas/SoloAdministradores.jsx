import { Link } from "react-router-dom";
import { ShieldAlert } from "lucide-react";

// Lo que ve un operador que abre una pantalla de administrador (el backend igual responde 403).
export default function SoloAdministradores() {
  return (
    <section className="mx-auto mt-8 max-w-md rounded-xl border border-borde bg-tarjeta p-6 text-center">
      <ShieldAlert aria-hidden="true" size={32} className="mx-auto text-atencion-texto" />
      <h1 className="mt-2 text-xl font-semibold">Solo administradores</h1>
      <p className="mt-1 text-secundario">Tu usuario no tiene permiso para ver esta pantalla.</p>
      <Link to="/" className="mt-3 inline-flex min-h-11 items-center rounded border border-borde px-3 text-sm hover:bg-fondo sm:min-h-9">Volver a Ahora</Link>
    </section>
  );
}
