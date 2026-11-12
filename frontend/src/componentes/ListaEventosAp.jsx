import { Link } from "react-router-dom";
import { CheckCircle2, Siren } from "lucide-react";
import { fechaLocal, textoInicio } from "../utils/evento.js";
import Etiqueta from "./Etiqueta.jsx";

// Alarmas del AP en el rango, con el mismo número (E1, E2...) que sus franjas en los gráficos.
// Una alarma guardada tiene el mismo id que su evento: el enlace va a /alarmas/:id.
export default function ListaEventosAp({ marcas }) {
  return (
    <section aria-labelledby="titulo-eventos-ap" className="rounded-xl border border-borde bg-tarjeta p-4">
      <h2 id="titulo-eventos-ap" className="text-base font-semibold">Alarmas de este AP</h2>
      {marcas.length === 0 ? (
        <p className="mt-2 text-sm text-secundario">Sin alarmas en este rango.</p>
      ) : (
        <ul className="mt-2">
          {marcas.map((m) => (
            <li key={m.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-borde py-2 first:border-t-0">
              <span className="numero w-8 font-semibold">{m.etiqueta}</span>
              {m.finTs == null ? <Etiqueta tono="critico" icono={Siren}>Abierta</Etiqueta> : <Etiqueta tono="normal" icono={CheckCircle2}>Cerrada</Etiqueta>}
              <Link to={`/alarmas/${encodeURIComponent(m.id)}`} className="min-h-6 underline underline-offset-2">{m.texto.replace(/^E\d+: /, "")}</Link>
              <span className="numero text-sm text-secundario sm:ml-auto">{textoInicio(m.inicioTs, m.inicioIncierto === true)}{m.finTs ? ` a ${fechaLocal(m.finTs)}` : " en adelante"}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
