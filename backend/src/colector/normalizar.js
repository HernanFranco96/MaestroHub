// Funciones puras: equipos crudos de cnMaestro -> muestras normalizadas.
// Un dato raro (campo ausente, texto donde va un número, MAC faltante) se ignora o
// pasa a null; nunca lanza.

const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const bool = (v) => (typeof v === "boolean" ? v : null);
const texto = (v) => (typeof v === "string" && v.trim() !== "" ? v : null);
const obj = (v) => (v !== null && typeof v === "object" ? v : {});
const primerCodigo = (lista) => {
  const c = Array.isArray(lista) ? obj(lista[0]).code : undefined;
  return typeof c === "string" || typeof c === "number" ? c : null;
};

// Solo ePMP en modo ap o sm; no se filtra por modelo.
const esEpmp = (e) => e && typeof e === "object" && e.eType === "ePMP" && (e.mode === "ap" || e.mode === "sm");

function normalizarAp(e, mac) {
  const sys = obj(e.sys), radio = obj(e.radio), gps = obj(e.gps), alarms = obj(e.alarms);
  return {
    mac,
    torre: texto(e.tid),
    red: texto(e.nid),
    modelo: texto(e.model),
    enLinea: bool(sys.online),
    clientesOnline: num(e.online),
    clientesOffline: num(e.offline),
    nosta: num(sys.nosta),
    dnTime: num(sys.dnTime),
    lstUpd: e.lstUpd ?? null,
    motivoCaida: primerCodigo(sys.lastCls),
    motivoReinicio: primerCodigo(sys.lastRbt),
    metricas: {
      cpu: num(sys.cpus),
      dlTPut: num(radio.dlTPut),
      ulTPut: num(radio.ulTPut),
      frameDl: num(radio.dlframeutil),
      retransDl: num(radio.dlRetransPktsPer),
      dropCount: num(radio.dropCount),
      rfFreq: num(radio.rfFreq),
      chWidth: num(radio.chWidth),
      txPower: num(radio.txPower),
      dfsSts: num(radio.dfsSts),
      gpsSync: num(gps.syncState),
      gpsSats: num(gps.numTracked),
      rebCnt: num(sys.rebCnt),
      alarmasCrit: num(alarms.critical),
      alarmasMaj: num(alarms.major),
    },
  };
}

function normalizarSm(e, mac) {
  const sys = obj(e.sys), radio = obj(e.radio);
  return {
    mac,
    apMac: texto(e.pmac),
    enLinea: bool(sys.online),
    dnTime: num(sys.dnTime),
    motivoCaida: primerCodigo(sys.lastCls),
    lstUpd: e.lstUpd ?? null,
    metricas: {
      dlRSSI: num(radio.dlRSSI),
      ulRSSI: num(radio.ulRSSI),
      dlSNR: num(radio.dlSNR),
      ulSNR: num(radio.ulSNR),
      dlMCS: num(radio.dlMCS),
      ulMCS: num(radio.ulMCS),
      retransDl: num(radio.dlRetransPktsPer),
      retransUl: num(radio.ulRetransPktsPer),
      txcap: num(radio.txcap),
      txqul: num(radio.txqul),
      txPower: num(radio.txPower),
      dlTPut: num(radio.dlTPut),
      ulTPut: num(radio.ulTPut),
    },
  };
}

// `_ts` se recibe por contrato con quien llama; las muestras no lo copian.
export function normalizarRonda(crudos, _ts) {
  const aps = [], sms = [];
  let descartados = 0;
  for (const e of Array.isArray(crudos) ? crudos : []) {
    if (!esEpmp(e)) continue;
    const mac = texto(e.mac);
    if (!mac) { descartados++; continue; }
    if (e.mode === "ap") aps.push(normalizarAp(e, mac));
    else sms.push(normalizarSm(e, mac));
  }
  return { aps, sms, descartados };
}

export function normalizarIdentidad(crudos) {
  const salida = [];
  for (const e of Array.isArray(crudos) ? crudos : []) {
    if (!esEpmp(e) || e.mode !== "ap") continue;
    const mac = texto(e.mac);
    if (!mac) continue;
    salida.push({
      mac,
      nombre: texto(obj(e.cfg).name),
      ip: texto(obj(e.net).ip),
      modelo: texto(e.model),
      firmware: texto(obj(e.mgmt).actSw),
      torre: texto(e.tid),
      red: texto(e.nid),
      serie: texto(e.sn),
    });
  }
  return salida;
}
