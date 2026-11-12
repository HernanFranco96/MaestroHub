import { memo, useState } from "react";
import { Link } from "react-router-dom";
import { CheckCheck, HelpCircle } from "lucide-react";
import DialogoReconocer from "./DialogoReconocer.jsx";
import EstadoBadge from "./EstadoBadge.jsx";
import { agruparAlarmas, enlaceAlarma, esEvento, rutaAlarma } from "../utils/ahora.js";
import { formatearAntiguedad } from "../utils/formato.js";
import { CLASES, textoRepite } from "../utils/evento.js";

const hace = (ts, incierto = false) => `hace ${incierto ? "más de " : ""}${formatearAntiguedad((Date.now() - ts) / 1000)}`;

// Reconocer abre el diálogo (causa y nota opcionales). El incidente aplica la causa a todas sus alarmas.
function BotonReconocer({ alarma, recargar }) {
  const [abierto, setAbierto] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setAbierto(true)}
        className="inline-flex min-h-11 items-center gap-1.5 rounded border border-borde px-3 text-sm hover:bg-fondo sm:min-h-9">
        <CheckCheck aria-hidden="true" size={16} />Reconocer
      </button>
      {abierto && <DialogoReconocer base={`/api${rutaAlarma(alarma)}`} alCerrar={() => setAbierto(false)} alHecho={recargar} />}
    </>
  );
}

function Alarma({ alarma, recargar }) {
  const evento = esEvento(alarma);
  const titulo = evento
    ? `${CLASES[alarma.clase] ?? "Evento"}: ${alarma.nombreAp ?? alarma.clave}`
    : `Incidente de ${alarma.alcance === "red" ? "red" : "torre"}: ${alarma.clave}`;
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-borde px-3 py-2 first:border-t-0">
      <div className="min-w-0 flex-1 basis-60">
        <Link to={enlaceAlarma(alarma)} className="font-medium underline underline-offset-2">{titulo}</Link>
        <p className="text-sm text-secundario">
          {alarma.cantidadAps} AP afectadas · {hace(alarma.inicioTs, alarma.inicioIncierto === true)}
          {textoRepite(alarma.repeticiones, alarma.inicioTs, alarma.ultimaRepeticionTs) ? ` · ${textoRepite(alarma.repeticiones, alarma.inicioTs, alarma.ultimaRepeticionTs)}` : ""}
        </p>
        {alarma.rotulo && (
          <p className="mt-1 inline-flex items-center gap-1.5 text-sm text-atencion-texto">
            <HelpCircle aria-hidden="true" size={14} />
            {alarma.rotulo}
          </p>
        )}
      </div>
      <EstadoBadge estado={alarma.estado} />
      {alarma.estado === "abierto" && <BotonReconocer alarma={alarma} recargar={recargar} />}
    </li>
  );
}

function ListaAlarmas({ titulo, alarmas, recargar }) {
  if (alarmas.length === 0) return null;
  return (
    <div className="mt-3">
      <h3 className="text-sm font-semibold text-secundario">{titulo}</h3>
      <ul className="mt-1 rounded-xl border border-borde bg-tarjeta">
        {alarmas.map((a) => <Alarma key={a.id} alarma={a} recargar={recargar} />)}
      </ul>
    </div>
  );
}

// Alarmas abiertas: primero los incidentes (uno por incidente), luego los eventos de AP sueltos y, aparte,
// el sin contacto prolongado. vigente = datos frescos: solo entonces se afirma que no hay alarmas.
function AlarmasAbiertas({ alarmas, sinContacto, vigente, recargar }) {
  const { incidentes, eventos } = agruparAlarmas(alarmas);
  const hay = incidentes.length + eventos.length > 0;
  return (
    <section aria-labelledby="titulo-alarmas" className="mt-6">
      <h2 id="titulo-alarmas" className="text-lg font-semibold">Alarmas abiertas</h2>
      {!hay && (
        <p className="mt-2 rounded-xl border border-borde bg-tarjeta p-3 text-sm">
          {vigente ? "Sin alarmas abiertas" : "Sin datos vigentes: no se puede confirmar si hay alarmas abiertas."}
        </p>
      )}
      {hay && !vigente && <p className="mt-2 text-sm text-critico-texto">Sin datos vigentes: lo que sigue es lo último que se supo.</p>}
      <ListaAlarmas titulo="Incidentes" alarmas={incidentes} recargar={recargar} />
      <ListaAlarmas titulo="AP con evento" alarmas={eventos} recargar={recargar} />
      {sinContacto?.length > 0 && (
        <div className="mt-3">
          <h3 className="text-sm font-semibold text-secundario">Sin contacto prolongado ({sinContacto.length})</h3>
          <ul className="mt-1 rounded-xl border border-borde bg-tarjeta">
            {sinContacto.map((e) => (
              <li key={e.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-borde px-3 py-2 first:border-t-0">
                <Link to={`/alarmas/${encodeURIComponent(e.id)}`} className="font-medium underline underline-offset-2">{e.nombreAp ?? e.mac}</Link>
                <span className="text-sm text-secundario">{e.torre ? `${e.torre} · ` : ""}sin contacto {hace(e.inicioTs, e.inicioIncierto === true)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

export default memo(AlarmasAbiertas);
