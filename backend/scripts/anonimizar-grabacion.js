// Convierte la grabación real (~/mh-medicion/rondas) en el fixture de pruebas de aceptación.
//
// Uso (una vez, con acceso a cnMaestro):
//   node --env-file=../.env scripts/anonimizar-grabacion.js tabla  <tabla.json>
//       Pide a la API real (cliente existente, CAMPOS_IDENTIDAD) la tabla MAC -> { tid, nid }.
//   node scripts/anonimizar-grabacion.js fixture <rondas/> <afectados.txt> <tabla.json> <salida.json.gz>
//       Genera el fixture. Variables: CNMAESTRO_HOST (def. 181.225.12.100), CNMAESTRO_CERT_PATH
//       (def. ~/MaestroHub/certs/cnmaestro.pem), CNMAESTRO_USER y CNMAESTRO_PASS (solo modo tabla).
//
// La clave del HMAC es aleatoria y se descarta al terminar: el mapeo no se puede reconstruir.
// El resultado reproduce el formato crudo de cnMaestro (eType, tid, nid) para pasar por normalizarRonda.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { createHmac, randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";

const AP_SYS = ["online", "nosta", "cpus", "upTime", "dnTime", "rebCnt"];
const AP_RADIO = ["dlTPut", "ulTPut", "dlframeutil", "dlRetransPktsPer", "dropCount", "rfFreq", "chWidth", "txPower", "dfsSts"];
const SM_RADIO = ["dlRSSI", "ulRSSI", "dlSNR", "ulSNR", "dlMCS", "ulMCS", "dlRetransPktsPer", "ulRetransPktsPer", "txcap", "txqul", "txPower", "dlTPut", "ulTPut"];
const TORRE_AFECTADA = "torre-Y";

const elegir = (o, claves) => Object.fromEntries(claves.filter((k) => o?.[k] !== undefined).map((k) => [k, o[k]]));
// Solo código y fecha del motivo: el resto de cada entrada no sirve y puede identificar.
const motivos = (l) => (Array.isArray(l) ? l.slice(0, 1).map((m) => elegir(m, ["code", "uTs"])) : undefined);

export function crearSeudonimizador(clave = randomBytes(32)) {
  const h = (tipo, v) => createHmac("sha256", clave).update(`${tipo}|${v}`).digest("hex");
  const mac = (m) => {
    if (!m) return m;
    const x = h("mac", String(m).toUpperCase());
    // 02 = administrada localmente: nunca coincide con una MAC real de fabricante.
    return ["02", ...[0, 2, 4, 6, 8].map((i) => x.slice(i, i + 2))].join(":").toUpperCase();
  };
  const torre = (t) => (t == null ? null : `torre-${h("tid", t).slice(0, 6)}`);
  const red = (n) => (n == null ? null : `red-${h("nid", n).slice(0, 4)}`);
  return { mac, torre, red };
}

function convertirAp(d, sp, tabla, torreDe) {
  const fila = tabla[d.m] ?? null;
  return {
    mac: sp.mac(d.m), pmac: d.p ? sp.mac(d.p) : "", mode: "ap", eType: "ePMP", lstUpd: d.u,
    online: d.on, offline: d.off, totalDevices: d.tot, model: d.mod ?? null,
    tid: torreDe(fila?.tid), nid: sp.red(fila?.nid ?? null),
    sys: { ...elegir(d.s, AP_SYS), lastCls: motivos(d.s?.lastCls), lastRbt: motivos(d.s?.lastRbt) },
    radio: elegir(d.r, AP_RADIO),
    gps: elegir(d.g, ["numTracked", "syncState"]),
    alarms: elegir(d.a, ["critical", "major"]),
  };
}

