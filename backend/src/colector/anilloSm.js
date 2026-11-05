// Anillo en memoria con las últimas `n` muestras de cada SM y agregados por AP.
// Los agregados usan la muestra más reciente de cada SM que apareció en la última
// ronda vista y está en línea: un SM ausente o caído no aporta valores viejos.

const CAMPOS = ["dlRSSI", "ulRSSI", "dlSNR", "ulSNR", "dlMCS", "ulMCS", "retransDl", "retransUl", "txcap"];

function resumen(valores) {
  if (valores.length === 0) return null;
  const v = [...valores].sort((a, b) => a - b);
  const m = v.length >> 1;
  return { mediana: v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2, min: v[0], max: v[v.length - 1] };
}

export function crearAnilloSm(n = 10) {
  const porSm = new Map(); // mac -> muestras (más antigua primero)
  let tsMax = -Infinity;

  return {
    agregar(sm) {
      const ts = typeof sm.ts === "number" ? sm.ts : 0;
      const lista = porSm.get(sm.mac) ?? [];
      lista.push({ ...sm, ts });
      if (lista.length > n) lista.splice(0, lista.length - n);
      porSm.set(sm.mac, lista);
      if (ts > tsMax) tsMax = ts;
    },

    // Más reciente primero.
    ultimas(mac) {
      return [...(porSm.get(mac) ?? [])].reverse();
    },

    agregadosPorAp() {
      const grupos = new Map(); // apMac -> SMs vigentes
      for (const lista of porSm.values()) {
        const sm = lista[lista.length - 1];
        if (sm.ts !== tsMax || !sm.apMac) continue;
        if (!grupos.has(sm.apMac)) grupos.set(sm.apMac, []);
        grupos.get(sm.apMac).push(sm);
      }
      const salida = new Map();
      for (const [apMac, sms] of grupos) {
        const enLinea = sms.filter((s) => s.enLinea === true);
        const agg = { smOnline: enLinea.length };
        for (const c of CAMPOS) {
          agg[c] = resumen(enLinea.map((s) => s.metricas?.[c]).filter((x) => typeof x === "number" && Number.isFinite(x)));
        }
        salida.set(apMac, agg);
      }
      return salida;
    },
  };
}
