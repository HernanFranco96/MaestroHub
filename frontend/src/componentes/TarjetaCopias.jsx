import Ayuda from "./Ayuda.jsx";
import Etiqueta from "./Etiqueta.jsx";
import { useApi } from "../hooks/useApi.js";
import { fechaHora } from "../utils/ajustes.js";
import { estadoCopias, pesoCopia, tipoCopia } from "../utils/copias.js";

// Ajustes: cómo salió la última copia de la base. Sin copias configuradas no se muestra.
export default function TarjetaCopias() {
  const { datos, error, reintentar } = useApi("/api/copias");
  const e = estadoCopias(datos);
  if (!e && !error) return null;
  const buena = datos?.ultimaBuena;
  return (
    <section aria-labelledby="titulo-copias" className="mt-6">
      <h2 id="titulo-copias" className="flex items-center gap-1 text-lg font-semibold">
        Copia de la base de datos
        <Ayuda texto="Se hace sola todas las madrugadas; los domingos, completa. Queda en el mismo servidor que la base: cubre un borrado o un error, no una falla del disco." />
      </h2>
      <div className="mt-2 tarjeta p-4 text-sm">
        {error ? (
          <p role="alert" className="flex flex-wrap items-center gap-2 text-critico-texto">No se pudo consultar: {error.message}<button type="button" className="boton" onClick={reintentar}>Reintentar</button></p>
        ) : (
          <>
            <Etiqueta tono={e.tono}>{e.titulo}</Etiqueta>
            {datos.estado === "error" && <p className="mt-2 text-critico-texto">Último intento, <span className="numero">{fechaHora(datos.intento.ts)}</span>: {datos.intento.detalle}</p>}
            <p className="mt-2">
              {buena ? <>Última copia buena: <span className="numero">{fechaHora(buena.ts)}</span> · {pesoCopia(buena.bytes)} · {tipoCopia(buena.tipo)}</> : "Todavía no hay ninguna copia buena."}
            </p>
          </>
        )}
      </div>
    </section>
  );
}
