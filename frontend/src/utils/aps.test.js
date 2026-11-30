import test from "node:test";
import assert from "node:assert/strict";
import { filtrarAps, filtrarApsNoc, ordenarApsNoc } from "./aps.js";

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

// ---- Vista operativa de APs (bloque 4) ----
const noc = [
  { mac: "M1", nombre: "Zeta", ip: "10.0.0.9", torre: "Norte", red: "Esquel", estado: "en_linea", clientes: 5, alarmas7d: 0 },
  { mac: "M2", nombre: "Beta", ip: "10.0.0.2", torre: "Sur", red: "Trevelin", estado: "sin_contacto", clientes: null, alarmas7d: 2 },
  { mac: "M3", nombre: "Alfa", ip: "10.0.0.3", torre: "Norte", red: "Esquel", estado: "alarma", clientes: 30, alarmas7d: 9 },
  { mac: "M4", nombre: null, ip: null, torre: null, red: "Esquel", estado: "sin_datos", clientes: null, alarmas7d: 0 },
  { mac: "M5", nombre: "Alfa2", ip: "10.0.0.5", torre: "Norte", red: "Esquel", estado: "alarma", clientes: 12, alarmas7d: 1 },
];
const macs = (l) => l.map((a) => a.mac);

test("ordenarApsNoc por defecto: alarma, sin contacto y el resto por nombre", () => {
  assert.deepEqual(macs(ordenarApsNoc(noc, {})), ["M3", "M5", "M2", "M1", "M4"]);
});

test("ordenarApsNoc por columna: texto, número, sentido y nulos siempre al final; no muta", () => {
  const copia = [...noc];
  assert.deepEqual(macs(ordenarApsNoc(noc, { columna: "nombre", sentido: "asc" })), ["M3", "M5", "M2", "M1", "M4"]);
  assert.deepEqual(macs(ordenarApsNoc(noc, { columna: "nombre", sentido: "desc" })), ["M1", "M2", "M5", "M3", "M4"]);
  assert.deepEqual(macs(ordenarApsNoc(noc, { columna: "clientes", sentido: "desc" })), ["M3", "M5", "M1", "M2", "M4"]);
  assert.deepEqual(macs(ordenarApsNoc(noc, { columna: "clientes", sentido: "asc" })), ["M1", "M5", "M3", "M2", "M4"]);
  assert.deepEqual(macs(ordenarApsNoc(noc, { columna: "alarmas7d", sentido: "desc" })).slice(0, 2), ["M3", "M2"]);
  assert.deepEqual(macs(ordenarApsNoc(noc, { columna: "estado", sentido: "asc" })), ["M3", "M5", "M2", "M1", "M4"]);
  assert.deepEqual(noc, copia);
});

test("filtrarApsNoc: texto en nombre, MAC o IP; red, torre y estado exactos; combinados", () => {
  assert.deepEqual(macs(filtrarApsNoc(noc, { q: "alfa" })), ["M3", "M5"]);
  assert.deepEqual(macs(filtrarApsNoc(noc, { q: "10.0.0.2" })), ["M2"]);
  assert.deepEqual(macs(filtrarApsNoc(noc, { q: "m4" })), ["M4"]);
  assert.deepEqual(macs(filtrarApsNoc(noc, { red: "Trevelin" })), ["M2"]);
  assert.deepEqual(macs(filtrarApsNoc(noc, { torre: "Norte", estado: "alarma" })), ["M3", "M5"]);
  assert.deepEqual(macs(filtrarApsNoc(noc, { q: "alfa", torre: "Norte", estado: "en_linea" })), []);
  assert.equal(filtrarApsNoc(noc, { q: " ", red: "", torre: "", estado: "" }).length, 5);
  assert.equal(filtrarApsNoc(noc).length, 5);
  assert.deepEqual(filtrarApsNoc(null, {}), []);
});
