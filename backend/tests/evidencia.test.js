import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { armarEvidencia, confirmarAlVolver, banderas, calcularBandas, valoresConBandas } from "../src/comparador/evidencia.js";

const T0 = 1_700_000_000_000;
const INICIO = T0 + 600_000;

const doc = (lstUpd, metricas = {}, extra = {}) => ({
  mac: "AA", lstUpd, ts: lstUpd, nosta: 40, clientesOnline: 40, agregadosSm: null,
  metricas: { cpu: 10, dropCount: 0, rebCnt: 0, rfFreq: 5500, chWidth: 20, txPower: 20, dfsSts: 0, gpsSync: 1, ...metricas },
  ...extra,
});
const valor = (ev, campo) => ev.valores.find((v) => v.campo === campo);
const bandaOk = (mediana, q1, q3, n = 50) => ({ mediana, q1, q3, n });

describe("armarEvidencia", () => {
  it("antiguedad: ultima metrica 240 s antes del inicio", () => {
    const ev = armarEvidencia({ inicioTs: INICIO, metricasPrevias: [doc(INICIO - 240_000, { cpu: 12 })], bandas: {}, smAfectados: [] });
    assert.equal(valor(ev, "cpu").antiguedadS, 240);
    assert.equal(valor(ev, "cpu").ultimo, 12);
  });

  it("fuera_de_banda: mediana +- 1,5 IQR, estricto", () => {
    const b = { cpu: bandaOk(10, 8, 12) }; // IQR 4 -> [4, 16]
    const f = (cpu) => valor(armarEvidencia({ inicioTs: INICIO, metricasPrevias: [doc(INICIO - 30_000, { cpu })], bandas: b }), "cpu").estado;
    assert.equal(f(16), "normal");
    assert.equal(f(4), "normal");
    assert.equal(f(16.1), "fuera");
    assert.equal(f(3.9), "fuera");
  });

  it("IQR 0 con valor igual es normal; distinto es fuera", () => {
    const b = { dropCount: bandaOk(0, 0, 0) };
    const f = (d) => valor(armarEvidencia({ inicioTs: INICIO, metricasPrevias: [doc(INICIO - 30_000, { dropCount: d })], bandas: b }), "dropCount").estado;
    assert.equal(f(0), "normal");
    assert.equal(f(1), "fuera");
  });

  it("pocos_datos_sin_referencia: menos de 20 valores, banda nula o sin ultimo", () => {
    const prev = [doc(INICIO - 30_000, { cpu: 99 })];
    const ev = armarEvidencia({ inicioTs: INICIO, metricasPrevias: prev, bandas: { cpu: bandaOk(10, 8, 12, 19), dlTPut: null } });
    assert.equal(valor(ev, "cpu").estado, "sin_referencia");
    assert.equal(valor(ev, "dlTPut").estado, "sin_referencia");
    const ev2 = armarEvidencia({ inicioTs: INICIO, metricasPrevias: [doc(INICIO - 1000, { cpu: null })], bandas: { cpu: bandaOk(10, 8, 12) } });
    assert.equal(valor(ev2, "cpu").estado, "sin_referencia");
    assert.equal(valor(ev2, "cpu").ultimo, null);
  });

  it("diez_muestras_distintas: colapsa lstUpd repetidos y limita a 10, ascendente", () => {
    const prev = [];
    for (let i = 0; i < 15; i++) prev.push(doc(T0 + i * 30_000, { cpu: i }));
    prev.push(doc(T0 + 14 * 30_000, { cpu: 14 })); // repetida
    prev.reverse();
    const ev = armarEvidencia({ inicioTs: INICIO, metricasPrevias: prev, bandas: {} });
    const s = valor(ev, "cpu").serie;
    assert.equal(s.length, 10);
    assert.deepEqual(s.map((x) => x.valor), [5, 6, 7, 8, 9, 10, 11, 12, 13, 14]);
    assert.equal(s[0].ts, T0 + 5 * 30_000);
    assert.equal(valor(ev, "cpu").ultimo, 14);
  });

  it("incluye nosta y clientesOnline del nivel superior", () => {
    const ev = armarEvidencia({ inicioTs: INICIO, metricasPrevias: [doc(INICIO - 1000, {}, { nosta: 43, clientesOnline: 41 })], bandas: {} });
    assert.equal(valor(ev, "nosta").ultimo, 43);
    assert.equal(valor(ev, "clientesOnline").ultimo, 41);
  });

  it("cambios_discretos: rfFreq, chWidth, txPower, gpsSync, dfsSts, rebCnt y firmware", () => {
    const a = doc(T0, { rfFreq: 5500, chWidth: 20, txPower: 20, gpsSync: 1, dfsSts: 0, rebCnt: 3 });
    a.firmware = "4.6";
    const b = doc(T0 + 30_000, { rfFreq: 5600, chWidth: 40, txPower: 18, gpsSync: 0, dfsSts: 1, rebCnt: 4 });
    b.firmware = "4.7";
    const ev = armarEvidencia({ inicioTs: INICIO, metricasPrevias: [b, a], bandas: {} });
    const por = Object.fromEntries(ev.cambiosDiscretos.map((c) => [c.campo, c]));
    assert.deepEqual(Object.keys(por).sort(), ["chWidth", "dfsSts", "firmware", "gpsSync", "rebCnt", "rfFreq", "txPower"]);
    assert.deepEqual(por.rfFreq, { campo: "rfFreq", antes: 5500, despues: 5600, ts: T0 + 30_000 });
    assert.equal(por.firmware.antes, "4.6");
    assert.equal(por.firmware.despues, "4.7");
    assert.equal(valor(ev, "rfFreq"), undefined);
  });

  it("sin cambios y sin firmware: lista vacia", () => {
    const ev = armarEvidencia({ inicioTs: INICIO, metricasPrevias: [doc(T0), doc(T0 + 30_000)], bandas: {} });
    assert.deepEqual(ev.cambiosDiscretos, []);
  });

  it("nulos no cuentan como cambio", () => {
    const ev = armarEvidencia({ inicioTs: INICIO, metricasPrevias: [doc(T0, { rfFreq: 5500 }), doc(T0 + 30_000, { rfFreq: null })], bandas: {} });
    assert.deepEqual(ev.cambiosDiscretos, []);
  });

  it("parcial_tras_reinicio: sin SM afectados -> parcial", () => {
    const base = { inicioTs: INICIO, metricasPrevias: [doc(T0)], bandas: {} };
    assert.equal(armarEvidencia({ ...base, smAfectados: [] }).parcial, true);
    assert.equal(armarEvidencia({ ...base, smAfectados: null }).parcial, true);
    assert.equal(armarEvidencia(base).parcial, true);
    const sm = [{ mac: "S1", ultimas: Array.from({ length: 12 }, (_, i) => ({ i })), dnTime: 5, motivoCaida: "x" }];
    const ev = armarEvidencia({ ...base, smAfectados: sm });
    assert.equal(ev.parcial, false);
    assert.equal(ev.clientes.length, 1);
    assert.equal(ev.clientes[0].ultimas.length, 10);
    assert.equal(ev.clientes[0].dnTime, 5);
  });

  it("sin muestras: ultimo null y antiguedad null; no muta entradas; serializable", () => {
    const ev = armarEvidencia({ inicioTs: INICIO, metricasPrevias: [], bandas: {} });
    assert.equal(valor(ev, "cpu").ultimo, null);
    assert.equal(valor(ev, "cpu").antiguedadS, null);
    const prev = [doc(T0 + 30_000), doc(T0)];
    const copia = JSON.stringify(prev);
    const ev2 = armarEvidencia({ inicioTs: INICIO, metricasPrevias: prev, bandas: { cpu: bandaOk(1, 1, 1) } });
    assert.equal(JSON.stringify(prev), copia);
    assert.deepEqual(JSON.parse(JSON.stringify(ev2)), ev2);
  });
});

