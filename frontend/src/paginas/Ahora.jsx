import { useOutletContext } from "react-router-dom";
import { AlertOctagon, EyeOff, Loader2 } from "lucide-react";
import Ayuda from "../componentes/Ayuda.jsx";
import Cifra from "../componentes/Cifra.jsx";
import AlarmasAbiertas from "../componentes/AlarmasAbiertas.jsx";
import GrillaAps from "../componentes/GrillaAps.jsx";
import { useEstadoFrescura } from "../hooks/useTiempoReal.js";
import { avisoCeguera, resumenVista } from "../utils/ahora.js";

// Pantalla principal. Estado en vivo desde Marco (useOutletContext). Con frescura "sin_datos" ninguna cifra ni celda
// se presenta como vigente.
export default function Ahora() {
  const { conectado, ronda, alarmas, error, recargar } = useOutletContext();
  const frescura = useEstadoFrescura(ronda?.ultimaTs ?? null, conectado);

  if (!ronda) {
    return error ? (
      <div role="alert" className="rounded-xl border border-critico bg-tarjeta p-4">
        <p className="flex items-center gap-2 font-medium text-critico-texto">
          <AlertOctagon aria-hidden="true" size={18} />
          No se pudo cargar la pantalla: {error.message}
        </p>
        <button type="button" onClick={recargar} className="mt-3 min-h-11 rounded border border-borde px-3 text-sm sm:min-h-9">Reintentar</button>
      </div>
    ) : (
      <p role="status" className="flex items-center gap-2 text-secundario"><Loader2 aria-hidden="true" size={16} className="animate-spin" />Cargando</p>
    );
  }

  const vigente = frescura === "vigente";
  const conDatos = frescura !== "sin_datos";
  const aviso = avisoCeguera(ronda, ronda.salud);

  return (
    <div>
      <h1 className="flex items-center gap-1 text-xl font-semibold">Ahora<Ayuda texto="Estado de los AP ePMP en la última ronda: cifras, alarmas abiertas y la grilla de la última hora." /></h1>
      {error && (
        <p role="alert" className="mt-2 flex items-center gap-2 text-sm text-critico-texto">
          <AlertOctagon aria-hidden="true" size={16} />
          No se pudo actualizar: {error.message}
        </p>
      )}
      {aviso && (
        <div role="alert" className="mt-3 flex items-start gap-2 rounded-xl border border-critico bg-tarjeta p-3">
          <EyeOff aria-hidden="true" size={18} className="mt-0.5 shrink-0 text-critico-texto" />
          <p className="font-medium text-critico-texto">{aviso.texto}</p>
        </div>
      )}
      <dl className="mt-3 grid grid-cols-2 gap-2 md:grid-cols-4">
        {resumenVista(ronda.resumen, conDatos).map((t) => (
          <Cifra key={t.clave} titulo={t.etiqueta} sinDatos={t.valor === "sin datos"}>{t.valor}</Cifra>
        ))}
      </dl>
      <AlarmasAbiertas alarmas={alarmas} sinContacto={ronda.sinContactoProlongado} vigente={vigente} recargar={recargar} />
      <GrillaAps grilla={ronda.grilla} vigente={conDatos} />
    </div>
  );
}
