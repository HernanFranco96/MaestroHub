import test from "node:test";
import assert from "node:assert/strict";
import { decidirAvisos, tituloPestana, leerPreferenciasAviso, guardarPreferenciasAviso, textoAviso, sinReconocer } from "./avisos.js";

const v = (id, gravedad, eventoIds, extra = {}) => ({ id, gravedad, eventoIds, estado: "abierto", nombre: "AP-1", ...extra });

test("RF 1: la primera carga no avisa y marca todo como avisado", () => {
  const r = decidirAvisos({ previas: null, actuales: [v("a", "critica", ["e1"])], avisadas: new Set(), minimo: "alta" });
  assert.deepEqual(r.avisar, []);
  assert.ok(r.avisadas.has("e1"));
});
test("RF 1: después, una crítica nueva se avisa", () => {
  const previas = [v("a", "critica", ["e1"])];
  const r = decidirAvisos({ previas, actuales: [...previas, v("b", "critica", ["e2"])], avisadas: new Set(["e1"]), minimo: "alta" });
  assert.deepEqual(r.avisar.map((x) => x.id), ["b"]);
  assert.ok(r.avisadas.has("e2"));
});
test("RF 2: un evento ya avisado dentro de un incidente no vuelve a avisar", () => {
  const previas = [v("e1", "critica", ["e1"])];
  const r = decidirAvisos({ previas, actuales: [v("inc", "critica", ["e1"])], avisadas: new Set(["e1"]), minimo: "alta" });
  assert.deepEqual(r.avisar, []);
});
test("RF 2: un incidente que suma un evento nuevo y sube de media a crítica avisa", () => {
  const previas = [v("inc", "media", ["e1"])];
  const r = decidirAvisos({ previas, actuales: [v("inc", "critica", ["e1", "e2"])], avisadas: new Set(["e1"]), minimo: "alta" });
  assert.deepEqual(r.avisar.map((x) => x.id), ["inc"]);
});
test("sube de gravedad sin eventos nuevos: avisa si ahora alcanza el mínimo", () => {
  const previas = [v("a", "media", ["e1"])];
  const r = decidirAvisos({ previas, actuales: [v("a", "alta", ["e1"])], avisadas: new Set(["e1"]), minimo: "alta" });
  assert.equal(r.avisar.length, 1);
});
test("una info nunca avisa", () => {
  const r = decidirAvisos({ previas: [], actuales: [v("a", "info", ["e1"])], avisadas: new Set(), minimo: "media" });
  assert.deepEqual(r.avisar, []);
});
test("minimo crítica ignora una alta", () => {
  const r = decidirAvisos({ previas: [], actuales: [v("a", "alta", ["e1"])], avisadas: new Set(), minimo: "critica" });
  assert.deepEqual(r.avisar, []);
});
test("una vista cerrada no avisa", () => {
  const r = decidirAvisos({ previas: [], actuales: [v("a", "critica", ["e1"], { estado: "cerrado" })], avisadas: new Set(), minimo: "alta" });
  assert.deepEqual(r.avisar, []);
});
test("no muta el conjunto recibido", () => {
  const av = new Set();
  decidirAvisos({ previas: [], actuales: [v("a", "critica", ["e1"])], avisadas: av, minimo: "alta" });
  assert.equal(av.size, 0);
});

test("tituloPestana", () => {
  assert.equal(tituloPestana(0), "Vigía");
  assert.equal(tituloPestana(2), "(2) Alarmas · Vigía");
});
test("sinReconocer cuenta abiertas no info", () => {
  assert.equal(sinReconocer([v("a", "critica", []), v("b", "info", []), v("c", "alta", [], { estado: "reconocido" }), v("d", "media", [])]), 2);
  assert.equal(sinReconocer(null), 0);
});
test("textoAviso", () => {
  assert.equal(textoAviso(v("a", "critica", [], { nombre: "Torre Norte", clientesPerdidos: 262 })), "Crítica: Torre Norte · 262 clientes");
  assert.equal(textoAviso(v("a", "alta", [], { nombre: "X", clientesPerdidos: null })), "Alta: X");
});

const almacenRoto = { getItem() { throw new Error("x"); }, setItem() { throw new Error("x"); } };
test("RF 5-bis: preferencias con almacén que lanza → por defecto", () => {
  assert.deepEqual(leerPreferenciasAviso(almacenRoto), { sonido: false, minimo: "alta" });
  assert.doesNotThrow(() => guardarPreferenciasAviso({ sonido: true, minimo: "critica" }, almacenRoto));
});
test("preferencias: ida y vuelta y valores inválidos", () => {
  const m = new Map();
  const alm = { getItem: (k) => m.get(k) ?? null, setItem: (k, x) => m.set(k, x) };
  guardarPreferenciasAviso({ sonido: true, minimo: "critica" }, alm);
  assert.deepEqual(leerPreferenciasAviso(alm), { sonido: true, minimo: "critica" });
  m.set("vigia-avisos", JSON.stringify({ sonido: "si", minimo: "info" }));
  assert.deepEqual(leerPreferenciasAviso(alm), { sonido: false, minimo: "alta" });
  m.set("vigia-avisos", "{roto");
  assert.deepEqual(leerPreferenciasAviso(alm), { sonido: false, minimo: "alta" });
});
