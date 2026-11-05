import test from "node:test";
import assert from "node:assert/strict";
import { formatearAntiguedad } from "./formato.js";

test("antiguedad_legible", () => {
  assert.equal(formatearAntiguedad(0), "0 s");
  assert.equal(formatearAntiguedad(12), "12 s");
  assert.equal(formatearAntiguedad(59), "59 s");
  assert.equal(formatearAntiguedad(60), "1 min");
  assert.equal(formatearAntiguedad(125), "2 min 5 s");
  assert.equal(formatearAntiguedad(3600), "1 h");
  assert.equal(formatearAntiguedad(3900), "1 h 5 min");
  assert.equal(formatearAntiguedad(90000), "1 d 1 h");
});
test("antiguedad invalida", () => {
  assert.equal(formatearAntiguedad(null), "sin dato");
  assert.equal(formatearAntiguedad(NaN), "sin dato");
  assert.equal(formatearAntiguedad(-3), "0 s");
});
