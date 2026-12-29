// Cómo llegó a 0 un AP y si cayó junto con todo su nodo. Función pura.
export const HISTORIA_MS = 6 * 3600000;
const SALTO_MS = 120000;       // una baja se mide en 2 minutos: así no importa en cuántas lecturas se repartió
const SALTO_PCT = 70;          // perder en ese lapso más de este % del máximo es caer de golpe
export const SIMULTANEO_MS = 5 * 60000;
const MIN_CLIENTES = 3;        // un AP que no llegó a tener esta cantidad no se avisa
const CORTE_NODO_PCT = 80;     // AP del nodo (contando al propio) que tienen que caer a la vez para tomarlo como corte
const CAIDA_NODO_PCT = 50;     // otro AP del nodo «también cayó» si perdió al menos este %: alguno con batería puede quedar

const cuenta = (m) => (m.hueco === true ? null : m.enLinea === false ? 0 : m.enLinea === true && Number.isFinite(m.clientes) ? m.clientes : null);
const validas = (serie) => serie.map((m) => ({ ts: m.ts, c: cuenta(m) })).filter((m) => m.c !== null);

// serie: muestras del AP ordenadas por ts; otras: las series de los demás AP del nodo.
// -> { modo: "gradual" | "golpe", desde (máximo previo), duracionMs, nodo: { total, cayeron }, descarte }
// nodo no cuenta al propio AP. descarte: "pocos_clientes" | "corte_nodo" | null (se avisa).
export function clasificar(serie, ceroDesde, otras = []) {
  const s = validas(serie).filter((m) => m.ts >= ceroDesde - HISTORIA_MS && m.ts <= ceroDesde);
  // Solo el último tramo: si antes ya había estado en 0 el tiempo de una caída, esa es otra historia.
  let ini = 0;
  for (let i = 0, cero = null; i < s.length; i++) {
    if (s[i].c > 0) { cero = null; continue; }
    cero ??= s[i].ts;
    if (s[i].ts - cero >= SALTO_MS) ini = i + 1;
  }
  const tramo = s.slice(ini);
  const desde = Math.max(0, ...tramo.map((m) => m.c));
  const baja = tramo.slice(Math.max(0, tramo.findLastIndex((m) => m.c === desde)));
  let salto = 0;
  for (let i = 1; i < baja.length; i++) {
    for (let j = i - 1; j >= 0 && baja[i].ts - baja[j].ts <= SALTO_MS; j--) salto = Math.max(salto, baja[j].c - baja[i].c);
  }
  // Sin lecturas seguidas (hueco) no se ve el salto: se toma como golpe.
  const gradual = desde > 1 && salto > 0 && salto <= (desde * SALTO_PCT) / 100;

  const nodo = { total: 0, cayeron: 0 };
  for (const otra of otras) {
    // Tiene que haber bajado dentro de esos minutos: uno que ya venía caído no dice nada.
    const v = validas(otra).filter((m) => m.ts >= ceroDesde - SIMULTANEO_MS && m.ts <= ceroDesde + SIMULTANEO_MS);
    const antes = Math.max(0, ...v.filter((m) => m.ts < ceroDesde).map((m) => m.c));
    if (antes === 0) continue;
    nodo.total++;
    const despues = v.slice(v.findLastIndex((m) => m.c === antes && m.ts < ceroDesde));
    if (Math.min(...despues.map((m) => m.c)) <= (antes * (100 - CAIDA_NODO_PCT)) / 100) nodo.cayeron++;
  }
  const corteNodo = !gradual && nodo.total > 0 && (nodo.cayeron + 1) * 100 >= (nodo.total + 1) * CORTE_NODO_PCT;
  return {
    modo: gradual ? "gradual" : "golpe", desde, duracionMs: baja.length ? ceroDesde - baja[0].ts : 0, nodo,
    descarte: desde < MIN_CLIENTES ? "pocos_clientes" : corteNodo ? "corte_nodo" : null,
  };
}
