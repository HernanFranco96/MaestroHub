import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import zlib from "node:zlib";
import { extraerDeRonda } from "../src/alarmas/extraer.js";

const fixture = JSON.parse(zlib.gunzipSync(fs.readFileSync(new URL("./fixtures/yrigoyen-2026-11-05.json.gz", import.meta.url))));

describe("extraerDeRonda", () => {
  it("con la fixture de Yrigoyen devuelve el AP y solo los SM de su pmac", () => {
    const ronda = fixture.rondas[0];
    const apMac = fixture.afectados[0];
    const esperados = ronda.equipos.filter((e) => e.mode === "sm" && e.pmac === apMac).map((e) => e.mac).sort();
    assert.ok(esperados.length > 0);
    const { ap, sms } = extraerDeRonda(ronda, apMac);
    assert.equal(ap.mac, apMac);
    assert.equal(ap.torre, "torre-Y");
    for (const k of ["red", "modelo", "enLinea", "clientesOnline", "clientesOffline", "nosta", "dnTime", "lstUpd", "motivoCaida", "motivoReinicio", "metricas"]) {
      assert.ok(k in ap, `falta ${k} en el AP`);
    }
    assert.ok("cpu" in ap.metricas && "dlTPut" in ap.metricas);
    assert.deepEqual(sms.map((s) => s.mac).sort(), esperados);
    for (const s of sms) {
      assert.deepEqual(Object.keys(s).sort(), ["dnTime", "enLinea", "lstUpd", "mac", "motivo", "radio", "upTime"]);
      assert.deepEqual(Object.keys(s.radio).sort(), ["dlMCS", "dlRSSI", "dlRetrans", "dlSNR", "dlTPut", "txcap", "txqul", "ulMCS", "ulRSSI", "ulRetrans", "ulSNR", "ulTPut"].sort());
    }
  });

  it("mapea radio, motivo y upTime; valores raros pasan a null", () => {
    const ronda = {
      ts: 1,
      equipos: [
        { mac: "AP1", mode: "ap", eType: "ePMP", online: 1, sys: { online: true } },
        {
          mac: "SM1", pmac: "AP1", mode: "sm", eType: "ePMP", lstUpd: 99,
          sys: { online: false, dnTime: 50, upTime: 40, lastCls: [{ code: "DEV_PING_TIMEOUT" }] },
          radio: { dlRSSI: -60, ulRSSI: -61, dlSNR: 30, ulSNR: 29, dlMCS: 9, ulMCS: 8, dlRetransPktsPer: 1.5, ulRetransPktsPer: 2, txcap: 80, txqul: 90, dlTPut: 100, ulTPut: "x" },
        },
        { mac: "SM2", pmac: "OTRO", mode: "sm", eType: "ePMP", sys: { online: true } },
        { mac: "SM3", pmac: "AP1", mode: "sm", eType: "PMP450", sys: { online: true } },
      ],
    };
    const { ap, sms } = extraerDeRonda(ronda, "AP1");
    assert.equal(ap.clientesOnline, 1);
    assert.deepEqual(sms, [{
      mac: "SM1", enLinea: false, dnTime: 50, motivo: "DEV_PING_TIMEOUT", upTime: 40, lstUpd: 99,
      radio: { dlRSSI: -60, ulRSSI: -61, dlSNR: 30, ulSNR: 29, dlMCS: 9, ulMCS: 8, dlRetrans: 1.5, ulRetrans: 2, txcap: 80, txqul: 90, dlTPut: 100, ulTPut: null },
    }]);
  });

  it("AP ausente: ap null; ronda inválida no lanza", () => {
    assert.deepEqual(extraerDeRonda({ ts: 1, equipos: [] }, "AP1"), { ap: null, sms: [] });
    assert.deepEqual(extraerDeRonda(null, "AP1"), { ap: null, sms: [] });
    assert.deepEqual(extraerDeRonda({ ts: 1, equipos: [null, 3, { mode: "sm" }] }, "AP1"), { ap: null, sms: [] });
  });
});
