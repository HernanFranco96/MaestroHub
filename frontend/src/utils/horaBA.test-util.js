// Para las pruebas: instante de una fecha y hora de Buenos Aires (UTC-3), igual en cualquier zona del equipo.
export const ba = (a, m, d = 1, h = 0, mi = 0, s = 0, ms = 0) => Date.UTC(a, m, d, h + 3, mi, s, ms);
