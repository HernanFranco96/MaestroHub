import test from "node:test";
import assert from "node:assert/strict";
import { agregarMac, normalizarMac, nombresLista, opcionesListaNegra, quitarMac, resultadosBusqueda } from "./listaNegra.js";

const APS = [
  { mac: "AA:00:00:00:00:02", nombre: "Yrigoyen Norte" },
  { mac: "aa:00:00:00:00:03", nombre: "Centro" },
  { mac: "AA:00:00:00:00:04", nombre: null },
];

test("normalizarMac: mayúsculas, sin espacios, guiones como separador; null si no es una MAC", () => {
  assert.equal(normalizarMac("  aa:bb:cc:dd:ee:ff "), "AA:BB:CC:DD:EE:FF");
  assert.equal(normalizarMac("aa-bb-cc-dd-ee-ff"), "AA:BB:CC:DD:EE:FF");
  for (const malo of ["", "hola", "AA:BB:CC:DD:EE", "AA:BB:CC:DD:EE:FG", "AABBCCDDEEFF", null, undefined, 5]) assert.equal(normalizarMac(malo), null, String(malo));
});

test("opciones: los AP de /api/aps más los de la lista, que /api/aps ya no devuelve, con su nombre si se sabe", () => {
  const o = opcionesListaNegra(APS, ["AA:00:00:00:00:01", "AA:00:00:00:00:09"], { "AA:00:00:00:00:01": "Negro" });
  assert.deepEqual(o.map((x) => [x.mac, x.nombre]), [
    ["AA:00:00:00:00:04", null], ["AA:00:00:00:00:09", null],
    ["AA:00:00:00:00:03", "Centro"], ["AA:00:00:00:00:01", "Negro"], ["AA:00:00:00:00:02", "Yrigoyen Norte"],
  ]);
  assert.deepEqual(opcionesListaNegra(null, [], undefined), []);
});

test("búsqueda: por nombre o MAC, sin distinguir mayúsculas ni separadores; vacía no muestra nada", () => {
  const lista = ["AA:00:00:00:00:01"];
  const o = opcionesListaNegra(APS, lista, { "AA:00:00:00:00:01": "Negro" });
  assert.deepEqual(resultadosBusqueda(o, lista, "yrig").map((x) => x.mac), ["AA:00:00:00:00:02"]);
  assert.deepEqual(resultadosBusqueda(o, lista, "0000000003").map((x) => x.mac), ["AA:00:00:00:00:03"]);
  assert.deepEqual(resultadosBusqueda(o, lista, "00:00:04").map((x) => x.mac), ["AA:00:00:00:00:04"]);
  assert.deepEqual(resultadosBusqueda(o, lista, "   "), []);
  const negro = resultadosBusqueda(o, lista, "negro");
  assert.deepEqual(negro, [{ mac: "AA:00:00:00:00:01", nombre: "Negro", enLista: true }], "el que ya está se ve marcado");
  assert.equal(resultadosBusqueda(o, lista, "aa", 2).length, 2, "con tope");
});

test("búsqueda: una MAC escrita a mano que no es de ningún AP conocido se ofrece aparte, normalizada", () => {
  const r = resultadosBusqueda(opcionesListaNegra(APS, []), [], "aa-00-00-00-00-77");
  assert.deepEqual(r, [{ mac: "AA:00:00:00:00:77", nombre: null, enLista: false, aMano: true }]);
  const conocida = resultadosBusqueda(opcionesListaNegra(APS, []), [], "aa:00:00:00:00:02");
  assert.deepEqual(conocida.map((x) => [x.mac, x.aMano ?? false]), [["AA:00:00:00:00:02", false]]);
});

test("agregar: normaliza, no duplica, valida y respeta el tope de 500", () => {
  let r = agregarMac([], "aa:00:00:00:00:01");
  assert.deepEqual(r, { lista: ["AA:00:00:00:00:01"], error: null });
  r = agregarMac(r.lista, "AA:00:00:00:00:01");
  assert.deepEqual(r.lista, ["AA:00:00:00:00:01"]);
  assert.match(r.error, /ya está/i);
  r = agregarMac(["AA:00:00:00:00:01"], "hola");
  assert.deepEqual(r.lista, ["AA:00:00:00:00:01"]);
  assert.match(r.error, /AA:BB:CC:DD:EE:FF/);
  const llena = Array.from({ length: 500 }, (_, i) => `AA:00:00:00:${String(i >> 8).padStart(2, "0")}:${(i & 255).toString(16).padStart(2, "0").toUpperCase()}`);
  r = agregarMac(llena, "BB:00:00:00:00:01");
  assert.equal(r.lista.length, 500);
  assert.match(r.error, /500/);
});

test("quitar y nombres de la lista", () => {
  assert.deepEqual(quitarMac(["A", "B"], "A"), ["B"]);
  const o = opcionesListaNegra(APS, ["AA:00:00:00:00:01"], { "AA:00:00:00:00:01": "Negro" });
  assert.deepEqual(nombresLista(["AA:00:00:00:00:01", "AA:00:00:00:00:03", "AA:00:00:00:00:99"], o), [
    { mac: "AA:00:00:00:00:01", nombre: "Negro" }, { mac: "AA:00:00:00:00:03", nombre: "Centro" }, { mac: "AA:00:00:00:00:99", nombre: null },
  ]);
});
