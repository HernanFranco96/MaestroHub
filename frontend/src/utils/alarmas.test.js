import test from "node:test";
import { ba } from "./horaBA.test-util.js";
import assert from "node:assert/strict";
import {
  ATAJOS, MAX_COMPARAR, POR_PAGINA, alternarId, atajosDeUrl, filtrosActivos, filtrosDeUrl, motivoComparar, paginasDe, paramsDeAtajos, queryAlarmas, queryApi, queryPagina,
  msHastaMedianoche, textoTotal, urlComparar,
} from "./alarmas.js";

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
  assert.equal(Number(q.get("desde")), ba(2026, 10, 1));
  assert.equal(Number(q.get("hasta")), ba(2026, 10, 3) - 1);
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

// Lista agrupada (atajos). `ahora` fijo: 30/11/2026 15:20 hora local.
const AHORA = ba(2026, 10, 30, 15, 20);
const MEDIANOCHE = ba(2026, 10, 30);

test("ATAJOS: las cinco claves en orden", () => {
  assert.deepEqual(ATAJOS.map((a) => a.clave), ["hoy", "activas", "sinReconocer", "criticas", "ocultarTorreSinContacto"]);
});

test("paramsDeAtajos: siempre agrupar=1; críticas y activas", () => {
  assert.equal(paramsDeAtajos(new Set()).toString(), "agrupar=1");
  assert.equal(paramsDeAtajos(new Set(["criticas", "activas"])).toString(), "agrupar=1&activas=1&gravedad=critica");
  assert.equal(paramsDeAtajos(new Set(["sinReconocer", "ocultarTorreSinContacto"])).toString(), "agrupar=1&sinReconocer=1&ocultarTorreSinContacto=1");
});

test("paramsDeAtajos: hoy pone desde a la medianoche local", () => {
  const q = paramsDeAtajos(new Set(["hoy"]), {}, AHORA);
  assert.equal(Number(q.get("desde")), MEDIANOCHE);
});

test("paramsDeAtajos: hoy y un desde del formulario: gana el más reciente", () => {
  assert.equal(Number(paramsDeAtajos(new Set(["hoy"]), { desde: "2026-11-01" }, AHORA).get("desde")), MEDIANOCHE);
  assert.equal(Number(paramsDeAtajos(new Set(), { desde: "2026-11-01" }, AHORA).get("desde")), ba(2026, 10, 1));
});

test("paramsDeAtajos: filtros de la vista, fechas a ms; clase y fechas inválidas no pasan; página > 1", () => {
  const q = paramsDeAtajos(new Set(), { hasta: "2026-11-02", red: "Salta", torre: "Tronador", mac: "AA:BB:CC:DD:EE:FF", tipo: "toda_la_torre", causa: "energia", estado: "cerrado", q: "AP2", clase: "gradual", pagina: "3" });
  assert.equal(Number(q.get("hasta")), ba(2026, 10, 3) - 1);
  assert.equal(q.get("red"), "Salta");
  assert.equal(q.get("torre"), "Tronador");
  assert.equal(q.get("mac"), "AA:BB:CC:DD:EE:FF");
  assert.equal(q.get("tipo"), "toda_la_torre");
  assert.equal(q.get("causa"), "energia");
  assert.equal(q.get("estado"), "cerrado");
  assert.equal(q.get("q"), "AP2");
  assert.equal(q.get("pagina"), "3");
  assert.equal(q.has("clase"), false);
  assert.equal(paramsDeAtajos(new Set(), { desde: "ayer", pagina: 1 }).toString(), "agrupar=1");
});

test("atajosDeUrl: ida y vuelta con paramsDeAtajos", () => {
  for (const claves of [[], ["criticas", "activas"], ["hoy"], ["hoy", "activas", "sinReconocer", "criticas", "ocultarTorreSinContacto"]]) {
    const s = new Set(claves);
    assert.deepEqual(atajosDeUrl(paramsDeAtajos(s, {}, AHORA).toString(), AHORA), s);
  }
});

test("atajosDeUrl: hoy=1 de la URL de la página; otro desde no es hoy; valores raros se ignoran", () => {
  assert.deepEqual(atajosDeUrl("?hoy=1&gravedad=critica", AHORA), new Set(["hoy", "criticas"]));
  assert.deepEqual(atajosDeUrl(`desde=${MEDIANOCHE - 1}`, AHORA), new Set());
  assert.deepEqual(atajosDeUrl("desde=2026-11-30&activas=si&gravedad=alta", AHORA), new Set());
});

test("queryPagina y filtrosDeUrl: ida y vuelta con la URL de la página", () => {
  const atajos = new Set(["hoy", "criticas"]);
  const filtros = { desde: "2026-11-01", torre: "Tronador", tipo: "toda_la_torre", q: "AP2", pagina: "2" };
  const s = queryPagina(atajos, filtros);
  assert.equal(s, "?hoy=1&gravedad=critica&desde=2026-11-01&torre=Tronador&tipo=toda_la_torre&q=AP2&pagina=2");
  assert.deepEqual(atajosDeUrl(s, AHORA), atajos);
  const leidos = filtrosDeUrl(s);
  assert.equal(leidos.desde, "2026-11-01");
  assert.equal(leidos.tipo, "toda_la_torre");
  assert.equal(leidos.q, "AP2");
  assert.equal(leidos.pagina, "2");
  assert.equal(leidos.mac, "");
  assert.equal(queryPagina(new Set(), { pagina: 1, clase: "gradual" }), "");
});

test("msHastaMedianoche: lo que falta para las 00:00 locales, siempre positivo", () => {
  assert.equal(msHastaMedianoche(ba(2026, 10, 30, 23, 59, 0)), 60000);
  assert.equal(msHastaMedianoche(ba(2026, 11, 1, 0, 0, 0)), 24 * 3600 * 1000);
  assert.equal(msHastaMedianoche(ba(2026, 11, 31, 12, 0, 0)), 12 * 3600 * 1000); // pasa de año
});

test("«Hoy» se renueva con el reloj: tras la medianoche el desde es el del día nuevo", () => {
  const antes = ba(2026, 10, 30, 23, 59, 30);
  const despues = antes + msHastaMedianoche(antes) + 1000;
  const desde = (t) => Number(paramsDeAtajos(new Set(["hoy"]), {}, t).get("desde"));
  assert.equal(desde(antes), ba(2026, 10, 30));
  assert.equal(desde(despues), ba(2026, 11, 1));
});

test("queryApi y msHastaMedianoche cuentan los días de Buenos Aires", async () => {
  const { queryApi, msHastaMedianoche } = await import("./alarmas.js");
  const q = new URLSearchParams(queryApi({ desde: "2026-11-01", hasta: "2026-11-02" }));
  assert.equal(Number(q.get("desde")), Date.UTC(2026, 10, 1, 3));
  assert.equal(Number(q.get("hasta")), Date.UTC(2026, 10, 3, 3) - 1);
  assert.equal(msHastaMedianoche(Date.UTC(2026, 11, 1, 2, 59)), 60000); // 23:59 en Buenos Aires
});
