import { useEffect, useId, useRef } from "react";
import { useBlocker } from "react-router-dom";
import { abrirModal } from "../utils/dialogo.js";

function Dialogo({ seguir, salir }) {
  const ref = useRef(null);
  const boton = useRef(null);
  const id = useId();
  const cerrar = useRef(seguir);
  useEffect(() => { cerrar.current = seguir; });
  useEffect(() => {
    const limpiar = abrirModal(ref.current, () => cerrar.current(), () => cerrar.current());
    boton.current?.focus(); // si no, el cuadro enfoca el primer botón y un Enter apurado perdería los cambios
    return limpiar;
  }, []);
  return (
    <dialog ref={ref} aria-labelledby={id} className="m-auto w-[min(28rem,calc(100vw-2rem))] tarjeta p-5 text-texto shadow-flotante backdrop:bg-black/50">
      <h2 id={id} className="text-lg font-semibold">Hay cambios sin guardar</h2>
      <p className="mt-1 text-sm text-secundario">Si sales ahora se pierden. Los ajustes vigentes no cambian.</p>
      <div className="mt-4 flex flex-wrap justify-end gap-2">
        <button type="button" className="boton" onClick={salir}>Salir sin guardar</button>
        <button type="button" ref={boton} className="boton-principal" onClick={seguir}>Seguir editando</button>
      </div>
    </dialog>
  );
}

// Mientras `activo`, pregunta antes de ir a otra pantalla (cuadro propio) y antes de cerrar o recargar la pestaña (el del
// navegador). Una sesión vencida no pasa por acá: la pantalla se desmonta y va a /entrar.
export default function AvisoSinGuardar({ activo }) {
  const bloqueo = useBlocker(({ currentLocation, nextLocation }) => activo && currentLocation.pathname !== nextLocation.pathname);
  useEffect(() => {
    if (!activo) return undefined;
    const alSalir = (e) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", alSalir);
    return () => window.removeEventListener("beforeunload", alSalir);
  }, [activo]);
  return bloqueo.state === "blocked" ? <Dialogo seguir={() => bloqueo.reset()} salir={() => bloqueo.proceed()} /> : null;
}
