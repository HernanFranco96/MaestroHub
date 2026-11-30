import { describe, it } from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import assert from "node:assert/strict";
import { listarRondas, leerRonda, escribirIndice, leerSmsPorAp } from "../src/colector/rondas.js";

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "rondas-"));
const poner = (dir, ts, obj = { ts, equipos: [{ mac: "A1" }] }) =>
  fs.writeFileSync(path.join(dir, `ronda-${ts}.json.gz`), zlib.gzipSync(JSON.stringify(obj)));

describe("rondas", () => {
  it("listarRondas filtra por rango, ordena e ignora otros nombres", async () => {
    const dir = tmp();
    try {
      poner(dir, 300); poner(dir, 100); poner(dir, 200); poner(dir, 400);
      fs.writeFileSync(path.join(dir, "ronda-500.json"), "x");
      fs.writeFileSync(path.join(dir, "ronda-abc.json.gz"), "x");
      fs.writeFileSync(path.join(dir, "otro.txt"), "x");
      assert.deepEqual(await listarRondas(dir, 200, 400), [200, 300, 400]);
      assert.deepEqual(await listarRondas(dir, 0, 150), [100]);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });

  it("listarRondas devuelve [] si el directorio no existe", async () => {
    assert.deepEqual(await listarRondas(path.join(os.tmpdir(), "no-existe-rondas-xyz"), 0, 1e15), []);
  });

  it("leerRonda devuelve { ts, equipos }", async () => {
    const dir = tmp();
    try {
      poner(dir, 100);
      assert.deepEqual(await leerRonda(dir, 100), { ts: 100, equipos: [{ mac: "A1" }] });
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });

  it("leerRonda: falta, gzip truncado o JSON inválido dan null sin lanzar", async () => {
    const dir = tmp();
    try {
      assert.equal(await leerRonda(dir, 1), null);
      const bueno = zlib.gzipSync(JSON.stringify({ ts: 2, equipos: [{ mac: "A1" }, { mac: "B2" }] }));
      fs.writeFileSync(path.join(dir, "ronda-2.json.gz"), bueno.subarray(0, bueno.length - 10));
      assert.equal(await leerRonda(dir, 2), null);
      fs.writeFileSync(path.join(dir, "ronda-3.json.gz"), zlib.gzipSync("no es json"));
      assert.equal(await leerRonda(dir, 3), null);
      fs.writeFileSync(path.join(dir, "ronda-4.json.gz"), zlib.gzipSync(JSON.stringify({ ts: 4 })));
      assert.equal(await leerRonda(dir, 4), null, "sin equipos no es una ronda");
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
});

describe("índice de rondas para las alarmas", () => {
  const sm = (mac, pmac) => ({ mac, pmac, mode: "sm", eType: "ePMP", sys: { online: true } });

  it("escribirIndice + leerSmsPorAp: lee el índice y no la ronda entera", async () => {
    const dir = tmp();
    try {
      await escribirIndice(dir, 200, [{ mac: "AP1", mode: "ap" }, sm("SM1", "AP1"), sm("SM2", "AP2")]);
      assert.deepEqual(fs.readdirSync(dir), ["indice-200.json.gz"]);
      // Una ronda entera distinta con el mismo ts: si leyera la ronda, saldría SMX.
      poner(dir, 200, { ts: 200, equipos: [sm("SMX", "AP1")] });
      const porAp = await leerSmsPorAp(dir, 200);
      assert.deepEqual(porAp.AP1.map((s) => s.mac), ["SM1"]);
      assert.deepEqual(porAp.AP2.map((s) => s.mac), ["SM2"]);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });

  it("sin índice (rondas grabadas antes) arma lo mismo desde la ronda entera; sin nada, null", async () => {
    const dir = tmp();
    try {
      poner(dir, 300, { ts: 300, equipos: [sm("SM1", "AP1")] });
      assert.deepEqual((await leerSmsPorAp(dir, 300)).AP1.map((s) => s.mac), ["SM1"]);
      fs.writeFileSync(path.join(dir, "indice-301.json.gz"), Buffer.from("roto"));
      poner(dir, 301, { ts: 301, equipos: [sm("SM9", "AP1")] });
      assert.deepEqual((await leerSmsPorAp(dir, 301)).AP1.map((s) => s.mac), ["SM9"], "índice ilegible: usa la ronda");
      assert.equal(await leerSmsPorAp(dir, 999), null);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
});
