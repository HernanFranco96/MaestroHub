// Límites del despliegue que no se ven en otra prueba: se leen del docker-compose.yml versionado.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const compose = fs.readFileSync(new URL("../../docker-compose.yml", import.meta.url), "utf8");
const bloque = (servicio) => {
  const m = new RegExp(`\\n  ${servicio}:\\n([\\s\\S]*?)(?=\\n  [a-z]+:\\n|\\nvolumes:|\\nnetworks:|$)`).exec(compose);
  assert.ok(m, `falta el servicio ${servicio}`);
  return m[1];
};

describe("docker-compose", () => {
  it("M1: el frontend tiene límite de CPU", () => {
    assert.match(bloque("frontend"), /\n    cpus: 0\.25\n/);
  });
  it("el backend limita su heap por debajo de su mem_limit", () => {
    const b = bloque("backend");
    assert.match(b, /NODE_OPTIONS: "?--max-old-space-size=280"?/);
    assert.match(b, /mem_limit: 400m/);
  });
});

describe("M7: restos de la versión anterior", () => {
  it("package.json se llama como el proyecto y arranca por app.js", () => {
    const p = JSON.parse(fs.readFileSync(new URL("../package.json", import.meta.url), "utf8"));
    assert.equal(p.name, "maestrohub-backend");
    assert.equal(p.main, "app.js");
  });
  it("sin funciones de reconocer que la producción no usa", async () => {
    const E = await import("../src/repos/eventos.js");
    const L = await import("../src/repos/lecturas.js");
    assert.equal(E.reconocerEvento, undefined);
    assert.equal(E.reconocerIncidente, undefined);
    assert.equal(L.leerEventosPorIds, undefined);
  });
  it("el colector no manda huecoMs, que nadie lee", () => {
    assert.doesNotMatch(fs.readFileSync(new URL("../src/colector/colector.js", import.meta.url), "utf8"), /huecoMs/);
  });
});
