import { Link } from "react-router-dom";
import { AlertOctagon } from "lucide-react";
import Silueta from "./Silueta.jsx";

// Estados de una pantalla que pide datos: cargando, no encontrado (con enlace a Ahora) o error con Reintentar.
// Devuelve null cuando hay datos, para que la pantalla siga con su contenido.
export default function CargaApi({ datos, error, cargando, reintentar, queEs }) {
  if (error?.tipo === "no_encontrado") {
    return (
      <section>
        <h1 className="text-2xl font-semibold tracking-tight">{queEs} no encontrado</h1>
        <p className="mt-2 text-secundario">No existe o ya se eliminó por antigüedad.</p>
        <Link to="/" className="mt-3 inline-block underline underline-offset-2">Volver a Ahora</Link>
      </section>
    );
  }
  if (error) {
    return (
      <div role="alert" className="rounded-xl border border-critico bg-tarjeta p-4">
        <p className="flex items-center gap-2 font-medium text-critico-texto"><AlertOctagon aria-hidden="true" size={18} />No se pudo cargar: {error.message}</p>
        <button type="button" onClick={reintentar} className="mt-3 boton">Reintentar</button>
      </div>
    );
  }
  if (cargando || !datos) {
    return <Silueta />;
  }
  return null;
}
