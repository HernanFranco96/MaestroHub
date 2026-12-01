import test from "node:test";
import assert from "node:assert/strict";
import { estadoFrescura } from "./frescura.js";

const AHORA = 1_000_000_000;

test("vigente_40s", () => {
  assert.equal(estadoFrescura(AHORA - 40_000, AHORA, true), "vigente");
});
test("limite_45s_es_vigente", () => {
  assert.equal(estadoFrescura(AHORA - 45_000, AHORA, true), "vigente");
});
test("demorado_60s", () => {
  assert.equal(estadoFrescura(AHORA - 60_000, AHORA, true), "demorado");
});
test("limite_90s_es_demorado", () => {
  assert.equal(estadoFrescura(AHORA - 90_000, AHORA, true), "demorado");
});
test("sin_datos_91s", () => {
  assert.equal(estadoFrescura(AHORA - 91_000, AHORA, true), "sin_datos");
});
test("socket_caido_es_sin_datos: sin conexion y con ultima ronda vieja", () => {
  assert.equal(estadoFrescura(AHORA - 60_000, AHORA, false), "sin_datos");
});
test("socket caido con ronda reciente sigue vigente", () => {
  assert.equal(estadoFrescura(AHORA - 10_000, AHORA, false), "vigente");
});
test("sin ultima ronda es sin_datos", () => {
  assert.equal(estadoFrescura(null, AHORA, true), "sin_datos");
  assert.equal(estadoFrescura(undefined, AHORA, true), "sin_datos");
});
test("acepta marca ISO", () => {
  assert.equal(estadoFrescura(new Date(AHORA - 5_000).toISOString(), AHORA, true), "vigente");
});
test("reloj adelantado no da negativo ni rompe", () => {
  assert.equal(estadoFrescura(AHORA + 5_000, AHORA, true), "vigente");
});

test("textoAvisoActualizacion dice de qué hora son los datos que se muestran", async () => {
  const { textoAvisoActualizacion } = await import("./frescura.js");
  assert.equal(textoAvisoActualizacion(new Date(2026, 10, 30, 9, 5).getTime()), "No se pudo actualizar; mostrando datos de 09:05");
  assert.equal(textoAvisoActualizacion(null), "No se pudo actualizar; mostrando los datos anteriores");
});
