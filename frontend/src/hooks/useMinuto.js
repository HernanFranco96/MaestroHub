import { useEffect, useState } from "react";

// Devuelve la hora (ms) y la renueva cada minuto, alineada al minuto del reloj: sirve para que un «hace X» siga al día
// sin recargar nada. Solo se redibuja el componente que lo usa.
export function useMinuto() {
  const [ahora, setAhora] = useState(() => Date.now());
  useEffect(() => {
    let temporizador;
    const armar = () => {
      temporizador = setTimeout(() => { setAhora(Date.now()); armar(); }, 60000 - (Date.now() % 60000) + 50);
    };
    armar();
    return () => clearTimeout(temporizador);
  }, []);
  return ahora;
}