function convertirSm(d, sp, { conRadio }) {
  return {
    mac: sp.mac(d.m), pmac: d.p ? sp.mac(d.p) : "", mode: "sm", eType: "ePMP", lstUpd: d.u,
    sys: { online: d.s?.online, dnTime: d.s?.dnTime, lastCls: motivos(d.s?.lastCls) },
    ...(conRadio ? { radio: elegir(d.r, SM_RADIO) } : {}),
  };
}

export function crearFixture({ rondas, afectados, tabla, conRadioSm = true, clave }) {
  const sp = crearSeudonimizador(clave);
  const torresAfectadas = new Set(afectados.map((m) => tabla[m]?.tid ?? null));
  if (torresAfectadas.size !== 1 || torresAfectadas.has(null)) {
    throw new Error(`Los AP afectados deben estar todos en la API y en una sola torre; torres distintas: ${torresAfectadas.size}`);
  }
  const [tidAfectada] = torresAfectadas;
  const torreDe = (t) => (t == null ? null : t === tidAfectada ? TORRE_AFECTADA : sp.torre(t));
  return {
    rondas: rondas.map((r) => ({
      ts: r.ts,
      equipos: r.ds.map((d) => (d.o === "ap" ? convertirAp(d, sp, tabla, torreDe) : convertirSm(d, sp, { conRadio: conRadioSm }))),
    })),
    afectados: afectados.map((m) => sp.mac(m)),
  };
}

function leerRondas(dir) {
  return fs.readdirSync(dir).filter((f) => f.endsWith(".json.gz")).sort()
    .map((f) => JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(dir, f)))));
}

async function pedirTabla(salida) {
  const { crearCliente } = await import("../src/colector/clienteCnMaestro.js");
  const { CAMPOS_IDENTIDAD } = await import("../src/colector/campos.js");
  const cliente = crearCliente({
    host: process.env.CNMAESTRO_HOST || "181.225.12.100",
    usuario: process.env.CNMAESTRO_USER,
    clave: process.env.CNMAESTRO_PASS,
    certPem: fs.readFileSync(process.env.CNMAESTRO_CERT_PATH || path.join(os.homedir(), "MaestroHub/certs/cnmaestro.pem")),
  });
  const { equipos } = await cliente.consultar(CAMPOS_IDENTIDAD);
  const tabla = {};
  for (const e of equipos) if (e?.mac) tabla[e.mac] = { tid: e.tid ?? null, nid: e.nid ?? null };
  fs.writeFileSync(salida, JSON.stringify(tabla), { mode: 0o600 });
  console.log(`tabla: ${Object.keys(tabla).length} equipos -> ${salida}`);
}

function main(args) {
  const [modo, ...resto] = args;
  if (modo === "tabla" && resto.length === 1) return pedirTabla(resto[0]);
  if (modo === "fixture" && resto.length === 4) {
    const [dir, archAfectados, archTabla, salida] = resto;
    const rondas = leerRondas(dir);
    const afectados = fs.readFileSync(archAfectados, "utf8").split(/\s+/).filter(Boolean);
    const tabla = JSON.parse(fs.readFileSync(archTabla, "utf8"));
    let fixture = crearFixture({ rondas, afectados, tabla });
    let buf = zlib.gzipSync(JSON.stringify(fixture), { level: 9 });
    let conRadioSm = true;
    if (buf.length > 5 * 1024 * 1024) { // límite del plan; se informa
      conRadioSm = false;
      fixture = crearFixture({ rondas, afectados, tabla, conRadioSm });
      buf = zlib.gzipSync(JSON.stringify(fixture), { level: 9 });
    }
    fs.writeFileSync(salida, buf);
    console.log(`fixture: ${rondas.length} rondas, ${(buf.length / 1048576).toFixed(2)} MB, radio de SM: ${conRadioSm ? "sí" : "no"}`);
    return undefined;
  }
  console.error("uso: tabla <tabla.json> | fixture <rondas/> <afectados.txt> <tabla.json> <salida.json.gz>");
  process.exitCode = 2;
  return undefined;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main(process.argv.slice(2));
