import test from "node:test";
import assert from "node:assert/strict";
import { aplicarDelta, aplicarAlarma } from "./grilla.js";

const fila = (mac, valores, estados) => ({ mac, nombre: mac, torre: "T", red: "r", valores, estados, gravedad: 0 });
const base = () => ({
  pasos: [0, 30000, 60000],
  filas: [fila("A", [1, 2, 3], ["normal", "normal", "normal"]), fila("B", [5, 5, 5], ["normal", "normal", "normal"])],
});

test("delta_actualiza_fila: sin ts cambia solo el ultimo paso de esa fila", () => {
  const g = aplicarDelta(base(), [{ mac: "A", valor: 0, estado: "sin_contacto" }]);
  assert.deepEqual(g.filas[0].valores, [1, 2, 0]);
  assert.deepEqual(g.filas[0].estados, ["normal", "normal", "sin_contacto"]);
  assert.deepEqual(g.filas[1].valores, [5, 5, 5]);
  assert.deepEqual(g.pasos, [0, 30000, 60000]);
});
test("delta no muta la grilla original", () => {
  const g0 = base();
  aplicarDelta(g0, [{ mac: "A", valor: 9, estado: "normal" }], 90000);
  assert.deepEqual(g0, base());
});
test("delta_mac_nueva_agrega: fila con vacios y el ultimo paso", () => {
  const g = aplicarDelta(base(), [{ mac: "C", valor: 7, estado: "normal" }]);
  assert.equal(g.filas.length, 3);
  const c = g.filas.find((f) => f.mac === "C");
  assert.deepEqual(c.valores, [null, null, 7]);
  assert.deepEqual(c.estados, ["sin_datos", "sin_datos", "normal"]);
  assert.equal(c.nombre, null);
});
test("delta con ts nuevo desplaza la ventana y arrastra las filas sin cambio", () => {
  const g = aplicarDelta(base(), [{ mac: "A", valor: 9, estado: "evento" }], 90000);
  assert.deepEqual(g.pasos, [30000, 60000, 90000]);
  assert.deepEqual(g.filas[0].valores, [2, 3, 9]);
  assert.deepEqual(g.filas[1].valores, [5, 5, 5]);
  assert.equal(g.filas[0].valores.length, 3);
});
test("delta con ts que salta pasos rellena con sin_datos y no crece", () => {
  const g = aplicarDelta(base(), [], 150000);
  assert.deepEqual(g.pasos, [90000, 120000, 150000]);
  assert.deepEqual(g.filas[0].valores, [null, null, 3]);
  assert.deepEqual(g.filas[0].estados, ["sin_datos", "sin_datos", "normal"]);
});
test("ts no posterior al ultimo paso actualiza en sitio", () => {
  const g = aplicarDelta(base(), [{ mac: "A", valor: 4, estado: "normal" }], 60000);
  assert.deepEqual(g.pasos, [0, 30000, 60000]);
  assert.deepEqual(g.filas[0].valores, [1, 2, 4]);
});
test("grilla vacia o nula se tolera", () => {
  const g = aplicarDelta(null, [{ mac: "A", valor: 1, estado: "normal" }]);
  assert.deepEqual(g, { pasos: [], filas: [] });
});

const al = (id, extra = {}) => ({ id, alcance: "ap", clave: id, estado: "abierto", inicioTs: 1, cantidadAps: 1, repeticiones: 0, ...extra });
test("alarma nueva se agrega y existente se reemplaza", () => {
  let l = aplicarAlarma([], al("a"));
  l = aplicarAlarma(l, al("b"));
  l = aplicarAlarma(l, al("a", { estado: "reconocido" }));
  assert.equal(l.length, 2);
  assert.equal(l.find((x) => x.id === "a").estado, "reconocido");
});
test("alarma retirada o cerrada sale de la lista", () => {
  const l0 = [al("a"), al("b"), al("c")];
  assert.deepEqual(aplicarAlarma(l0, al("a", { retirada: true })).map((x) => x.id), ["b", "c"]);
  assert.deepEqual(aplicarAlarma(l0, al("b", { estado: "cerrado", finTs: 5 })).map((x) => x.id), ["a", "c"]);
});
test("alarma cerrada que no estaba no rompe", () => {
  assert.deepEqual(aplicarAlarma([al("a")], al("z", { estado: "cerrado" })).map((x) => x.id), ["a"]);
});

test("M3: el delta pone y quita la marca de excluido", () => {
  const g = { pasos: [0, 30000], filas: [{ mac: "a", valores: [1, 1], estados: ["normal", "normal"], gravedad: 0 }] };
  const con = aplicarDelta(g, [{ mac: "a", valor: 1, estado: "sin_contacto", excluido: true }], 60000);
  assert.equal(con.filas[0].excluido, true);
  const sin = aplicarDelta(con, [{ mac: "a", valor: 1, estado: "normal" }], 90000);
  assert.equal(sin.filas[0].excluido, undefined);
  const igual = aplicarDelta(con, [], 90000);
  assert.equal(igual.filas[0].excluido, true, "sin delta conserva la marca");
});
