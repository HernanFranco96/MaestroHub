import { useEffect, useId, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { abrirModal } from "../utils/dialogo.js";
import { CAUSAS, NOTA_MAX, clasificarIncidente, guardarClasificacion, historialVista, reconocerConClasificacion } from "../utils/alarma.js";

const BOTON = "inline-flex min-h-11 items-center gap-1.5 rounded border border-borde px-3 text-sm hover:bg-fondo disabled:opacity-60 sm:min-h-9";

// Diálogo de Reconocer (causa y nota opcionales) o, si la alarma ya estaba reconocida, de Guardar causa.
// Es un <dialog> nativo en modo modal: atrapa el foco, Esc lo cierra y el foco vuelve al botón que lo abrió.
// props: base ("/api/eventos/<id>" o "/api/incidentes/<id>"), alarmaId (para Guardar causa), reconocida, actual
// ({ causa, nota } vigentes), historial, alCerrar, alHecho. incidenteId: Guardar causa de un incidente ya reconocido o cerrado. causaInicial: causa preseleccionada en ambos modos
// (sin ella, la vigente en Guardar causa y ninguna en Reconocer). aviso: texto corto bajo el título.
export default function DialogoReconocer({ base, alarmaId = null, incidenteId = null, causaInicial = null, aviso = null, reconocida = false, actual = null, historial = [], alCerrar, alHecho }) {
  const ref = useRef(null);
  // El modo se fija al abrir: Guardar causa solo existe con una alarma guardada (alarmaId) o un incidente (incidenteId).
  // Aunque pase a reconocido tras un 409, el diálogo sigue en Reconocer y nunca hace PUT sin id.
  const [guardar] = useState(reconocida && (alarmaId != null || incidenteId != null));
  const idNota = useId();
  const idContador = useId();
  const idError = useId();
  const [causa, setCausa] = useState(causaInicial ?? (guardar ? actual?.causa ?? "" : ""));
  const [nota, setNota] = useState(guardar ? actual?.nota ?? "" : "");
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState(null);
  const vivo = useRef(true);
  // El cierre nativo (Esc, form method=dialog) llama al alCerrar vigente, salvo mientras se envía.
  const cerrar = useRef(null);
  useEffect(() => { cerrar.current = () => { if (!enviando) alCerrar(); }; });

  useEffect(() => {
    vivo.current = true; // StrictMode monta, desmonta y vuelve a montar
    const opener = document.activeElement;
    const limpiar = abrirModal(ref.current, () => cerrar.current(), () => cerrar.current());
    return () => {
      vivo.current = false;
      limpiar();
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, []);

  async function enviar(ev) {
    ev.preventDefault();
    setEnviando(true);
    setError(null);
    const r = guardar
      ? await (incidenteId != null ? clasificarIncidente(incidenteId, { causa, nota }) : guardarClasificacion(alarmaId, { causa, nota }))
      : await reconocerConClasificacion(`${base}/reconocer`, { causa, nota });
    if (!vivo.current) return;
    setEnviando(false);
    if (r.ok) { alHecho(); alCerrar(); return; }
    // Un 409 (el evento cambió): se recarga la página pero el diálogo queda abierto con el error, para que se sepa que no se guardó.
    setError(r.mensaje);
    if (r.recargar) alHecho();
  }

  const filas = historialVista(historial);
  const sinElegir = guardar ? "Quitar la causa" : "Sin elegir";
  return (
    <dialog
      ref={ref}
      aria-labelledby={`${idNota}-t`}
      onCancel={(e) => { e.preventDefault(); if (!enviando) alCerrar(); }}
      className="m-auto max-h-[90vh] w-[min(32rem,calc(100vw-2rem))] overflow-y-auto rounded-xl border border-borde bg-tarjeta p-4 text-texto backdrop:bg-black/40"
    >
      <form onSubmit={enviar}>
        <h2 id={`${idNota}-t`} className="text-lg font-semibold">{guardar ? "Causa de la alarma" : "Reconocer"}</h2>
        {aviso && <p role="status" className="mt-1 text-sm text-secundario">{aviso}</p>}
        {guardar && incidenteId != null && <p className="mt-1 text-sm text-secundario">La causa y la nota se aplican a todas las alarmas de esta torre.</p>}
        <fieldset disabled={enviando} className="mt-3 min-w-0">
          <legend className="text-sm font-medium">Causa (opcional)</legend>
          <div className="mt-1 grid gap-x-4 sm:grid-cols-2">
            {[{ clave: "", etiqueta: sinElegir }, ...CAUSAS].map((c) => (
              <label key={c.clave} className="flex min-h-11 items-center gap-2 text-sm sm:min-h-9">
                <input type="radio" name="causa" value={c.clave} checked={causa === c.clave} onChange={() => setCausa(c.clave)} className="size-4 accent-acento" />
                {c.etiqueta}
              </label>
            ))}
          </div>
          <div className="mt-3">
            <label htmlFor={idNota} className="block text-sm font-medium">Nota (opcional)</label>
            <textarea
              id={idNota} value={nota} maxLength={NOTA_MAX} rows={3} onChange={(e) => setNota(e.target.value)}
              aria-describedby={`${idContador}${error ? ` ${idError}` : ""}`} aria-invalid={error ? true : undefined}
              className="mt-1 w-full rounded border border-borde bg-fondo p-2 text-sm"
            />
            <p id={idContador} className="numero text-right text-xs text-secundario">{nota.length}/{NOTA_MAX}</p>
          </div>
        </fieldset>
        {error && <p id={idError} role="alert" className="mt-1 text-sm text-critico-texto">{error}</p>}
        <div className="mt-3 flex flex-wrap justify-end gap-2">
          <button type="button" className={BOTON} disabled={enviando} onClick={alCerrar}>Cancelar</button>
          <button type="submit" className={`${BOTON} bg-acento text-sobre-acento hover:bg-acento/90`} disabled={enviando}>
            {enviando && <Loader2 aria-hidden="true" size={16} className="animate-spin" />}
            {guardar ? "Guardar causa" : "Reconocer"}
          </button>
        </div>
        {filas.length > 0 && (
          <section aria-labelledby={`${idNota}-h`} className="mt-4 border-t border-borde pt-3">
            <h3 id={`${idNota}-h`} className="text-sm font-medium">Historial de clasificación</h3>
            <ul className="mt-1 max-h-40 overflow-y-auto text-sm">
              {filas.map((h) => (
                <li key={`${h.cuando}-${h.usuario}-${h.causa}-${h.nota ?? ""}`} className="border-t border-borde py-1 first:border-t-0">
                  <span className="numero text-secundario">{h.cuando}</span> · {h.usuario} · <span className="font-medium">{h.causa}</span>
                  {h.nota && <span className="block break-words text-secundario">{h.nota}</span>}
                </li>
              ))}
            </ul>
          </section>
        )}
      </form>
    </dialog>
  );
}
