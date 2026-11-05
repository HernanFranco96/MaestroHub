import { useEffect, useRef, useState } from "react";
import { CheckCheck, Download, Loader2, RefreshCw, XCircle } from "lucide-react";
import { accionar, puedeActuar } from "../utils/evento.js";

const BOTON = "inline-flex min-h-11 items-center gap-1.5 rounded border border-borde px-3 text-sm hover:bg-fondo disabled:opacity-60 sm:min-h-9";

// Reconocer, Cerrar (con confirmación en la página), Descargar CSV y Actualizar.
// base: "/api/eventos/<id>" o "/api/incidentes/<id>". Un incidente no se cierra a mano: puedeCerrar = false.
export default function AccionesEvento({ base, estado, puedeCerrar, csv, alHecho }) {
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
    <div className="mt-3">
      <div className="flex flex-wrap items-center gap-2">
        {estado !== "cerrado" && (
          <button type="button" className={BOTON} disabled={ocupado} onClick={() => ejecutar("reconocer")}>
            {trabajando === "reconocer" ? <Loader2 aria-hidden="true" size={16} className="animate-spin" /> : <CheckCheck aria-hidden="true" size={16} />}
            Reconocer
          </button>
        )}
        {puedeCerrar && puedeActuar(estado) && !confirmando && (
          <button type="button" className={BOTON} disabled={ocupado} onClick={() => { setError(null); setConfirmando(true); }}>
            <XCircle aria-hidden="true" size={16} />Cerrar
          </button>
        )}
        <a href={csv} download className={BOTON}><Download aria-hidden="true" size={16} />Descargar CSV (resumen)</a>
        <button type="button" className={BOTON} disabled={ocupado} onClick={alHecho}><RefreshCw aria-hidden="true" size={16} />Actualizar</button>
        {error && <span role="alert" className="text-sm text-critico-texto">{error}</span>}
      </div>
      {confirmando && (
        <div role="group" aria-label="Confirmar cierre" className="mt-3 rounded border border-atencion bg-tarjeta p-3">
          <p className="text-sm">Si el AP sigue sin contacto, se abrirá un evento nuevo en un minuto.</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" className={BOTON} disabled={ocupado} onClick={() => ejecutar("cerrar")}>
              {trabajando === "cerrar" && <Loader2 aria-hidden="true" size={16} className="animate-spin" />}Confirmar cierre
            </button>
            <button type="button" className={BOTON} disabled={ocupado} onClick={() => setConfirmando(false)}>Cancelar</button>
          </div>
        </div>
      )}
    </div>
  );
}
