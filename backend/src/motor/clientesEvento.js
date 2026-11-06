// Clientes afectados de un episodio, según transiciones_sm: la lista congelada al abrir queda corta porque los SM
// siguen cayendo durante el episodio. Se recalcula al cerrar y al leer un evento abierto; las vueltas, también al leer.
export const VENTANA_INICIO_MS = 300000;

function primerasCaidas(transiciones) {
  const caidas = new Map();
  for (const t of transiciones) if (t.a === false && !caidas.has(t.smMac)) caidas.set(t.smMac, t);
  return caidas;
}

// Segundos hasta la primera vuelta del SM posterior a su caída, dentro de (inicioTs, hasta]. null si no hay.
function volvioS(mac, inicioTs, caidas, vueltasPorSm, hasta = Infinity) {
  const desde = Math.max(inicioTs, caidas.get(mac)?.ts ?? -Infinity);
  const v = (vueltasPorSm.get(mac) ?? []).find((ts) => ts > desde && ts <= hasta);
  return v === undefined ? null : Math.round((v - inicioTs) / 1000);
}

function agruparVueltas(vueltas) {
  const porSm = new Map();
  for (const v of vueltas) {
    if (!porSm.has(v.smMac)) porSm.set(v.smMac, []);
    porSm.get(v.smMac).push(v.ts);
  }
  return porSm;
}

const clienteDe = (t, ultimas = []) => ({ mac: t.smMac, ultimas, dnTime: t.dnTime ?? null, motivoCaida: t.motivo ?? null });

// Al cerrar: SM que faltan en la lista, vuelta de todos, y si la lista queda parcial.
// `volvioS: null` significa que se calculó y no volvió; sin calcular el campo no existe.
export async function clientesAlCerrar({ repos, anillo, mac, episodio, finTs }) {
  const conocidos = (episodio.evidencia?.clientes ?? []).map((c) => c.mac);
  const caidas = primerasCaidas(await repos.leerTransicionesAp(mac, episodio.inicioTs - VENTANA_INICIO_MS, finTs));
  const nuevos = [...caidas.values()]
    .filter((t) => !conocidos.includes(t.smMac))
    .map((t) => clienteDe(t, anillo ? anillo.ultimas(t.smMac).reverse() : []));
  const macs = [...conocidos, ...nuevos.map((c) => c.mac)];
  const porSm = agruparVueltas(await repos.leerVueltasSm(macs, episodio.inicioTs, finTs));
  return {
    nuevos,
    vueltas: macs.map((m) => ({ mac: m, volvioS: volvioS(m, episodio.inicioTs, caidas, porSm) })),
    parcial: macs.length === 0 || episodio.inicioIncierto === true,
  };
}

// Al leer (no escribe): el episodio abierto suma los SM que siguieron cayendo y queda parcial; en todos los episodios con
// evidencia se completan las vueltas que faltan, también las posteriores al cierre, hasta el episodio siguiente.
export async function clientesAlLeer({ repos, evento, ahora }) {
  const episodios = evento.episodios ?? [];
  const conEvidencia = episodios.filter((e) => e.evidencia);
  if (!conEvidencia.length) return evento;
  const ultimo = episodios.at(-1);
  let caidas = new Map();
  if (ultimo.evidencia && ultimo.finTs == null) {
    caidas = primerasCaidas(await repos.leerTransicionesAp(evento.mac, ultimo.inicioTs - VENTANA_INICIO_MS, ahora));
    const lista = (ultimo.evidencia.clientes ??= []);
    const conocidos = new Set(lista.map((c) => c.mac));
    for (const t of caidas.values()) if (!conocidos.has(t.smMac)) lista.push(clienteDe(t));
    ultimo.evidencia.parcial = true;
  }
  const macs = [...new Set(conEvidencia.flatMap((e) => (e.evidencia.clientes ?? []).map((c) => c.mac)))];
  const porSm = agruparVueltas(await repos.leerVueltasSm(macs, Math.min(...conEvidencia.map((e) => e.inicioTs)), ahora));
  for (const ep of conEvidencia) {
    const hasta = episodios[episodios.indexOf(ep) + 1]?.inicioTs ?? Infinity;
    for (const c of ep.evidencia.clientes ?? []) {
      if (Number.isFinite(c.volvioS)) continue;
      const s = volvioS(c.mac, ep.inicioTs, ep === ultimo ? caidas : new Map(), porSm, hasta);
      if (s !== null) c.volvioS = s;
    }
  }
  return evento;
}
