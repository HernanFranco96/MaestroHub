import { useCallback, useEffect, useRef } from "react";
import { useLocation, useSearchParams } from "react-router-dom";

const pantallaCompleta = () => Boolean(document.fullscreenElement);

// Modo monitor de Ahora: vive en la URL (/?monitor=1), así un equipo del NOC lo puede tener como página de inicio.
// Al entrar con el botón pide además pantalla completa; si el navegador no la da, el modo funciona igual.
export function useMonitor() {
  const { pathname } = useLocation();
  const [params, setParams] = useSearchParams();
  const activo = pathname === "/" && params.get("monitor") === "1";

  const cambiar = useCallback((v) => setParams((p) => {
    const n = new URLSearchParams(p);
    n.delete("alarma"); // en el monitor manda siempre la más grave
    if (v) n.set("monitor", "1"); else n.delete("monitor");
    return n;
  }, { replace: true }), [setParams]);

  const entrar = useCallback(() => {
    document.documentElement.requestFullscreen?.().catch(() => {});
    cambiar(true);
  }, [cambiar]);
  const salir = useCallback(() => cambiar(false), [cambiar]);

  return { activo, entrar, salir };
}

// Lo que el modo cambia fuera de React (tamaño base, pantalla completa). Se usa una sola vez, en Marco.
export function useEfectosMonitor(activo, salir) {
  // salir cambia con cada cambio de la URL (elegir otra alarma): por referencia, para no cortar la pantalla completa.
  const alSalir = useRef(salir);
  useEffect(() => { alSalir.current = salir; });
  useEffect(() => {
    if (!activo) return undefined;
    const raiz = document.documentElement;
    raiz.setAttribute("data-monitor", "");
    const alCambiar = () => { if (!pantallaCompleta()) alSalir.current(); }; // Esc saca de pantalla completa: también del modo
    document.addEventListener("fullscreenchange", alCambiar);
    return () => {
      raiz.removeAttribute("data-monitor");
      document.removeEventListener("fullscreenchange", alCambiar);
      if (pantallaCompleta()) document.exitFullscreen?.().catch(() => {});
    };
  }, [activo]);
}
