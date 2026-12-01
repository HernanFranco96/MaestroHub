import test from "node:test";
import assert from "node:assert/strict";
import { almacenLocal } from "./almacen.js";
import { leerPreferenciasAviso } from "./avisos.js";
import { leerTema } from "./tema.js";

test("almacenLocal devuelve null (no lanza) con el almacenamiento bloqueado, y las lecturas por defecto siguen andando", () => {
  const previo = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", { configurable: true, get() { throw new Error("SecurityError"); } });
  try {
    assert.equal(almacenLocal(), null);
    assert.equal(leerPreferenciasAviso().sonido, false);
    assert.doesNotThrow(() => leerTema());
  } finally {
    if (previo) Object.defineProperty(globalThis, "localStorage", previo); else delete globalThis.localStorage;
  }
});
