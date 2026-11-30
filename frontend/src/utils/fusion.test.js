import test from "node:test";
import assert from "node:assert/strict";
import { fusionarFoto, aplicarRonda } from "./fusion.js";

const fila = (mac, v) => ({ mac, nombre: mac, torre: "T", red: "r", valores: [v, v, v], estados: ["normal", "normal", "normal"], gravedad: 0 });
const foto = (extra = {}) => ({
  salud: { ultimaExitosaTs: 60000 },
  resumen: { aps: 1, apsEnLinea: 1, apsSinContacto: 0, clientes: 3 },
  alarmas: [{ id: "a", estado: "abierto" }, { id: "b", estado: "abierto" }],
  sinContactoProlongado: [],
  grilla: { pasos: [0, 30000, 60000], filas: [fila("A", 3)] },
  ...extra,
});
const ronda = (ts, valor, extra = {}) => ({ tipo: "ronda", datos: { ts, hueco: false, ceguera: false, resumen: { aps: 1, apsEnLinea: 1, apsSinContacto: 0, clientes: valor }, deltaGrilla: [{ mac: "A", valor, estado: "normal" }], ...extra } });
const alarma = (a) => ({ tipo: "alarma", datos: a });

test("delta posterior a la foto se conserva", () => {
  const r = fusionarFoto(foto(), [ronda(90000, 7)]);
  assert.equal(r.ronda.ultimaTs, 90000);
  assert.deepEqual(r.ronda.grilla.pasos, [30000, 60000, 90000]);
  assert.equal(r.ronda.grilla.filas[0].valores[2], 7);
  assert.equal(r.ronda.resumen.clientes, 7);
});
test("ronda anterior o igual a la foto se descarta y ultimaTs no retrocede", () => {
  const r = fusionarFoto(foto(), [ronda(60000, 99), ronda(30000, 98)]);
  assert.equal(r.ronda.ultimaTs, 60000);
  assert.equal(r.ronda.grilla.filas[0].valores[2], 3);
  assert.equal(r.ronda.resumen.clientes, 3);
});
test("alarma retirada durante la carga no reaparece", () => {
  const r = fusionarFoto(foto(), [alarma({ id: "a", estado: "abierto", retirada: true })]);
  assert.deepEqual(r.alarmas.map((x) => x.id), ["b"]);
});
test("alarma cerrada durante la carga sale y una nueva entra, siempre por id", () => {
  const r = fusionarFoto(foto(), [alarma({ id: "b", estado: "cerrado" }), alarma({ id: "c", estado: "abierto" })]);
  assert.deepEqual(r.alarmas.map((x) => x.id), ["a", "c"]);
});
test("sin buffer devuelve la foto tal cual", () => {
  const r = fusionarFoto(foto(), []);
  assert.equal(r.ronda.ultimaTs, 60000);
  assert.equal(r.alarmas.length, 2);
});
test("ronda con hueco posterior marca el hueco sin tocar la grilla", () => {
  const r = fusionarFoto(foto(), [ronda(90000, 0, { hueco: true, ceguera: true, deltaGrilla: [] })]);
  assert.equal(r.ronda.hueco, true);
  assert.equal(r.ronda.ultimaTs, 60000);
  assert.deepEqual(r.ronda.grilla.pasos, [0, 30000, 60000]);
});
test("aplicarRonda sin estado previo lo deja en null", () => {
  assert.equal(aplicarRonda(null, { ts: 1, deltaGrilla: [] }), null);
});

test("ronda ciega no pisa el resumen ni la grilla y avisa el tipo de error", () => {
  const previa = fusionarFoto(foto(), []).ronda;
  const r = aplicarRonda(previa, { ts: 90000, hueco: true, ceguera: true, error: { tipo: "certificado" }, resumen: { aps: 0, apsEnLinea: 0, apsSinContacto: 0, clientes: 0 }, deltaGrilla: [] });
  assert.deepEqual(r.resumen, previa.resumen);
  assert.equal(r.ceguera, true);
  assert.equal(r.errorTipo, "certificado");
  assert.equal(r.ultimaTs, previa.ultimaTs);
  const sano = aplicarRonda(r, { ts: 120000, hueco: false, ceguera: false, resumen: { aps: 1, apsEnLinea: 1, apsSinContacto: 0, clientes: 5 }, deltaGrilla: [] });
  assert.equal(sano.ceguera, false);
  assert.equal(sano.errorTipo, null);
  assert.equal(sano.resumen.clientes, 5);
});
test("ronda con hueco sin ceguera tampoco pisa el resumen", () => {
  const previa = fusionarFoto(foto(), []).ronda;
  const r = aplicarRonda(previa, { ts: 90000, hueco: true, ceguera: false, resumen: { aps: 0, apsEnLinea: 0, apsSinContacto: 0, clientes: 0 }, deltaGrilla: [] });
  assert.deepEqual(r.resumen, previa.resumen);
});
test("foto con error vigente del colector arranca en ceguera con su tipo", () => {
  const f = foto({ salud: { ultimaExitosaTs: 60000, ultimoError: { tipo: "certificado", ts: 90000 } } });
  const { ronda: r } = fusionarFoto(f, []);
  assert.equal(r.ceguera, true);
  assert.equal(r.errorTipo, "certificado");
});
test("foto con error anterior a la ultima muestra buena no marca ceguera", () => {
  const f = foto({ salud: { ultimaExitosaTs: 60000, ultimoError: { tipo: "http", ts: 30000 } } });
  const { ronda: r } = fusionarFoto(f, []);
  assert.equal(r.ceguera, false);
  assert.equal(r.errorTipo, null);
});

test("fusionarFoto lleva las alarmas activas de la foto (lista vacía si faltan)", () => {
  const activas = [{ id: "i1", gravedad: "critica" }];
  assert.deepEqual(fusionarFoto(foto({ alarmasActivas: activas })).alarmasActivas, activas);
  assert.deepEqual(fusionarFoto(foto()).alarmasActivas, []);
  assert.equal(fusionarFoto(foto()).alarmasActivasError, false);
  assert.equal(fusionarFoto(foto({ alarmasActivas: [], alarmasActivasError: true })).alarmasActivasError, true);
});
