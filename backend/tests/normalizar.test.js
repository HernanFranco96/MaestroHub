import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizarRonda, normalizarIdentidad } from "../src/colector/normalizar.js";
import { CAMPOS_RONDA, CAMPOS_IDENTIDAD } from "../src/colector/campos.js";

const ap = (extra = {}) => ({
  eType: "ePMP", mode: "ap", mac: "AA:01", tid: "T1", nid: "N1", model: "Force 300", online: 10, offline: 2,
  lstUpd: 1700000000000,
  sys: { online: true, nosta: 12, cpus: 30, rebCnt: 3, lastCls: [{ code: "X1" }], lastRbt: [{ code: "R1" }] },
  radio: { dlTPut: 100, ulTPut: 50, dlframeutil: 40, txPower: 20, rfFreq: 5800 },
  gps: { syncState: 1, numTracked: 9 }, alarms: { critical: 0, major: 1 },
  ...extra,
});
const sm = (extra = {}) => ({
  eType: "ePMP", mode: "sm", mac: "BB:01", pmac: "AA:01",
  sys: { online: false, dnTime: 77, lastCls: [{ code: "C9" }] },
  radio: { dlRSSI: -60, ulSNR: 30, txcap: 5 }, ...extra,
});

test("campos: incluyen eType, mode y model; excluyen name y sw_version", () => {
  const l = CAMPOS_RONDA.split(",");
  assert.ok(l.includes("eType") && l.includes("mode") && l.includes("model"));
  assert.ok(!l.includes("name") && !l.includes("sw_version"));
  const id = CAMPOS_IDENTIDAD.split(",");
  assert.ok(id.includes("eType") && id.includes("mode"));
  assert.ok(!id.some((c) => ["net", "cfg", "mgmt"].includes(c)), "objetos enteros dan HTTP 500");
  assert.ok(id.includes("cfg.name") && id.includes("net.ip") && id.includes("mgmt.actSw"));
});

test("filtra_solo_epmp", () => {
  const r = normalizarRonda([
    { eType: "C3VoIP", mode: "ap", mac: "X" }, { eType: "cnmatrix", mode: "ap", mac: "Y" },
    { eType: "ePMP", mac: "Z" }, ap(), sm(),
  ], 1);
  assert.equal(r.aps.length, 1);
  assert.equal(r.sms.length, 1);
  assert.equal(r.descartados, 0);
});

test("ap y sm se normalizan", () => {
  const r = normalizarRonda([ap(), sm()], 1);
  const a = r.aps[0];
  assert.equal(a.torre, "T1"); assert.equal(a.clientesOnline, 10); assert.equal(a.clientesOffline, 2);
  assert.equal(a.enLinea, true); assert.equal(a.nosta, 12); assert.equal(a.metricas.cpu, 30);
  assert.equal(a.metricas.frameDl, 40); assert.equal(a.metricas.gpsSats, 9); assert.equal(a.metricas.alarmasMaj, 1);
  assert.equal(a.metricas.dropCount, null);
  const s = r.sms[0];
  assert.equal(s.apMac, "AA:01"); assert.equal(s.dnTime, 77); assert.equal(s.enLinea, false);
  assert.equal(s.metricas.dlRSSI, -60); assert.equal(s.metricas.txcap, 5);
});

test("numero_invalido_es_null", () => {
  const r = normalizarRonda([ap({ radio: { txPower: "N/A", dlTPut: NaN, ulTPut: Infinity, rfFreq: 5800 } })], 1);
  assert.equal(r.aps[0].metricas.txPower, null);
  assert.equal(r.aps[0].metricas.dlTPut, null);
  assert.equal(r.aps[0].metricas.ulTPut, null);
  assert.equal(r.aps[0].metricas.rfFreq, 5800);
});

test("online_no_booleano_es_null: sin sys", () => {
  const sinSys = ap();
  delete sinSys.sys;
  const a = normalizarRonda([sinSys], 1).aps[0];
  assert.equal(a.enLinea, null);
  assert.equal(a.nosta, null); assert.equal(a.metricas.cpu, null); assert.equal(a.motivoCaida, null);
});

test("online como texto o número es null, no false ni true", () => {
  for (const v of ["true", "false", "", 1, 0]) {
    assert.equal(normalizarRonda([ap({ sys: { online: v } })], 1).aps[0].enLinea, null);
    assert.equal(normalizarRonda([sm({ sys: { online: v } })], 1).sms[0].enLinea, null);
  }
});

test("sin radio: métricas null y no lanza", () => {
  const sinRadio = ap();
  delete sinRadio.radio;
  const r = normalizarRonda([sinRadio, sm({ radio: undefined })], 1);
  assert.equal(r.aps[0].metricas.dlTPut, null);
  assert.equal(r.sms[0].metricas.dlRSSI, null);
});

test("sin_mac_se_descarta", () => {
  const r = normalizarRonda([ap({ mac: undefined }), ap({ mac: "" }), ap({ mac: 5 }), ap()], 1);
  assert.equal(r.aps.length, 1);
  assert.equal(r.descartados, 3);
});

test("tid_vacio_es_null y model vacío es null", () => {
  const a = normalizarRonda([ap({ tid: "", nid: "  ", model: "" })], 1).aps[0];
  assert.equal(a.torre, null); assert.equal(a.red, null); assert.equal(a.modelo, null);
});

test("motivo: sys.lastCls[0].code y lastRbt[0].code; vacíos dan null", () => {
  const a = normalizarRonda([ap()], 1).aps[0];
  assert.equal(a.motivoCaida, "X1"); assert.equal(a.motivoReinicio, "R1");
  const b = normalizarRonda([ap({ sys: { online: true, lastCls: [], lastRbt: "x" } })], 1).aps[0];
  assert.equal(b.motivoCaida, null); assert.equal(b.motivoReinicio, null);
  assert.equal(normalizarRonda([sm()], 1).sms[0].motivoCaida, "C9");
});

test("entrada no lista o elementos nulos no lanzan", () => {
  assert.deepEqual(normalizarRonda(null, 1), { aps: [], sms: [], descartados: 0 });
  assert.equal(normalizarRonda([null, 3, "x", ap()], 1).aps.length, 1);
  assert.deepEqual(normalizarIdentidad(undefined), []);
});

test("identidad_lee_cfg_net_mgmt", () => {
  const [i] = normalizarIdentidad([
    ap({ sn: "S1", cfg: { name: "Torre Norte" }, net: { ip: "10.0.0.5" }, mgmt: { actSw: "4.7.1" } }),
    sm({ cfg: { name: "no" } }),
    { eType: "cnmatrix", mode: "ap", mac: "Q" },
  ]);
  assert.deepEqual(i, { mac: "AA:01", nombre: "Torre Norte", ip: "10.0.0.5", modelo: "Force 300", firmware: "4.7.1", torre: "T1", red: "N1", serie: "S1" });
});

test("identidad sin cfg/net/mgmt da null", () => {
  const [i] = normalizarIdentidad([ap()]);
  assert.equal(i.nombre, null); assert.equal(i.ip, null); assert.equal(i.firmware, null);
});

test("el AP lleva dnTime de sys.dnTime; dato raro pasa a null", () => {
  const base = { eType: "ePMP", mode: "ap", mac: "A1" };
  assert.equal(normalizarRonda([{ ...base, sys: { dnTime: 1700000000000 } }], 0).aps[0].dnTime, 1700000000000);
  assert.equal(normalizarRonda([{ ...base, sys: { dnTime: "ayer" } }], 0).aps[0].dnTime, null);
  assert.equal(normalizarRonda([{ ...base }], 0).aps[0].dnTime, null);
});
