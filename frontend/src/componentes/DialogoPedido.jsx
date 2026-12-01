import { useEffect, useId, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";
import { abrirModal } from "../utils/dialogo.js";

const BOTON = "inline-flex min-h-11 items-center gap-1.5 rounded border border-borde px-3 text-sm hover:bg-fondo sm:min-h-9";
const COPIADO = "Copiado";
const SELECCIONADO = "Seleccionado: copialo con Ctrl+C";

// Cuadro «Armar pedido»: muestra el texto ya seleccionado y lo copia con «Copiar». Vigía va por HTTP, donde
// navigator.clipboard no existe: ahí se copia con execCommand sobre el texto seleccionado, y si tampoco anda queda
// seleccionado a la vista para Ctrl+C. Nunca falla en silencio: siempre hay una línea de estado.
// <dialog> nativo modal: atrapa el foco, Esc lo cierra y el foco vuelve al botón que lo abrió.
export default function DialogoPedido({ texto, aviso = null, alCerrar }) {
  const ref = useRef(null);
  const area = useRef(null);
  const idT = useId();
  const [estado, setEstado] = useState(SELECCIONADO);
  const copiado = estado === COPIADO;
  const cerrar = useRef(alCerrar);
  useEffect(() => { cerrar.current = alCerrar; });

  useEffect(() => {
    const opener = document.activeElement;
    const limpiar = abrirModal(ref.current, () => cerrar.current(), () => cerrar.current());
    area.current?.focus();
    area.current?.select();
    return () => {
      limpiar();
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, []);

  function seleccionar() {
    area.current?.focus();
    area.current?.select();
  }

  async function copiar() {
    seleccionar();
    if (navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(texto);
        setEstado(COPIADO);
        return;
      } catch {
        // Permiso denegado o contexto no seguro: se prueba el otro camino.
      }
    }
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch {
      ok = false;
    }
    seleccionar();
    setEstado(ok ? COPIADO : SELECCIONADO);
  }

  return (
    <dialog
      ref={ref}
      aria-labelledby={idT}
      onCancel={(e) => { e.preventDefault(); alCerrar(); }}
      className="m-auto max-h-[90vh] w-[min(40rem,calc(100vw-2rem))] overflow-y-auto rounded-xl border border-borde bg-tarjeta p-4 text-texto backdrop:bg-black/40"
    >
      <h2 id={idT} className="text-lg font-semibold">Pedido a campo</h2>
      <p className="mt-1 text-sm text-secundario">Texto listo para pegar en el pedido.</p>
      {aviso && <p role="status" className="mt-2 rounded border border-borde bg-fondo p-2 text-sm">{aviso}</p>}
      <textarea
        ref={area} readOnly value={texto} rows={12} aria-label="Texto del pedido" onFocus={(e) => e.target.select()}
        className="mt-3 w-full rounded border border-borde bg-fondo p-2 font-mono text-sm"
      />
      <p role="status" className="mt-1 flex items-center gap-1.5 text-sm text-secundario">
        {copiado && <Check aria-hidden="true" size={16} />}
        {estado}
      </p>
      <div className="mt-3 flex flex-wrap justify-end gap-2">
        <button type="button" className={BOTON} onClick={alCerrar}>Cerrar</button>
        <button type="button" className={`${BOTON} bg-acento text-sobre-acento hover:bg-acento/90`} onClick={copiar}>
          <Copy aria-hidden="true" size={16} />
          Copiar
        </button>
      </div>
    </dialog>
  );
}
