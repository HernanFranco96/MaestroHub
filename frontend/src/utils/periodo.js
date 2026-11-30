// Períodos de los reportes y del pedido a campo: hora local, de la medianoche del primer día al final del último
// (hoy incluido), como fechasARango en reportes.js. `ahora` entra por parámetro: sin reloj.
export const DIAS_PERIODO = { hoy: 1, "7d": 7, "30d": 30 };

export function rangoPeriodo(clave, ahora) {
  const dias = DIAS_PERIODO[clave] ?? 7;
  const d = new Date(ahora);
  // Con componentes de fecha (no restando ms) para no errar en los cambios de horario.
  const desde = new Date(d.getFullYear(), d.getMonth(), d.getDate() - (dias - 1)).getTime();
  const hasta = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime() - 1;
  return { desde, hasta };
}
