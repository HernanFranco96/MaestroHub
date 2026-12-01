// Días y horas del NOC en hora de Buenos Aires (Argentina, UTC-3 todo el año, sin horario de verano), no la del navegador de
// quien mira: los períodos de los reportes, el pedido a campo y los filtros de Alarmas tienen que coincidir en cualquier máquina.
export const ZONA = "America/Argentina/Buenos_Aires";
const DESFASE_H = 3; // 00:00 en Buenos Aires = 03:00 UTC
const DIA_MS = 86400000;

const formato = new Intl.DateTimeFormat("en-GB", { timeZone: ZONA, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

// { a, m, d, h, mi } numéricos de un instante, en hora de Buenos Aires (m de 1 a 12).
export function partesBA(ts) {
  const p = Object.fromEntries(formato.formatToParts(new Date(ts)).map((x) => [x.type, x.value]));
  return { a: Number(p.year), m: Number(p.month), d: Number(p.day), h: Number(p.hour), mi: Number(p.minute) };
}

// Instante en que empieza el día a-m-d (m de 1 a 12) en Buenos Aires. Admite días fuera de rango (d = 32 es el 1 del mes siguiente).
export const inicioDiaBA = (a, m, d) => Date.UTC(a, m - 1, d, DESFASE_H);

// Inicio del día de Buenos Aires al que pertenece `ts`.
export function medianocheBA(ts) {
  const { a, m, d } = partesBA(ts);
  return inicioDiaBA(a, m, d);
}

// Inicio del día siguiente al de `ts`.
export function proximaMedianocheBA(ts) {
  const { a, m, d } = partesBA(ts);
  return inicioDiaBA(a, m, d + 1);
}

export { DIA_MS };
