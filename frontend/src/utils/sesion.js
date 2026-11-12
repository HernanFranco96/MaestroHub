// Lógica pura de la sesión en la interfaz: sin reloj, red ni navegador.

const ESPERA_POR_DEFECTO_S = 30;
const ESPERA_MAXIMA_S = 900; // el backend espera 15 min como máximo

// Solo rutas internas ("/algo"). Rechaza "//host", "/\host", URLs completas y la propia pantalla de entrar
// (volver ahí sería un ciclo). Todo lo demás vuelve a "/".
export function volverSeguro(param) {
  if (typeof param !== "string" || !param.startsWith("/")) return "/";
  if (param.startsWith("//") || [...param].some((c) => c.charCodeAt(0) < 32 || c === "\\")) return "/";
  if (/^\/entrar(?:[/?#]|$)/i.test(param)) return "/";
  return param;
}

// Dirección de la pantalla de entrar que, tras el ingreso, vuelve a `ruta` (ruta + query de la pantalla actual).
export function urlEntrar(ruta) {
  const destino = volverSeguro(ruta);
  return destino === "/" ? "/entrar" : `/entrar?volver=${encodeURIComponent(destino)}`;
}

// Segundos de espera de un 429: del cuerpo ({ segundos }) o, si falta, de la cabecera Retry-After.
export function segundosDeEspera(cuerpo, cabecera) {
  for (const valor of [cuerpo?.segundos, Number(cabecera)]) {
    if (Number.isFinite(valor) && valor > 0) return Math.min(ESPERA_MAXIMA_S, Math.ceil(valor));
  }
  return ESPERA_POR_DEFECTO_S;
}
