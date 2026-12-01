import test from "node:test";
import assert from "node:assert/strict";
import { rangoPeriodo } from "./periodo.js";

const ahora = Date.UTC(2026, 10, 30, 18, 42, 10); // 30/11/2026 15:42 en Buenos Aires

test("hoy: de la medianoche local al último milisegundo del día", () => {
  const { desde, hasta } = rangoPeriodo("hoy", ahora);
  assert.equal(desde, Date.UTC(2026, 10, 30, 3));
  assert.equal(hasta, Date.UTC(2026, 10, 30, 3) + 86400000 - 1);
});

test("7d: seis días atrás a medianoche hasta el final de hoy (7 días con hoy)", () => {
  const { desde, hasta } = rangoPeriodo("7d", ahora);
  assert.equal(desde, Date.UTC(2026, 10, 24, 3));
  assert.equal(hasta, Date.UTC(2026, 10, 30, 3) + 86400000 - 1);
});

test("30d cruza el mes y 7d cruza el cambio de año", () => {
  assert.equal(rangoPeriodo("30d", ahora).desde, Date.UTC(2026, 10, 1, 3));
  const enero = Date.UTC(2027, 0, 3, 12);
  assert.equal(rangoPeriodo("7d", enero).desde, Date.UTC(2026, 11, 28, 3));
});

test("clave desconocida: cae en 7 días", () => {
  assert.deepEqual(rangoPeriodo("x", ahora), rangoPeriodo("7d", ahora));
});

test("el período es el de Buenos Aires aunque en UTC ya sea otro día", () => {
  const tarde = Date.UTC(2026, 11, 1, 1, 0); // 22:00 del 30/11 en Buenos Aires
  assert.equal(rangoPeriodo("hoy", tarde).desde, Date.UTC(2026, 10, 30, 3));
});
