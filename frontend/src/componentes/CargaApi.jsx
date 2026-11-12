import { Link } from "react-router-dom";
import { AlertOctagon, Loader2 } from "lucide-react";

// Estados de una pantalla que pide datos: cargando, no encontrado (con enlace a Ahora) o error con Reintentar.
// Devuelve null cuando hay datos, para que la pantalla siga con su contenido.
export default function CargaApi({ datos, error, cargando, reintentar, queEs }) {
  if (error?.tipo === "no_encontrado") {
    return (
      <section>
        <h1 className="text-xl font-semibold">{queEs} no encontrado</h1>
        <p className="mt-2 text-secundario">No existe o ya se eliminó por antigüedad.</p>
        <Link to="/" className="mt-3 inline-block underline underline-offset-2">Volver a Ahora</Link>
      </section>
    );
  }
  if (error) {
    return (
      <div role="alert" className="rounded-xl border border-critico bg-tarjeta p-4">
        <p className="flex items-center gap-2 font-medium text-critico-texto"><AlertOctagon aria-hidden="true" size={18} />No se pudo cargar: {error.message}</p>
        <button type="button" onClick={reintentar} className="mt-3 min-h-11 rounded border border-borde px-3 text-sm sm:min-h-9">Reintentar</button>
      </div>
    );
  }
  if (cargando || !datos) {
    return <p role="status" className="flex items-center gap-2 text-secundario"><Loader2 aria-hidden="true" size={16} className="animate-spin" />Cargando</p>;
  }
  return null;
}
