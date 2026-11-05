// "12 s", "2 min 5 s", "1 h 5 min", "1 d 1 h". Solo las dos unidades mayores.
export function formatearAntiguedad(segundos) {
  if (typeof segundos !== "number" || !Number.isFinite(segundos)) return "sin dato";
  const s = Math.max(0, Math.floor(segundos));
  if (s < 60) return `${s} s`;
  const unir = (a, ua, b, ub) => (b ? `${a} ${ua} ${b} ${ub}` : `${a} ${ua}`);
  if (s < 3600) return unir(Math.floor(s / 60), "min", s % 60, "s");
  if (s < 86400) return unir(Math.floor(s / 3600), "h", Math.floor((s % 3600) / 60), "min");
  return unir(Math.floor(s / 86400), "d", Math.floor((s % 86400) / 3600), "h");
}
