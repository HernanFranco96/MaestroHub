import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

const SCRIPT = new URL("../scripts/crear-usuario.js", import.meta.url).pathname;
const correr = (args, env = {}) =>
  spawnSync(process.execPath, [SCRIPT, ...args], { input: "claveLarga123\nclaveLarga123\n", encoding: "utf8", env: { PATH: process.env.PATH, ...env }, timeout: 10000 });

describe("scripts/crear-usuario", () => {
  it("sin terminal interactiva sale con 1 y explica (sin necesitar Mongo)", () => {
    const r = correr(["ana", "admin", "Ana"], { MONGO_URI: "mongodb://127.0.0.1:1/x" });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /terminal interactiva/);
  });

  it("argumentos inválidos salen con 2 antes de pedir nada", () => {
    const r = correr(["A!", "jefe", ""]);
    assert.equal(r.status, 2);
    assert.match(r.stderr, /Uso:/);
  });
});
