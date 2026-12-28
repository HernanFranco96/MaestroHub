import test from "node:test";
import { ba } from "./horaBA.test-util.js";
import assert from "node:assert/strict";
import { fechasARango, filasGrafico, filasHora, fraseCondicion, nombreCondicion, pctTexto, rangoPorDefecto, urlReporte } from "./reportes.js";

const cond = (e, n, extra = {}) => ({
  condicion: "cpu_fuera", enEventos: { n: e[0], total: e[1], pct: e[2] }, enNormal: { n: n[0], total: n[1], pct: n[2] },
  distingue: false, pocosCasos: false, ...extra,
});

test("frase: no distingue", () => {
  assert.equal(fraseCondicion(cond([12, 20, 60], [55, 100, 55])),
    "Coincide en 12 de 20 eventos (60 %) y en 55 de 100 períodos normales (55 %). No distingue.");
});

test("frase: distingue, en los dos sentidos, con N casos y aviso de azar", () => {
  const mas = fraseCondicion(cond([12, 20, 60], [20, 100, 20], { distingue: true }));
  assert.match(mas, /Aparece más en los eventos que en períodos normales, con 20 casos. Puede ser azar; no explica por qué.$/);
  const menos = fraseCondicion(cond([2, 20, 10], [60, 100, 60], { distingue: true }));
  assert.match(menos, /Aparece menos en los eventos que en períodos normales, con 20 casos. Puede ser azar; no explica por qué.$/);
  assert.match(fraseCondicion(cond([3, 5, 60], [20, 100, 20], { pocosCasos: true })), /Pocos casos: no concluyente.$/);
  assert.doesNotMatch(mas, /causó|es causa|por culpa/i);
});

test("porcentaje con coma decimal y sin dato", () => {
  assert.equal(pctTexto(33.3), "33,3 %");
  assert.equal(pctTexto(null), "sin dato");
});

test("nombres de condicion en castellano", () => {
  assert.equal(nombreCondicion("cpu_fuera"), "CPU fuera de lo normal");
  assert.equal(nombreCondicion("cambio_rfFreq"), "Cambio de frecuencia");
  assert.equal(nombreCondicion("cambio_dfsSts"), "Cambio de estado DFS");
  assert.equal(nombreCondicion("cambio_gpsSync"), "Cambio de sincronismo GPS");
  assert.equal(nombreCondicion("cambio_rebCnt"), "Cambio en contador de reinicios");
  assert.equal(nombreCondicion("rara_fuera"), "rara fuera de lo normal");
  assert.equal(nombreCondicion("otra"), "otra");
});

test("fechas: dia completo local, validaciones y maximo de 90 dias", () => {
  const r = fechasARango("2026-11-01", "2026-11-05");
  assert.equal(r.desde, ba(2026, 10, 1));
  assert.equal(r.hasta, ba(2026, 10, 6) - 1);
  assert.ok(fechasARango("2026-11-05", "2026-11-01").error);
  assert.ok(fechasARango("", "2026-11-01").error);
  assert.ok(fechasARango("2026-02-30", "2026-03-01").error);
  assert.ok(!fechasARango("2026-08-08", "2026-11-05").error, "90 dias");
  assert.ok(fechasARango("2026-08-01", "2026-11-05").error, "mas de 90 dias");
});

test("rango por defecto: 30 dias incluido hoy", () => {
  const ahora = ba(2026, 10, 5, 12);
  const { desde, hasta } = rangoPorDefecto(ahora);
  assert.equal(hasta, "2026-11-05");
  assert.equal(desde, "2026-10-07");
  assert.ok(!fechasARango(desde, hasta).error);
});

test("url: parametros y csv, torre codificada", () => {
  assert.equal(urlReporte({ desde: 1, hasta: 2, torre: null }), "/api/reportes/coincidencias?desde=1&hasta=2");
  assert.equal(urlReporte({ desde: 1, hasta: 2, torre: "Cerro Sur" }, true), "/api/reportes/coincidencias.csv?desde=1&hasta=2&torre=Cerro+Sur");
});

test("filas del grafico", () => {
  assert.deepEqual(filasGrafico([{ clave: "A", eventos: 3 }, { clave: "B", eventos: 2 }], 1), [{ nombre: "A", eventos: 3 }]);
  assert.deepEqual(filasGrafico(undefined), []);
  assert.deepEqual(filasHora([{ hora: 3, eventos: 1 }]), [{ nombre: "03 h", eventos: 1 }]);
});

test("fechasARango y fechaInput: los días son los de Buenos Aires (00:00 = 03:00 UTC)", async () => {
  const { fechasARango, fechaInput } = await import("./reportes.js");
  assert.deepEqual(fechasARango("2026-11-01", "2026-11-02"), { desde: Date.UTC(2026, 10, 1, 3), hasta: Date.UTC(2026, 10, 3, 3) - 1 });
  assert.equal(fechaInput(Date.UTC(2026, 11, 1, 2, 30)), "2026-11-30");
});

test("ordenarCondiciones: distingue, no distingue y pocos casos, sin tocar la lista original", async () => {
  const { ordenarCondiciones } = await import("./reportes.js");
  const l = [{ condicion: "a", pocosCasos: true, distingue: true }, { condicion: "b", distingue: false }, { condicion: "c", distingue: true }, { condicion: "d", distingue: false }];
  assert.deepEqual(ordenarCondiciones(l).map((c) => c.condicion), ["c", "b", "d", "a"]);
  assert.equal(l[0].condicion, "a");
  assert.deepEqual(ordenarCondiciones(null), []);
});
