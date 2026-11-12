// Ventana de una alarma guardada. Pura: sin reloj, base ni red.
// Desde 6 h antes del inicio (el del primer episodio) hasta 1 h después del fin del evento. Sin fin, o si cerró
// sin recuperación, hasta 24 h después del inicio. Nunca pasa de 48 h después del inicio (un AP que se cae y vuelve sin parar
// haría crecer el documento sin fin): en ese caso queda `recortada`.
const HORA_MS = 3600000;
export const ANTES_MS = 6 * HORA_MS;
export const DESPUES_MS = HORA_MS;
export const MAXIMO_MS = 24 * HORA_MS;
export const TOPE_MS = 48 * HORA_MS;

const esNumero = (v) => typeof v === "number" && Number.isFinite(v);

export function inicioEvento(evento) {
  const primero = Array.isArray(evento?.episodios) ? evento.episodios[0]?.inicioTs : undefined;
  return esNumero(primero) ? primero : evento?.inicioTs;
}

export function ventanaAlarma(evento) {
  const inicio = inicioEvento(evento);
  const conFin = esNumero(evento?.finTs) && evento.cierre !== "sin_recuperacion";
  const hasta = conFin ? evento.finTs + DESPUES_MS : inicio + MAXIMO_MS;
  const tope = inicio + TOPE_MS;
  return { desde: inicio - ANTES_MS, hasta: Math.min(hasta, tope), recortada: hasta > tope };
}
