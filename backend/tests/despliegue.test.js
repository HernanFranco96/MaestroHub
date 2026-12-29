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
    assert.match(b, /NODE_OPTIONS: "?--max-old-space-size=560"?/);
    assert.match(b, /mem_limit: 800m/);
  });
});

describe("login en el backend, no en Nginx", () => {
  const nginx = fs.readFileSync(new URL("../../frontend/nginx.conf", import.meta.url), "utf8");
  it("nginx.conf no pide login básico ni pasa usuario", () => {
    assert.doesNotMatch(nginx, /auth_basic/);
    assert.doesNotMatch(nginx, /\$login_escritura|\$usuario_remoto|\$remote_user/);
    assert.doesNotMatch(nginx, /proxy_set_header X-Remote-User \$/);
  });
  it("nginx.conf vacía X-Remote-User en /api/ y en /socket.io/ y conserva Host", () => {
    for (const loc of ["/api/", "/socket.io/"]) {
      const i = nginx.indexOf(`location ${loc}`);
      assert.ok(i >= 0, `falta location ${loc}`);
      const b = nginx.slice(i, nginx.indexOf("\n    }", i));
      assert.match(b, /proxy_set_header X-Remote-User "";/);
      assert.match(b, /proxy_set_header Host \$http_host;/);
    }
  });
  it("el compose no monta secretos/", () => {
    assert.doesNotMatch(compose, /secretos/);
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

describe("imagen del backend", () => {
  const dockerfile = fs.readFileSync(new URL("../Dockerfile", import.meta.url), "utf8");
  it("copia scripts/ (crear-usuario.js y rellenar-alarmas.js se corren dentro del contenedor)", () => {
    assert.match(dockerfile, /^COPY scripts \.\/scripts$/m);
    assert.ok(fs.existsSync(new URL("../scripts/crear-usuario.js", import.meta.url)));
    assert.ok(fs.existsSync(new URL("../scripts/rellenar-alarmas.js", import.meta.url)));
  });
  it(".dockerignore no excluye scripts/", () => {
    const ign = fs.readFileSync(new URL("../.dockerignore", import.meta.url), "utf8");
    assert.doesNotMatch(ign, /^\/?scripts\/?$/m);
  });
});

describe("estado de las copias", () => {
  it("el backend monta solo la carpeta del estado, de solo lectura, y nunca las copias", () => {
    const b = bloque("backend");
    assert.match(b, /COPIAS_ESTADO: \/copias\/estado\.json/);
    assert.match(b, /- \.\/estado-copias:\/copias:ro\n/);
    assert.doesNotMatch(compose, /respaldos/);
  });
});

describe("grabación de rondas", () => {
  it("el compose graba en /rondas por defecto (sin eso las alarmas quedan sin clientes)", () => {
    assert.match(bloque("backend"), /GRABAR_RONDAS: \$\{GRABAR_RONDAS:-\/rondas\}/);
  });
  it("el backend avisa al arrancar si no graba rondas", () => {
    const app = fs.readFileSync(new URL("../app.js", import.meta.url), "utf8");
    assert.match(app, /if \(!process\.env\.GRABAR_RONDAS\) \{\s*logger\.warn\(/);
  });
});
