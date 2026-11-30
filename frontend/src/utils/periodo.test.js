import test from "node:test";
import assert from "node:assert/strict";
import { rangoPeriodo } from "./periodo.js";

const ahora = new Date(2026, 10, 30, 15, 42, 10).getTime(); // 30/11/2026 15:42 local

test("hoy: de la medianoche local al último milisegundo del día", () => {
  const { desde, hasta } = rangoPeriodo("hoy", ahora);
  assert.equal(desde, new Date(2026, 10, 30, 0, 0, 0, 0).getTime());
  assert.equal(hasta, new Date(2026, 10, 30, 23, 59, 59, 999).getTime());
});

test("7d: seis días atrás a medianoche hasta el final de hoy (7 días con hoy)", () => {
  const { desde, hasta } = rangoPeriodo("7d", ahora);
  assert.equal(desde, new Date(2026, 10, 24).getTime());
  assert.equal(hasta, new Date(2026, 10, 30, 23, 59, 59, 999).getTime());
});

test("30d cruza el mes y 7d cruza el cambio de año", () => {
  assert.equal(rangoPeriodo("30d", ahora).desde, new Date(2026, 10, 1).getTime());
  const enero = new Date(2027, 0, 3, 9).getTime();
  assert.equal(rangoPeriodo("7d", enero).desde, new Date(2026, 11, 28).getTime());
});

test("clave desconocida: cae en 7 días", () => {
  assert.deepEqual(rangoPeriodo("x", ahora), rangoPeriodo("7d", ahora));
});
