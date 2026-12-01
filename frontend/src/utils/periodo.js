// Períodos de los reportes y del pedido a campo: hora de Buenos Aires, de la medianoche del primer día al final del último
// (hoy incluido), como fechasARango en reportes.js. `ahora` entra por parámetro: sin reloj.
import { inicioDiaBA, partesBA } from "./zonaBA.js";

export const DIAS_PERIODO = { hoy: 1, "7d": 7, "30d": 30 };

export function rangoPeriodo(clave, ahora) {
  const dias = DIAS_PERIODO[clave] ?? 7;
  const { a, m, d } = partesBA(ahora);
  // Con componentes de fecha (no restando ms): inicioDiaBA normaliza los días fuera de rango.
  return { desde: inicioDiaBA(a, m, d - (dias - 1)), hasta: inicioDiaBA(a, m, d + 1) - 1 };
}
