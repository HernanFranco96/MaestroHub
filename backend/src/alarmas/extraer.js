// De una ronda cruda grabada ({ ts, equipos }) saca un AP y sus SM (por pmac). Pura: sin reloj, base ni red; nunca lanza.
// Pasa por normalizarRonda equipo por equipo, de modo que valida igual que el colector.
import { normalizarRonda } from "../colector/normalizar.js";

const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const obj = (v) => (v !== null && typeof v === "object" ? v : {});

export const CAMPOS_RADIO = ["dlRSSI", "ulRSSI", "dlSNR", "ulSNR", "dlMCS", "ulMCS", "dlRetrans", "ulRetrans", "txcap", "txqul", "dlTPut", "ulTPut"];

function smDeAlarma(e) {
  const sm = normalizarRonda([e]).sms[0];
  if (!sm) return null;
  const m = sm.metricas;
  return {
    mac: sm.mac,
    enLinea: sm.enLinea,
    dnTime: sm.dnTime,
    motivo: sm.motivoCaida,
    upTime: num(obj(e.sys).upTime),
    radio: {
      dlRSSI: m.dlRSSI, ulRSSI: m.ulRSSI, dlSNR: m.dlSNR, ulSNR: m.ulSNR, dlMCS: m.dlMCS, ulMCS: m.ulMCS,
      dlRetrans: m.retransDl, ulRetrans: m.retransUl, txcap: m.txcap, txqul: m.txqul, dlTPut: m.dlTPut, ulTPut: m.ulTPut,
    },
    lstUpd: sm.lstUpd,
  };
}

// Los SM de todos los AP de la ronda en una sola pasada: { [apMac]: sms[] }, los mismos SM y en el mismo orden que
// extraerDeRonda(ronda, apMac).sms. El colector lo graba como índice de cada ronda (colector/rondas.js escribirIndice) para
// que el armador no tenga que descomprimir y parsear la ronda entera (~15 MB) por cada alarma.
export function smsPorAp(ronda) {
  const porAp = Object.create(null);
  for (const e of Array.isArray(ronda?.equipos) ? ronda.equipos : []) {
    if (!e || typeof e !== "object" || e.mode !== "sm" || typeof e.pmac !== "string") continue;
    const sm = smDeAlarma(e);
    if (sm) (porAp[e.pmac] ??= []).push(sm);
  }
  return porAp;
}

export function extraerDeRonda(ronda, apMac) {
  let ap = null;
  const sms = [];
  const equipos = Array.isArray(ronda?.equipos) ? ronda.equipos : [];
  for (const e of equipos) {
    if (!e || typeof e !== "object") continue;
    if (e.mode === "ap" && e.mac === apMac && ap === null) ap = normalizarRonda([e]).aps[0] ?? null;
    else if (e.mode === "sm" && e.pmac === apMac) {
      const sm = smDeAlarma(e);
      if (sm) sms.push(sm);
    }
  }
  return { ap, sms };
}
