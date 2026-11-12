import assert from "node:assert/strict";
import { test } from "node:test";
import { METRICAS_AP, bandaDe, fueraDeLoNormal, formatoValor, valorActual, resumenMetrica } from "./metricas.js";

test("formatoValor: tráfico en Mb/s desde kbps, con coma decimal", () => {
  assert.equal(formatoValor("dlTPut", 6111), "6,1 Mb/s");
  assert.equal(formatoValor("ulTPut", 0), "0 Mb/s");
});

test("formatoValor: porcentajes, satélites y sin dato", () => {
  assert.equal(formatoValor("cpu", 13.2), "13 %");
  assert.equal(formatoValor("retransDl", 10.24), "10,2 %");
  assert.equal(formatoValor("gpsSats", 19), "19 sat.");
  assert.equal(formatoValor("cpu", null), "sin dato");
  assert.equal(formatoValor("desconocida", 5), "5");
});

test("valorActual: último no nulo", () => {
  assert.equal(valorActual([1, null, 3, null]), 3);
  assert.equal(valorActual([null, null]), null);
  assert.equal(valorActual([]), null);
});

test("fueraDeLoNormal: fuera de la banda y sin banda", () => {
  assert.equal(fueraDeLoNormal(10.2, { mediana: 1, q1: 0.8, q3: 1.2 }), true);
  assert.equal(fueraDeLoNormal(1.1, { mediana: 1, q1: 0.8, q3: 1.2 }), false);
  assert.equal(fueraDeLoNormal(null, { mediana: 1, q1: 0.8, q3: 1.2 }), false);
  assert.equal(fueraDeLoNormal(10, null), false);
});

test("bandaDe: cuartiles de la serie; null si hay pocos datos", () => {
  const serie = Array.from({ length: 20 }, (_, i) => (i % 2 ? null : i));
  assert.equal(bandaDe(serie), null);
  const b = bandaDe(Array.from({ length: 21 }, (_, i) => i));
  assert.deepEqual(b, { mediana: 10, q1: 5, q3: 15 });
});

test("METRICAS_AP: ids, colores de token y series", () => {
  assert.deepEqual(METRICAS_AP.map((m) => m.id), ["cpu", "trafico", "canal", "retrans", "gps"]);
  assert.ok(METRICAS_AP.every((m) => m.color.startsWith("var(--color-m-") && m.series.length >= 1));
  assert.deepEqual(METRICAS_AP.find((m) => m.id === "trafico").series, ["dlTPut", "ulTPut"]);
});

test("resumenMetrica: una o varias series; fuera si alguna lo está", () => {
  const normal = Array.from({ length: 30 }, () => 100);
  const tr = METRICAS_AP.find((m) => m.id === "trafico");
  const cpu = METRICAS_AP.find((m) => m.id === "cpu");
  const r = resumenMetrica(tr, { dlTPut: normal, ulTPut: normal });
  assert.deepEqual(r, { texto: "↓ 0,1 Mb/s · ↑ 0,1 Mb/s", fuera: false });
  const r2 = resumenMetrica(tr, { dlTPut: normal, ulTPut: [...normal, 9000] });
  assert.equal(r2.fuera, true);
  assert.equal(r2.texto, "↓ 0,1 Mb/s · ↑ 9 Mb/s");
  assert.deepEqual(resumenMetrica(cpu, { cpu: [...normal, 13.2] }), { texto: "13 %", fuera: true });
  assert.deepEqual(resumenMetrica(cpu, {}), { texto: "sin dato", fuera: false });
});
