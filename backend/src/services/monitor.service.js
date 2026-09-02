import { analizarClientes } from "../lib/analisis/clientes.js";
import { analizarCPU } from "../lib/analisis/cpu.js";

/**
 * Analiza CPU y clientes para cada AP y devuelve los eventos detectados.
 * No persiste nada ni emite por WebSockets: eso es responsabilidad del
 * controlador que la invoca, para poder guardar TODOS los eventos del
 * ciclo (offline/recuperación + CPU + clientes) en un único lugar y
 * recién ahí emitir una sola actualización consistente por sockets.
 */
export function procesarMonitoreoDeAPs(listaAPs, alarmasActivasMap) {
  const eventos = [];

  for (const ap of listaAPs) {
    // CPU
    eventos.push(...analizarCPU(ap, alarmasActivasMap));

    // Clientes
    eventos.push(...analizarClientes(ap));
  }

  return eventos;
}
