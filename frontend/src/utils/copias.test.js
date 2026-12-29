import test from "node:test";
import assert from "node:assert/strict";
import { estadoCopias, pesoCopia, tipoCopia } from "./copias.js";

test("estadoCopias: avisa si falló, está atrasada o no hay; al día no avisa y lo desconocido no se muestra", () => {
  assert.equal(estadoCopias({ estado: "ok" }).aviso, undefined);
  for (const e of ["error", "vieja", "sin_datos"]) assert.ok(estadoCopias({ estado: e }).aviso, e);
  for (const d of [null, undefined, {}, { estado: "sin_configurar" }, { estado: "constructor" }]) assert.equal(estadoCopias(d), null);
});
test("pesoCopia y tipoCopia", () => {
  assert.deepEqual([801201339, 1512810492, null].map(pesoCopia), ["801 MB", "1,5 GB", "sin dato"]);
  assert.equal(tipoCopia("completa"), "completa");
  assert.equal(tipoCopia(null), "sin dato");
});
