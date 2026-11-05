// Listas de campos pedidas a cnMaestro (spec 5.1). Siempre incluyen eType y mode:
// una lista corta sin eType llegó a devolver HTTP 500.
// `name` y `sw_version` no existen en la respuesta real, por eso no están; `model` sí.

export const CAMPOS_RONDA = [
  "tid", "nid", "mac", "pmac", "eType", "mode", "loc", "online", "offline",
  "totalDevices", "lstUpd", "model", "sn",
  "sys.online", "sys.nosta", "sys.cpus", "sys.upTime", "sys.dnTime", "sys.rebCnt",
  "sys.lastCls", "sys.lastRbt",
  "radio.dlTPut", "radio.ulTPut", "radio.dlframeutil",
  "radio.dlRetransPktsPer", "radio.ulRetransPktsPer", "radio.dropCount",
  "radio.dlRSSI", "radio.ulRSSI", "radio.dlSNR", "radio.ulSNR",
  "radio.dlMCS", "radio.ulMCS", "radio.txPower", "radio.rfFreq", "radio.chWidth",
  "radio.dfsSts", "radio.txcap", "radio.txqul",
  "gps.numTracked", "gps.syncState", "alarms.critical", "alarms.major",
].join(",");

// Identidad: nombre, IP y firmware no vienen en la lista de ronda. Se piden con ruta punteada:
// pedir los objetos enteros (net, cfg, mgmt) devuelve HTTP 500 en la API real.
export const CAMPOS_IDENTIDAD = "mac,eType,mode,tid,nid,model,sn,cfg.name,net.ip,mgmt.actSw";
