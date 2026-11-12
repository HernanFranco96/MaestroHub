import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { hashClave, verificarClave } from "../src/auth/claves.js";

describe("auth/claves", () => {
  it("la misma clave da hashes distintos (sal) con el formato esperado", async () => {
    const a = await hashClave("buena");
    const b = await hashClave("buena");
    assert.notEqual(a, b);
    const p = a.split("$");
    assert.equal(p.length, 6);
    assert.deepEqual(p.slice(0, 4), ["scrypt", "16384", "8", "1"]);
    assert.equal(Buffer.from(p[5], "base64").length, 32);
  });

  it("verifica la clave correcta y rechaza la incorrecta", async () => {
    const h = await hashClave("buena");
    assert.equal(await verificarClave("buena", h), true);
    assert.equal(await verificarClave("mala", h), false);
  });

  it("un hash mal formado da false sin lanzar", async () => {
    assert.equal(await verificarClave("buena", "basura"), false);
    assert.equal(await verificarClave("buena", ""), false);
    assert.equal(await verificarClave("buena", undefined), false);
    assert.equal(await verificarClave("buena", "scrypt$x$8$1$AA==$AA=="), false);
  });
});
