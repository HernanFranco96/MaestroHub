import test from "node:test";
import assert from "node:assert/strict";
import { filtrarAps } from "./aps.js";

const lista = [
  { mac: "AA:BB:CC:00:00:01", nombre: "Torre Norte AP1", ip: "10.0.0.1", torre: "Norte", red: "Centro", modelo: "ePMP 3000" },
  { mac: "AA:BB:CC:00:00:02", nombre: null, ip: null, torre: "Sur", red: "Centro", modelo: "ePMP Force" },
];

test("filtrarAps sin texto devuelve todo", () => {
  assert.equal(filtrarAps(lista, "  ").length, 2);
});

test("filtrarAps busca por nombre, MAC, torre o modelo sin distinguir mayúsculas", () => {
  assert.deepEqual(filtrarAps(lista, "norte").map((a) => a.mac), ["AA:BB:CC:00:00:01"]);
  assert.deepEqual(filtrarAps(lista, "aa:bb:cc:00:00:02").map((a) => a.torre), ["Sur"]);
  assert.equal(filtrarAps(lista, "force").length, 1);
  assert.equal(filtrarAps(lista, "centro").length, 2);
});

test("filtrarAps exige todas las palabras y tolera campos nulos", () => {
  assert.equal(filtrarAps(lista, "centro sur").length, 1);
  assert.equal(filtrarAps(lista, "centro nada").length, 0);
  assert.deepEqual(filtrarAps(null, "x"), []);
});
