import { describe, it } from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import assert from "node:assert/strict";
import { listarRondas, leerRonda } from "../src/colector/rondas.js";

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
