// Agrupa eventos de AP en incidentes de torre y de red. Funcion pura: sin reloj, base ni red.
// El estado es JSON serializable y `agrupar` no lo muta.
import { umbrales as umbralesIniciales } from "../config/umbrales.js";

export function estadoInicialAgrupador() {
  return {
    pendientes: [], // inicios recientes, solo durante la ventana: [{ mac, torre, eventoId, ts, vistoTs }]
    abiertos: [],   // eventoId de eventos de AP abiertos
    inciertos: [],  // eventos abiertos con inicio incierto: [{ eventoId, torre }]; no abren incidente pero se unen al de su torre
    prolongados: [], // eventoId abiertos con sin contacto prolongado: siguen abiertos pero no retienen su incidente
    torres: {},     // clave de torre -> incidente
    red: null,      // incidente de red; incidente: { clave, eventoIds, ultimoCierreTs, rotulo? }
  };
}

const CLASE_GRADUAL = "gradual";
export const ROTULO_YA_CAIDOS = "Ya estaban caídos al primer contacto";

export function agrupar(estadoPrevio, cambiosConAp, ts, total, umbrales = umbralesIniciales, { rotulo } = {}) {
  const u = umbrales;
  const e = JSON.parse(JSON.stringify(estadoPrevio));
  const salida = [];
  const abierto = (id) => e.abiertos.includes(id);
  e.prolongados ??= [];
  e.inciertos ??= [];
  const abiertoInc = (inc) => inc.eventoIds.some((id) => abierto(id) && !e.prolongados.includes(id));

  // Une ids al incidente; emite "suma" solo si aporta ids nuevos.
  const sumar = (inc, alcance, ids) => {
    const nuevos = ids.filter((id) => !inc.eventoIds.includes(id));
    if (!nuevos.length) return;
    inc.eventoIds.push(...nuevos);
    salida.push({ tipo: "suma", alcance, clave: inc.clave, eventoIds: nuevos });
  };

  for (const { mac, torre, eventoId, cambio } of cambiosConAp ?? []) {
    const t = cambio.tipo;
    if (t === "reclasifica") continue;
    if (t === "prolongado") {
      e.prolongados = e.prolongados.filter((id) => id !== eventoId);
      if (cambio.activo) e.prolongados.push(eventoId);
      continue;
    }
    if (t === "cierra") {
      e.abiertos = e.abiertos.filter((id) => id !== eventoId);
      e.prolongados = e.prolongados.filter((id) => id !== eventoId);
      e.inciertos = e.inciertos.filter((p) => p.eventoId !== eventoId);
      const inc = [e.red, ...Object.values(e.torres)].find((i) => i && i.eventoIds.includes(eventoId));
      if (inc) inc.ultimoCierreTs = Math.max(inc.ultimoCierreTs ?? -Infinity, cambio.finTs ?? ts);
      continue;
    }
    // abre | reabre
    if (!abierto(eventoId)) e.abiertos.push(eventoId);
    const tk = torre == null ? null : String(torre);
    // Un evento que ya esta en un incidente se queda ahi. Si no, va a la torre con incidente abierto,
    // y si la torre no tiene, a la red abierta.
    const dueno = [e.red, ...Object.values(e.torres)].find((i) => i && i.eventoIds.includes(eventoId));
    if (dueno) dueno.ultimoCierreTs = null;
    else if (tk != null && e.torres[tk]) sumar(e.torres[tk], "torre", [eventoId]);
    else if (e.red) sumar(e.red, "red", [eventoId]);
    if (cambio.inicioIncierto === true) {
      if (!e.inciertos.some((p) => p.eventoId === eventoId)) e.inciertos.push({ eventoId, torre: torre ?? null });
    } else if (cambio.clase !== CLASE_GRADUAL) {
      const tsEv = t === "abre" ? cambio.inicioTs : ts;
      e.pendientes.push({ mac, torre: torre ?? null, eventoId, ts: tsEv, vistoTs: ts });
    }
  }

  // Los inicios solo se guardan durante el largo de la ventana, desde que se vieron: con varias muestras para abrir, el
  // inicio de un sin contacto ya puede ser más viejo que la ventana. Cuáles van juntos lo decide `ts` (buscarVentana).
  e.pendientes = e.pendientes.filter((p) => (p.vistoTs ?? p.ts) >= ts - u.incidenteVentanaMs);
  const ordenados = [...e.pendientes].sort((a, b) => a.ts - b.ts);

  // Primera ventana (desde cada inicio) que cumple `acepta`; cuenta cada AP una sola vez.
  const buscarVentana = (lista, acepta) => {
    for (let i = 0; i < lista.length; i++) {
      const w = [];
      const macs = new Set();
      for (let j = i; j < lista.length && lista[j].ts - lista[i].ts <= u.incidenteVentanaMs; j++) {
        if (macs.has(lista[j].mac)) continue;
        macs.add(lista[j].mac);
        w.push(lista[j]);
      }
      if (acepta(w)) return w;
    }
    return null;
  };

  // Incidente de red: mas de redPct % de los AP y en mas de una torre.
  if (!e.red && total > 0) {
    const w = buscarVentana(
      ordenados,
      (v) => (v.length * 100) / total > u.redPct && new Set(v.filter((p) => p.torre != null).map((p) => String(p.torre))).size > 1,
    );
    if (w) {
      const ids = [];
      const meter = (id) => { if (!ids.includes(id)) ids.push(id); };
      // Solo se absorben las torres que abrieron dentro de la ventana.
      for (const [k, inc] of Object.entries(e.torres)) {
        if (inc.aperturaTs < ts - u.incidenteVentanaMs) continue;
        salida.push({ tipo: "cierra", alcance: "torre", clave: inc.clave, eventoIds: [...inc.eventoIds], motivo: "absorbido" });
        inc.eventoIds.forEach(meter);
        delete e.torres[k];
      }
      // Los eventos de la ventana que ya estan en una torre que sigue abierta se quedan en ella.
      const enTorres = new Set(Object.values(e.torres).flatMap((i) => i.eventoIds));
      w.filter((p) => !enTorres.has(p.eventoId)).forEach((p) => meter(p.eventoId));
      const torresVentana = new Set(w.filter((p) => p.torre != null).map((p) => String(p.torre)));
      e.inciertos.filter((p) => torresVentana.has(String(p.torre)) && !enTorres.has(p.eventoId)).forEach((p) => meter(p.eventoId));
      e.red = { clave: "red", eventoIds: ids, ultimoCierreTs: null };
      const apertura = { tipo: "abre", alcance: "red", clave: "red", eventoIds: [...ids] };
      if (rotulo) { e.red.rotulo = rotulo; apertura.rotulo = rotulo; }
      salida.push(apertura);
    }
  }

  // Incidentes de torre. Con red abierta los eventos ya se sumaron a ella.
  if (!e.red) {
    const porTorre = new Map();
    for (const p of ordenados) {
      if (p.torre == null) continue;
      const k = String(p.torre);
      if (e.torres[k]) continue;
      if (!porTorre.has(k)) porTorre.set(k, []);
      porTorre.get(k).push(p);
    }
    for (const [k, lista] of porTorre) {
      const w = buscarVentana(lista, (v) => v.length >= u.incidenteTorreAps);
      if (!w) continue;
      // También los de inicio incierto de esa torre que ya estaban abiertos y sin incidente.
      const ids = w.map((p) => p.eventoId);
      for (const p of e.inciertos) if (String(p.torre) === k && !ids.includes(p.eventoId)) ids.push(p.eventoId);
      e.torres[k] = { clave: lista[0].torre, eventoIds: ids, ultimoCierreTs: null, aperturaTs: ts };
      salida.push({ tipo: "abre", alcance: "torre", clave: lista[0].torre, eventoIds: [...ids] });
    }

    // AP que ya estaban caídos (inicio incierto), sin ventana: si una torre sin incidente junta incidenteTorreAps de ellos
    // abiertos y no prolongados, se agrupan en un incidente rotulado. Salen de `inciertos`: si el incidente cierra porque
    // pasan a prolongados, no se vuelve a abrir otro con los mismos AP.
    const porTorreIncierta = new Map();
    for (const p of e.inciertos) {
      if (p.torre == null || e.torres[String(p.torre)] || e.prolongados.includes(p.eventoId)) continue;
      const k = String(p.torre);
      if (!porTorreIncierta.has(k)) porTorreIncierta.set(k, []);
      porTorreIncierta.get(k).push(p);
    }
    for (const [k, lista] of porTorreIncierta) {
      if (lista.length < u.incidenteTorreAps) continue;
      const ids = lista.map((p) => p.eventoId);
      e.torres[k] = { clave: lista[0].torre, eventoIds: ids, ultimoCierreTs: null, aperturaTs: ts, rotulo: ROTULO_YA_CAIDOS };
      e.inciertos = e.inciertos.filter((p) => !ids.includes(p.eventoId));
      salida.push({ tipo: "abre", alcance: "torre", clave: lista[0].torre, eventoIds: [...ids], rotulo: ROTULO_YA_CAIDOS });
    }
  }

  // Cierre: todos recuperados y 15 min desde el ultimo cierre. Una recaida lo reinicia.
  const evaluarCierre = (inc, alcance, borrar) => {
    if (abiertoInc(inc)) return;
    if (inc.ultimoCierreTs == null) inc.ultimoCierreTs = ts;
    if (ts - inc.ultimoCierreTs >= u.incidenteCierreMs) {
      salida.push({ tipo: "cierra", alcance, clave: inc.clave, eventoIds: [...inc.eventoIds] });
      borrar();
    }
  };
  if (e.red) evaluarCierre(e.red, "red", () => { e.red = null; });
  for (const [k, inc] of Object.entries(e.torres)) evaluarCierre(inc, "torre", () => { delete e.torres[k]; });

  return { estado: e, cambios: salida };
}
