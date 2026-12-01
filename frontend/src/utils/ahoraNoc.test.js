import test from "node:test";
import assert from "node:assert/strict";
import { alarmaPerdida, elegida, fraseEstado, rondaPideRecarga, variacionHora } from "./ahoraNoc.js";

const fila = (valores) => ({ mac: "m", valores });

test("variacionHora: última columna con datos contra la primera, en %", () => {
  const grilla = { pasos: [0, 1, 2], filas: [fila([60, 55, 50]), fila([40, 40, 43])] }; // 100 → 93
  assert.equal(variacionHora(grilla), -7);
});

test("variacionHora: ignora columnas sin ningún dato en los extremos", () => {
  const grilla = { pasos: [0, 1, 2, 3], filas: [fila([null, 50, 55, null]), fila([null, 50, 55, null])] }; // 100 → 110
  assert.equal(variacionHora(grilla), 10);
});

test("variacionHora: sin datos, una sola columna o base cero → null", () => {
  assert.equal(variacionHora(null), null);
  assert.equal(variacionHora({ pasos: [], filas: [] }), null);
  assert.equal(variacionHora({ pasos: [0, 1], filas: [fila([null, null])] }), null);
  assert.equal(variacionHora({ pasos: [0, 1], filas: [fila([null, 5])] }), null);
  assert.equal(variacionHora({ pasos: [0, 1], filas: [fila([0, 5])] }), null);
});

test("fraseEstado: sin alarmas activas, bien", () => {
  assert.deepEqual(fraseEstado([]), { nivel: "bien", texto: "Sin pérdidas de clientes" });
  assert.deepEqual(fraseEstado(null), { nivel: "bien", texto: "Sin pérdidas de clientes" });
});

test("fraseEstado: si no se pudieron leer las alarmas activas no dice «Sin pérdidas»", () => {
  assert.deepEqual(fraseEstado([], { error: true }), { nivel: "atencion", texto: "No se pudieron leer las alarmas activas" });
  assert.deepEqual(fraseEstado([], { error: false }), { nivel: "bien", texto: "Sin pérdidas de clientes" });
});

test("rondaPideRecarga: con la lectura de activas fallida, cada ronda con datos reintenta", () => {
  assert.equal(rondaPideRecarga([], { ts: 1, hueco: false }, true), true);
  assert.equal(rondaPideRecarga([], { ts: 1, hueco: true }, true), false);
});

test("fraseEstado: con una crítica el nivel es crítico y suma los clientes perdidos", () => {
  const activas = [{ id: "i1", gravedad: "critica", clientesPerdidos: 262 }, { id: "e1", gravedad: "alta", clientesPerdidos: 56 }];
  assert.deepEqual(fraseEstado(activas), { nivel: "critico", texto: "2 alarmas activas · 318 clientes perdidos" });
});

test("fraseEstado: sin crítica es atención; singular y miles con punto", () => {
  assert.deepEqual(fraseEstado([{ id: "e1", gravedad: "alta", clientesPerdidos: 1 }]), { nivel: "atencion", texto: "1 alarma activa · 1 cliente perdido" });
  assert.equal(fraseEstado([{ id: "e1", gravedad: "media", clientesPerdidos: 1250 }]).texto, "1 alarma activa · 1.250 clientes perdidos");
});

test("fraseEstado: sin dato de clientes perdidos no inventa un número", () => {
  assert.deepEqual(fraseEstado([{ id: "e1", gravedad: "media", clientesPerdidos: null }]), { nivel: "atencion", texto: "1 alarma activa" });
});

test("elegida: la de la URL si está; si no, la primera; sin alarmas, null", () => {
  const activas = [{ id: "i1", eventoIds: ["e7", "e8"] }, { id: "e2", eventoIds: ["e2"] }];
  assert.equal(elegida(activas, "e2"), "e2");
  assert.equal(elegida(activas, "no-existe"), "i1");
  assert.equal(elegida(activas, null), "i1");
  assert.equal(elegida([], "e2"), null);
  assert.equal(elegida(null, null), null);
});

test("elegida: el id de un evento que ahora está en un incidente elige el incidente", () => {
  const activas = [{ id: "e2", eventoIds: ["e2"] }, { id: "i1", eventoIds: ["e7", "e8"] }];
  assert.equal(elegida(activas, "e8"), "i1");
});

test("rondaPideRecarga: solo con alarmas activas y una ronda con datos", () => {
  assert.equal(rondaPideRecarga([{ id: "e1" }], { ts: 1, hueco: false }), true);
  assert.equal(rondaPideRecarga([], { ts: 1, hueco: false }), false);
  assert.equal(rondaPideRecarga(null, { ts: 1 }), false);
  assert.equal(rondaPideRecarga([{ id: "e1" }], { ts: 1, hueco: true }), false);
  assert.equal(rondaPideRecarga([{ id: "e1" }], null), false);
});

test("alarmaPerdida: la de la URL que ya no está activa; nada si está, si no hay id o si la lista no es confiable", () => {
  const activas = [{ id: "i1", eventoIds: ["e1", "e2"] }, { id: "e3", eventoIds: undefined }];
  assert.equal(alarmaPerdida(activas, "e9"), "e9");
  assert.equal(alarmaPerdida([], "e9"), "e9");
  assert.equal(alarmaPerdida(activas, "e3"), null);
  assert.equal(alarmaPerdida(activas, "e2"), null); // evento ahora dentro de un incidente activo
  assert.equal(alarmaPerdida(activas, null), null);
  assert.equal(alarmaPerdida(activas, ""), null);
  assert.equal(alarmaPerdida(null, "e9"), null);
  assert.equal(alarmaPerdida([], "e9", false), null); // sin foto o con la lectura fallida
});
