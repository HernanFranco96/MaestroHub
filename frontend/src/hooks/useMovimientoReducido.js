import { useEffect, useState } from "react";

const consulta = () => (typeof window !== "undefined" && window.matchMedia ? window.matchMedia("(prefers-reduced-motion: reduce)") : null);

// true si la persona pidió menos movimiento: los gráficos apagan su animación.
export function useMovimientoReducido() {
  const [reducido, setReducido] = useState(() => consulta()?.matches ?? false);
  useEffect(() => {
    const mq = consulta();
    if (!mq) return undefined;
    const alCambiar = (e) => setReducido(e.matches);
    mq.addEventListener("change", alCambiar);
    return () => mq.removeEventListener("change", alCambiar);
  }, []);
  return reducido;
}
