// Salud de una ronda de recoleccion. Funcion pura: decide si la ronda es confiable.
import { umbrales as umbralesIniciales } from "../config/umbrales.js";

// -> "ceguera" | "duda_cnmaestro" | "normal"
export function clasificarRonda({ error, apsRecibidos, apsConocidos, sinContactoNuevos }, umbrales = umbralesIniciales) {
  const u = umbrales;
  if (error) return "ceguera";
  if (!Number.isFinite(apsRecibidos)) return "ceguera";
  if (apsConocidos > 0 && apsRecibidos < (apsConocidos * (100 - u.cegueraCaidaPct)) / 100) return "ceguera";
  if (apsRecibidos > 0 && sinContactoNuevos > (apsRecibidos * u.dudaCnMaestroPct) / 100) return "duda_cnmaestro";
  return "normal";
}
