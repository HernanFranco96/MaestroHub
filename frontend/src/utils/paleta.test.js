import test from "node:test";
import assert from "node:assert/strict";
import { TOPE_APS, moverActivo, resultadosPaleta } from "./paleta.js";

const paginas = [{ a: "/", texto: "Ahora" }, { a: "/aps", texto: "APs" }];
const ap = (n, extra = {}) => ({ mac: `AA:BB:CC:00:00:${String(n).padStart(2, "0")}`, nombre: `Norte ${n}`, torre: "Yrigoyén", ip: `10.0.0.${n}`, ...extra });

test("sin texto solo muestra las pantallas", () => {
  assert.deepEqual(resultadosPaleta("  ", { aps: [ap(1)], paginas }).map((r) => r.a), ["/", "/aps"]);
});
test("encuentra la torre sin tildes ni mayúsculas, con su enlace filtrado", () => {
  const [t] = resultadosPaleta("YRIGOYEN", { aps: [ap(1), ap(2)], paginas });
  assert.equal(t.grupo, "Torres");
  assert.equal(t.detalle, "2 AP");
  assert.equal(new URLSearchParams(t.a.split("?")[1]).get("torre"), "Yrigoyén");
});
test("encuentra el AP por nombre, IP y MAC con o sin separadores", () => {
  const aps = [ap(1), ap(2)];
  for (const q of ["norte 2", "10.0.0.2", "aa:bb:cc:00:00:02", "aabbcc000002", "aa-bb-cc-00-00-02"]) {
    assert.deepEqual(resultadosPaleta(q, { aps, paginas }).map((r) => r.a), [`/ap/${encodeURIComponent("AA:BB:CC:00:00:02")}`], q);
  }
});
test("limita los AP y tolera datos faltantes", () => {
  const aps = Array.from({ length: 30 }, (_, i) => ap(i + 1, { torre: null }));
  assert.equal(resultadosPaleta("norte", { aps, paginas }).length, TOPE_APS);
  assert.equal(resultadosPaleta("aa:bb", { aps: [{ mac: "AA:BB:CC:00:00:01" }], paginas })[0].texto, "AA:BB:CC:00:00:01");
  assert.deepEqual(resultadosPaleta("x", { aps: null, paginas }), []);
});
test("las flechas dan la vuelta", () => {
  assert.equal(moverActivo(2, 1, 3), 0);
  assert.equal(moverActivo(0, -1, 3), 2);
  assert.equal(moverActivo(0, 1, 0), 0);
});