describe("armarEvidencia: datos raros", () => {
  it("estadoDe: q1 o q3 no finitos dan sin_referencia", () => {
    const prev = [doc(INICIO - 30_000, { cpu: 99 })];
    for (const b of [bandaOk(10, NaN, 12), bandaOk(10, 8, NaN), bandaOk(10, null, 12), bandaOk(10, 8, undefined), bandaOk(10, Infinity, 12)]) {
      const ev = armarEvidencia({ inicioTs: INICIO, metricasPrevias: prev, bandas: { cpu: b } });
      assert.equal(valor(ev, "cpu").estado, "sin_referencia");
    }
  });

  it("smAfectados: entradas que no son objeto se saltan", () => {
    const sm = [null, 3, "x", undefined, { mac: "S1", ultimas: [], dnTime: 5, motivoCaida: "m" }];
    const ev = armarEvidencia({ inicioTs: INICIO, metricasPrevias: [doc(T0)], bandas: {}, smAfectados: sm });
    assert.deepEqual(ev.clientes.map((c) => c.mac), ["S1"]);
    assert.equal(ev.parcial, false);
    const soloRaros = armarEvidencia({ inicioTs: INICIO, metricasPrevias: [doc(T0)], bandas: {}, smAfectados: [null] });
    assert.deepEqual(soloRaros.clientes, []);
    assert.equal(soloRaros.parcial, true);
  });

  it("ultimosDiscretos usa el ultimo valor no nulo", () => {
    const prev = [doc(T0, { rebCnt: 4, rfFreq: 5500 }), doc(T0 + 30_000, { rebCnt: null, rfFreq: null }), doc(T0 + 60_000, { rebCnt: undefined, rfFreq: 5600 })];
    const ev = armarEvidencia({ inicioTs: INICIO, metricasPrevias: prev, bandas: {} });
    assert.equal(ev.ultimosDiscretos.rebCnt, 4);
    assert.equal(ev.ultimosDiscretos.rfFreq, 5600);
    const sin = armarEvidencia({ inicioTs: INICIO, metricasPrevias: [doc(T0, { rebCnt: null })], bandas: {} });
    assert.equal(sin.ultimosDiscretos.rebCnt, null);
  });
});

