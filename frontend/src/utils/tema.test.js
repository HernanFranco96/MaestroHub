import test from "node:test";
import assert from "node:assert/strict";
import { leerTema, guardarTema, aplicarTema, leerEleccion, guardarEleccion } from "./tema.js";

const almacenCon = (valor) => ({ getItem: () => valor, setItem() {} });
const almacenRoto = { getItem() { throw new Error("bloqueado"); }, setItem() { throw new Error("bloqueado"); } };

test("sin dato guardado se usa la preferencia del sistema", () => {
  assert.equal(leerTema(almacenCon(null), true), "oscuro");
  assert.equal(leerTema(almacenCon(null), false), "claro");
});
test("el valor guardado gana sobre la preferencia del sistema", () => {
  assert.equal(leerTema(almacenCon("claro"), true), "claro");
  assert.equal(leerTema(almacenCon("oscuro"), false), "oscuro");
});
test("un valor guardado inválido se ignora", () => {
  assert.equal(leerTema(almacenCon("azul"), true), "oscuro");
});
test("con un almacén que lanza no falla", () => {
  assert.equal(leerTema(almacenRoto, true), "oscuro");
  assert.equal(leerTema(almacenRoto, false), "claro");
  assert.doesNotThrow(() => guardarTema("oscuro", almacenRoto));
  assert.doesNotThrow(() => leerTema(undefined, false));
});
test("guardarTema escribe y aplicarTema marca la raíz", () => {
  const datos = {};
  guardarTema("oscuro", { setItem: (k, v) => { datos[k] = v; } });
  assert.deepEqual(Object.values(datos), ["oscuro"]);
  const attrs = {};
  aplicarTema("oscuro", { setAttribute: (k, v) => { attrs[k] = v; } });
  assert.equal(attrs["data-tema"], "oscuro");
});

test("leerEleccion devuelve sistema sin dato, con dato inválido o con almacén roto", () => {
  assert.equal(leerEleccion(almacenCon(null)), "sistema");
  assert.equal(leerEleccion(almacenCon("azul")), "sistema");
  assert.equal(leerEleccion(almacenRoto), "sistema");
  assert.equal(leerEleccion(almacenCon("oscuro")), "oscuro");
  assert.equal(leerEleccion(almacenCon("claro")), "claro");
});
test("guardarEleccion: sistema borra la clave y devuelve el tema del sistema; claro/oscuro la escriben", () => {
  const datos = { "vigia-tema": "oscuro" };
  const almacen = { setItem: (k, v) => { datos[k] = v; }, removeItem: (k) => { delete datos[k]; } };
  assert.equal(guardarEleccion("sistema", true, almacen), "oscuro");
  assert.deepEqual(datos, {});
  assert.equal(guardarEleccion("sistema", false, almacen), "claro");
  assert.equal(guardarEleccion("claro", true, almacen), "claro");
  assert.equal(datos["vigia-tema"], "claro");
  assert.doesNotThrow(() => guardarEleccion("sistema", false, almacenRoto));
});
