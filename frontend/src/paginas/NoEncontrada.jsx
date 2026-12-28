import { Link } from "react-router-dom";
import { SearchX } from "lucide-react";

export default function NoEncontrada() {
  return (
    <section className="mx-auto mt-8 max-w-md tarjeta p-6 text-center">
      <SearchX aria-hidden="true" size={32} className="mx-auto text-secundario" />
      <h1 className="mt-2 text-2xl font-semibold tracking-tight">Página no encontrada</h1>
      <p className="mt-1 text-secundario">La dirección no corresponde a ninguna pantalla.</p>
      <Link to="/" className="mt-3 boton">Volver a Ahora</Link>
    </section>
  );
}
