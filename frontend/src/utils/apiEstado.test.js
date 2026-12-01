import test from "node:test";
import assert from "node:assert/strict";
import { ESTADO_INICIAL, alFallar, alLlegar, alReintentar } from "./apiEstado.js";

const err = new Error("sin red");

test("la primera carga que falla es un error y no deja datos", () => {
  const e = alFallar(ESTADO_INICIAL, "/a", err, true);
  assert.deepEqual(e, { url: "/a", datos: null, error: err, errorRecarga: null, ts: null });
});

test("una recarga que falla conserva los datos y expone errorRecarga (con conservar)", () => {
  const ok = alLlegar("/a", [1, 2], 1000);
  const e = alFallar(ok, "/a", err, true);
  assert.deepEqual(e.datos, [1, 2]);
  assert.equal(e.error, null);
  assert.equal(e.errorRecarga, err);
  assert.equal(e.ts, 1000);
});

test("sin conservar, una recarga que falla reemplaza los datos por el error (como antes)", () => {
  const e = alFallar(alLlegar("/a", [1], 1000), "/a", err, false);
  assert.equal(e.datos, null);
  assert.equal(e.error, err);
});

test("al cambiar de url el fallo no hereda los datos de la anterior", () => {
  const e = alFallar(alLlegar("/a", [1], 1000), "/b", err, true);
  assert.equal(e.datos, null);
  assert.equal(e.error, err);
});

test("una recarga que llega limpia el aviso y actualiza la hora; reintentar no borra datos ni aviso", () => {
  const fallida = alFallar(alLlegar("/a", [1], 1000), "/a", err, true);
  const pidiendo = alReintentar(fallida);
  assert.deepEqual(pidiendo.datos, [1]);
  assert.equal(pidiendo.errorRecarga, err);
  const ok = alLlegar("/a", [2], 2000);
  assert.equal(ok.errorRecarga, null);
  assert.equal(ok.ts, 2000);
});
