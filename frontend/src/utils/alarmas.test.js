import test from "node:test";
import assert from "node:assert/strict";
import { MAX_COMPARAR, POR_PAGINA, alternarId, filtrosActivos, motivoComparar, paginasDe, queryAlarmas, queryApi, textoTotal, urlComparar } from "./alarmas.js";

test("queryAlarmas: solo claves con valor, en el orden de la API", () => {
  assert.equal(queryAlarmas({ causa: "radio_ap", torre: "" }), "?causa=radio_ap");
  assert.equal(queryAlarmas({ estado: "abierto", pagina: 2, red: "Salta", desde: "2026-11-01" }), "?desde=2026-11-01&red=Salta&estado=abierto&pagina=2");
  assert.equal(queryAlarmas({ torre: "", red: null, mac: undefined }), "");
  assert.equal(queryAlarmas({ torre: "Cerro Á&B" }), "?torre=Cerro+%C3%81%26B");
  assert.equal(queryAlarmas({ otra: "x" }), "");
});

test("queryAlarmas: la página 1 no se escribe", () => {
  assert.equal(queryAlarmas({ pagina: 1 }), "");
  assert.equal(queryAlarmas({ pagina: "1" }), "");
});

test("queryApi: fechas a ms locales (día completo) y página", () => {
  const q = new URLSearchParams(queryApi({ desde: "2026-11-01", hasta: "2026-11-02", clase: "gradual", pagina: "3" }));
  assert.equal(Number(q.get("desde")), new Date(2026, 10, 1).getTime());
  assert.equal(Number(q.get("hasta")), new Date(2026, 10, 3).getTime() - 1);
  assert.equal(q.get("clase"), "gradual");
  assert.equal(q.get("pagina"), "3");
});

test("queryApi: fecha inválida se ignora", () => {
  assert.equal(queryApi({ desde: "ayer" }), "");
});

test("urlComparar: codifica y recorta a 8", () => {
  assert.equal(urlComparar(["a", "b"]), "/comparar?ids=a,b");
  assert.equal(urlComparar(["a b", "c/d"]), "/comparar?ids=a%20b,c%2Fd");
  const nueve = Array.from({ length: 9 }, (_, i) => `i${i}`);
  assert.equal(urlComparar(nueve).split("?ids=")[1].split(",").length, MAX_COMPARAR);
  assert.equal(urlComparar([]), "/comparar");
});

test("motivoComparar: null solo con 2 a 8", () => {
  assert.match(motivoComparar(0), /2/);
  assert.match(motivoComparar(1), /2/);
  assert.equal(motivoComparar(2), null);
  assert.equal(motivoComparar(8), null);
  assert.match(motivoComparar(9), /8/);
});

test("alternarId agrega y quita sin mutar", () => {
  const a = ["x"];
  assert.deepEqual(alternarId(a, "y"), ["x", "y"]);
  assert.deepEqual(alternarId(["x", "y"], "x"), ["y"]);
  assert.deepEqual(a, ["x"]);
});

test("textoTotal y paginasDe con total null", () => {
  assert.equal(textoTotal(120, 50, 1), "120 alarmas");
  assert.equal(textoTotal(1, 1, 1), "1 alarma");
  assert.equal(textoTotal(0, 0, 1), "Sin alarmas");
  assert.equal(textoTotal(null, 50, 2), "Más de 100 alarmas");
  assert.equal(textoTotal(null, 20, 2), "70 alarmas");
  assert.equal(paginasDe(120), 3);
  assert.equal(paginasDe(null), null);
  assert.equal(POR_PAGINA, 50);
});

test("filtrosActivos cuenta sin la página", () => {
  assert.equal(filtrosActivos({ torre: "x", red: "", pagina: "2" }), 1);
});
