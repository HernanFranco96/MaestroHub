import test from "node:test";
import assert from "node:assert/strict";
import { leerTema, guardarTema, aplicarTema, leerEleccion, guardarEleccion, crearGestorTema, CLAVE } from "./tema.js";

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

// Entorno simulado del gestor: almacén en memoria, <html> y preferencia del sistema.
function entorno({ guardado = null, oscuroSistema = false, bloqueado = false } = {}) {
  const e = { datos: guardado === null ? {} : { [CLAVE]: guardado }, oscuro: oscuroSistema, attrs: {} };
  e.almacen = bloqueado ? almacenRoto : {
    getItem: (k) => e.datos[k] ?? null, setItem: (k, v) => { e.datos[k] = v; }, removeItem: (k) => { delete e.datos[k]; },
  };
  e.raiz = { setAttribute: (k, v) => { e.attrs[k] = v; }, getAttribute: (k) => e.attrs[k] ?? null };
  e.gestor = crearGestorTema({ almacen: e.almacen, raiz: e.raiz, prefiereOscuro: () => e.oscuro });
  return e;
}

test("gestor: sin elección guardada sigue al sistema, también cuando cambia", () => {
  const e = entorno({ oscuroSistema: false });
  e.gestor.iniciar();
  assert.equal(e.gestor.temaActual(), "claro");
  e.oscuro = true;
  e.gestor.alCambiarSistema();
  assert.equal(e.gestor.temaActual(), "oscuro");
  assert.equal(e.gestor.eleccion(), "sistema");
});

test("gestor: una elección explícita no la pisa el sistema", () => {
  const e = entorno({ oscuroSistema: false });
  e.gestor.elegir("claro");
  e.oscuro = true;
  e.gestor.alCambiarSistema();
  assert.equal(e.gestor.temaActual(), "claro");
  assert.equal(e.datos[CLAVE], "claro");
});

test("gestor: elegir desde cualquier lado avisa a los suscriptos (menú y radio de Mi cuenta)", () => {
  const e = entorno();
  const vistos = [];
  const baja = e.gestor.suscribir(() => vistos.push([e.gestor.eleccion(), e.gestor.temaActual()]));
  e.gestor.elegir("oscuro");
  e.gestor.elegir("sistema");
  baja();
  e.gestor.elegir("claro");
  assert.deepEqual(vistos, [["oscuro", "oscuro"], ["sistema", "claro"]]);
});

test("gestor: con el almacenamiento bloqueado la elección de la sesión se mantiene y el sistema no la pisa", () => {
  const e = entorno({ bloqueado: true, oscuroSistema: false });
  e.gestor.elegir("oscuro");
  assert.equal(e.gestor.eleccion(), "oscuro");
  e.oscuro = false;
  e.gestor.alCambiarSistema();
  assert.equal(e.gestor.temaActual(), "oscuro");
});

test("gestor: un cambio de otra pestaña (storage) se adopta; otras claves se ignoran", () => {
  const e = entorno({ guardado: "claro" });
  e.gestor.iniciar();
  e.gestor.elegir("claro");
  e.datos[CLAVE] = "oscuro"; // otra pestaña
  e.gestor.alCambiarAlmacen("otra-clave");
  assert.equal(e.gestor.temaActual(), "claro");
  e.gestor.alCambiarAlmacen(CLAVE);
  assert.equal(e.gestor.temaActual(), "oscuro");
  assert.equal(e.gestor.eleccion(), "oscuro");
  delete e.datos[CLAVE]; // otra pestaña eligió «del sistema»
  e.oscuro = true;
  e.gestor.alCambiarAlmacen(CLAVE);
  assert.equal(e.gestor.eleccion(), "sistema");
  assert.equal(e.gestor.temaActual(), "oscuro");
});
