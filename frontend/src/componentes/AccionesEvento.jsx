import { useEffect, useRef, useState } from "react";
import { CheckCheck, Download, Loader2, RefreshCw, Tag, XCircle } from "lucide-react";
import DialogoReconocer from "./DialogoReconocer.jsx";
import { TEXTO_CONFIRMA_CIERRE, accionar, puedeActuar, puedeReconocer } from "../utils/evento.js";


// Reconocer (abre el diálogo con causa y nota opcionales), Cerrar (con confirmación en la página), Descargar CSV y Actualizar.
// base: "/api/eventos/<id>" o "/api/incidentes/<id>". Un incidente no se cierra a mano: puedeCerrar = false.
// alarmaId (solo eventos): con el evento ya reconocido, el mismo botón pasa a "Causa" y guarda la clasificación de la alarma.
// sinCausa: la causa ya se corrige desde el motivo probable de la misma página; no se repite el botón.
// La fila queda a la vista al bajar (desde 768 px: en el celular taparía media pantalla).
// clasificacion: { actual: { causa, nota }, historial }. children: más botones de la misma fila.
export default function AccionesEvento({ base, estado, puedeCerrar, csv, alHecho, alarmaId = null, clasificacion = null, sinCausa = false, children }) {
  const [dialogo, setDialogo] = useState(false);
  const [trabajando, setTrabajando] = useState(null);
  const [confirmando, setConfirmando] = useState(false);
  const [error, setError] = useState(null);
  const vivo = useRef(true);
  useEffect(() => {
    vivo.current = true; // StrictMode monta, desmonta y vuelve a montar
    return () => { vivo.current = false; };
  }, []);

  async function ejecutar(nombre) {
    setTrabajando(nombre);
    setError(null);
    const r = await accionar(`${base}/${nombre}`);
    if (!vivo.current) return;
    setTrabajando(null);
    if (r.ok) { setConfirmando(false); alHecho(); return; }
    setError(r.mensaje);
    if (r.recargar) { setConfirmando(false); alHecho(); }
  }

  const ocupado = trabajando !== null;
  return (
    <div className="mt-3 bg-fondo py-2 md:sticky md:top-0 md:z-20 md:-mx-4 md:px-4 lg:-mx-6 lg:px-6">
      <div className="flex flex-wrap items-center gap-2">
        {puedeReconocer(estado) && (
          <button type="button" className="boton" disabled={ocupado} onClick={() => setDialogo(true)}>
            <CheckCheck aria-hidden="true" size={16} />Reconocer
          </button>
        )}
        {alarmaId && !sinCausa && !puedeReconocer(estado) && (
          <button type="button" className="boton" disabled={ocupado} onClick={() => setDialogo(true)}>
            <Tag aria-hidden="true" size={16} />Causa
          </button>
        )}
        {puedeCerrar && puedeActuar(estado) && !confirmando && (
          <button type="button" className="boton" disabled={ocupado} onClick={() => { setError(null); setConfirmando(true); }}>
            <XCircle aria-hidden="true" size={16} />Cerrar
          </button>
        )}
        <a href={csv} download className="boton"><Download aria-hidden="true" size={16} />Descargar CSV (resumen)</a>
        {children}
        <button type="button" className="boton" disabled={ocupado} onClick={alHecho}><RefreshCw aria-hidden="true" size={16} />Actualizar</button>
        {error && <span role="alert" className="text-sm text-critico-texto">{error}</span>}
      </div>
      {dialogo && (
        <DialogoReconocer base={base} alarmaId={alarmaId} reconocida={!puedeReconocer(estado)} actual={clasificacion?.actual ?? null}
          historial={clasificacion?.historial ?? []} alCerrar={() => setDialogo(false)} alHecho={alHecho} />
      )}
      {confirmando && (
        <div role="group" aria-label="Confirmar cierre" className="mt-3 rounded-xl border border-atencion bg-tarjeta p-3">
          <p className="text-sm">{TEXTO_CONFIRMA_CIERRE}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" className="boton" disabled={ocupado} onClick={() => ejecutar("cerrar")}>
              {trabajando === "cerrar" && <Loader2 aria-hidden="true" size={16} className="animate-spin" />}Confirmar cierre
            </button>
            <button type="button" className="boton" disabled={ocupado} onClick={() => setConfirmando(false)}>Cancelar</button>
          </div>
        </div>
      )}
    </div>
  );
}
