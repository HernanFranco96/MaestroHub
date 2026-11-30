import { ClipboardList, Loader2 } from "lucide-react";

export const BOTON = "inline-flex min-h-11 items-center gap-1.5 rounded border border-borde px-3 text-sm hover:bg-fondo sm:min-h-9";

// «Armar pedido». aria-disabled y no disabled: un botón deshabilitado pierde el foco, y el cuadro lo devuelve al que lo abrió.
export default function BotonPedido({ nombre, ocupado, onClick }) {
  return (
    <button type="button" aria-disabled={ocupado} aria-label={`Armar pedido de ${nombre}`} onClick={() => { if (!ocupado) onClick(); }} className={`${BOTON} shrink-0`}>
      {ocupado ? <Loader2 aria-hidden="true" size={16} className="animate-spin" /> : <ClipboardList aria-hidden="true" size={16} />}
      {ocupado ? "Armando…" : "Armar pedido"}
    </button>
  );
}

// Error al armar el pedido: se dice y se puede reintentar o descartar.
export function ErrorArmarPedido({ pedido, cerrar, className = "" }) {
  if (!pedido?.error) return null;
  return (
    <div role="alert" className={`rounded-xl border border-critico bg-tarjeta p-3 text-sm ${className}`}>
      <p className="text-critico-texto">No se pudo armar el pedido: {pedido.error}</p>
      <div className="mt-2 flex gap-2">
        <button type="button" className={BOTON} onClick={pedido.reintentar}>Reintentar</button>
        <button type="button" className={BOTON} onClick={cerrar}>Descartar</button>
      </div>
    </div>
  );
}
