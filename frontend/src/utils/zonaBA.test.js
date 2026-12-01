import test from "node:test";
import assert from "node:assert/strict";
import { inicioDiaBA, medianocheBA, partesBA, proximaMedianocheBA } from "./zonaBA.js";

test("las 02:30 UTC del 1/12 todavía son el 30/11 en Buenos Aires", () => {
  const ts = Date.UTC(2026, 11, 1, 2, 30);
  assert.deepEqual(partesBA(ts), { a: 2026, m: 11, d: 30, h: 23, mi: 30 });
  assert.equal(medianocheBA(ts), Date.UTC(2026, 10, 30, 3));
  assert.equal(proximaMedianocheBA(ts), Date.UTC(2026, 11, 1, 3));
});

test("inicioDiaBA desborda de mes y de año", () => {
  assert.equal(inicioDiaBA(2026, 12, 32), Date.UTC(2027, 0, 1, 3));
});