describe("bandas de la evidencia", () => {
  it("calcularBandas: una banda por campo, ignora nulos", () => {
    const b = calcularBandas([doc(T0, { cpu: 10 }), doc(T0 + 1, { cpu: 20 }), doc(T0 + 2, { cpu: null })]);
    assert.equal(b.cpu.n, 2);
    assert.equal(b.cpu.mediana, 15);
    assert.equal(b.nosta.n, 3);
    assert.equal(b.frameDl.n, 0);
  });

  it("valoresConBandas: conserva el orden de valores y da banda y estado", () => {
    const ev = armarEvidencia({ inicioTs: INICIO, metricasPrevias: [doc(T0, { cpu: 99 })], bandas: {} });
    const r = valoresConBandas(ev, { cpu: bandaOk(10, 8, 12) });
    assert.equal(r.length, ev.valores.length);
    const i = ev.valores.findIndex((v) => v.campo === "cpu");
    assert.equal(r[i].estado, "fuera");
    assert.equal(r[i].banda.mediana, 10);
    const j = ev.valores.findIndex((v) => v.campo === "dlTPut");
    assert.equal(r[j].banda, null);
    assert.equal(r[j].estado, "sin_referencia");
  });
});

describe("confirmarAlVolver", () => {
  const evid = (prev) => armarEvidencia({ inicioTs: INICIO, metricasPrevias: [prev], bandas: {} });
  it("confirma_nosta_bajo: 43 -> 15", () => {
    const r = confirmarAlVolver(evid(doc(T0, {}, { nosta: 43 })), doc(INICIO + 60_000, {}, { nosta: 15 }));
    assert.deepEqual(r, { confirmada: true, motivos: ["nosta_bajo"] });
  });
  it("nosta cae menos de 30 % no confirma; previa 0 no confirma", () => {
    assert.equal(confirmarAlVolver(evid(doc(T0, {}, { nosta: 43 })), doc(INICIO, {}, { nosta: 31 })).confirmada, false);
    assert.equal(confirmarAlVolver(evid(doc(T0, {}, { nosta: 0 })), doc(INICIO, {}, { nosta: 0 })).confirmada, false);
    assert.equal(confirmarAlVolver(evid(doc(T0, {}, { nosta: 10 })), doc(INICIO, {}, { nosta: 7 })).confirmada, true);
  });
  it("confirma_dropcount: 0 -> 164; 0 -> 4 no", () => {
    assert.deepEqual(confirmarAlVolver(evid(doc(T0, { dropCount: 0 })), doc(INICIO, { dropCount: 164 })).motivos, ["dropcount"]);
    assert.equal(confirmarAlVolver(evid(doc(T0, { dropCount: 0 })), doc(INICIO, { dropCount: 4 })).confirmada, false);
    assert.equal(confirmarAlVolver(evid(doc(T0, { dropCount: 0 })), doc(INICIO, { dropCount: 5 })).confirmada, true);
  });
  it("confirma_reinicio: rebCnt sube", () => {
    assert.deepEqual(confirmarAlVolver(evid(doc(T0, { rebCnt: 3 })), doc(INICIO, { rebCnt: 4 })).motivos, ["reinicio"]);
  });
  it("no_confirma: sin cambios y nulos", () => {
    assert.deepEqual(confirmarAlVolver(evid(doc(T0)), doc(INICIO)), { confirmada: false, motivos: [] });
    const nulo = doc(INICIO, { dropCount: null, rebCnt: null }, { nosta: null });
    assert.deepEqual(confirmarAlVolver(evid(doc(T0)), nulo), { confirmada: false, motivos: [] });
    assert.deepEqual(confirmarAlVolver(evid(doc(T0, { dropCount: null, rebCnt: null }, { nosta: null })), doc(INICIO)), { confirmada: false, motivos: [] });
    assert.equal(confirmarAlVolver(armarEvidencia({ inicioTs: INICIO, metricasPrevias: [], bandas: {} }), doc(INICIO)).confirmada, false);
  });
  it("varios motivos juntos", () => {
    const r = confirmarAlVolver(evid(doc(T0, { dropCount: 0, rebCnt: 1 }, { nosta: 40 })), doc(INICIO, { dropCount: 50, rebCnt: 2 }, { nosta: 5 }));
    assert.deepEqual(r.motivos, ["nosta_bajo", "dropcount", "reinicio"]);
  });
});

describe("banderas", () => {
  it("una por valor con estado conocido y una por cambio discreto", () => {
    const a = doc(T0, { rfFreq: 5500 });
    const b = doc(INICIO - 30_000, { rfFreq: 5600, cpu: 99 });
    const ev = armarEvidencia({ inicioTs: INICIO, metricasPrevias: [a, b], bandas: { cpu: bandaOk(10, 8, 12), dropCount: bandaOk(0, 0, 0) } });
    const bs = banderas(ev);
    assert.deepEqual(bs.find((x) => x.condicion === "cpu_fuera"), { condicion: "cpu_fuera", activa: true });
    assert.deepEqual(bs.find((x) => x.condicion === "dropCount_fuera"), { condicion: "dropCount_fuera", activa: false });
    assert.deepEqual(bs.find((x) => x.condicion === "cambio_rfFreq"), { condicion: "cambio_rfFreq", activa: true });
    assert.equal(bs.find((x) => x.condicion === "nosta_fuera"), undefined);
  });
});
