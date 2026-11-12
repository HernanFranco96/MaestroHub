import test from "node:test";
import assert from "node:assert/strict";
import {
  PERIODO_CLIENTES_MS, PERIODO_METRICAS_MS, RANGOS, eventosAMarcas, etiquetaEje, filasTabla, identidadVista,
  normalizarRango, periodoEfectivo, puntosSerie, queryRango, estadoActual, textoPeriodo,
} from "./ap.js";
import { reducirSeries } from "../../../backend/src/rutas/comun.js";

const T0 = 1_700_000_000_000;
const HORA = 3600000;

test("rango: valor malo vuelve a 24 h, 10 d es el máximo", () => {
  assert.equal(normalizarRango("7d"), "7d");
  assert.equal(normalizarRango("90d"), "24h");
  assert.equal(normalizarRango(null), "24h");
  assert.equal(normalizarRango("constructor"), "24h");
  assert.deepEqual(Object.keys(RANGOS), ["6h", "24h", "7d", "10d"]);
  assert.equal(queryRango("10d", T0), `?desde=${T0 - 10 * 86400000}&hasta=${T0}`);
  assert.equal(queryRango("6h", T0), `?desde=${T0 - 6 * HORA}&hasta=${T0}`);
  // Enlaces viejos con 1h o 30d caen en 24 h.
  assert.equal(normalizarRango("1h"), "24h");
  assert.equal(normalizarRango("30d"), "24h");
});

test("puntos: un null o un salto de más de 3 períodos corta la línea", () => {
  const ts = [T0, T0 + 30000, T0 + 60000, T0 + 60000 + 200000, T0 + 260000 + 30000];
  const p = puntosSerie(ts, { valores: [5, null, 4, 3, 2] }, PERIODO_CLIENTES_MS);
  assert.equal(p.length, 6);
  assert.equal(p[1].valores, null);
  assert.equal(p[3].ts, T0 + 90000);
  assert.equal(p[3].valores, null, "punto nulo insertado en el salto");
  assert.deepEqual(p.map((x) => x.valores), [5, null, 4, null, 3, 2]);
  // salto exacto de 3 períodos no corta
  const q = puntosSerie([T0, T0 + 90000], { v: [1, 2] }, 30000);
  assert.equal(q.length, 2);
});

test("período efectivo: reducido usa la mediana de los saltos", () => {
  assert.equal(periodoEfectivo(30000, [T0, T0 + 30000], false), 30000);
  const ts = Array.from({ length: 10 }, (_, i) => T0 + i * 600000);
  assert.equal(periodoEfectivo(30000, ts, true), 600000);
  assert.equal(periodoEfectivo(300000, [], true), 300000);
  assert.equal(PERIODO_METRICAS_MS, 300000);
});

test("eventos a marcas: recorta al rango, abierto llega al final y numera", () => {
  const rango = { desde: T0, hasta: T0 + 24 * HORA };
  const m = eventosAMarcas([
    { id: "b", clase: "ap_sin_contacto", inicioTs: T0 + 5 * HORA, finTs: null, estado: "abierto" },
    { id: "a", clase: "clientes_en_linea", inicioTs: T0 - HORA, finTs: T0 + HORA, estado: "cerrado" },
    { id: "z", clase: "gradual", inicioTs: T0 + 30 * HORA, finTs: null },
  ], rango);
  assert.equal(m.length, 2);
  assert.deepEqual(m.map((x) => x.numero), [1, 2]);
  assert.equal(m[0].id, "a");
  assert.equal(m[0].x1, T0);
  assert.equal(m[0].x2, T0 + HORA);
  assert.equal(m[0].etiqueta, "E1");
  assert.equal(m[1].x2, rango.hasta);
  assert.match(m[1].texto, /AP sin contacto/);
  assert.doesNotMatch(JSON.stringify(m), /causa/i);
});

test("eje: incluye la fecha solo si el rango supera 24 h", () => {
  const ts = new Date(2026, 10, 5, 9, 7).getTime();
  assert.equal(etiquetaEje(ts, 24 * HORA), "09:07");
  assert.equal(etiquetaEje(ts, 25 * HORA), "05/11 09:07");
  assert.equal(etiquetaEje("x", HORA), "");
});

test("identidad: sin datos para lo que falta", () => {
  const f = identidadVista({ mac: "AA", nombre: "AP1", ip: null, modelo: "ePMP", firmware: "", torre: "Y", red: undefined });
  assert.deepEqual(f.map((x) => x[0]), ["Nombre", "IP", "Modelo", "Firmware", "Torre", "Red", "MAC"]);
  assert.deepEqual(f.map((x) => x[1]), ["AP1", "sin datos", "ePMP", "sin datos", "Y", "sin datos", "AA"]);
});

test("estado actual: sale del ultimo real, no de la cubeta reducida", () => {
  const u = (ts, enLinea) => ({ ts, enLinea, clientes: 20 });
  assert.equal(estadoActual(u(T0 - 10000, true), T0).texto, "En línea");
  assert.equal(estadoActual(u(T0 - 10000, false), T0).texto, "Sin contacto");
  assert.equal(estadoActual(u(T0 - 91000, true), T0).texto, "sin datos");
  assert.equal(estadoActual(u(T0 - 90000, true), T0).texto, "En línea");
  assert.equal(estadoActual(u(T0 - 1000, null), T0).texto, "sin datos");
  assert.equal(estadoActual(null, T0).texto, "sin datos");
  assert.equal(estadoActual(u(T0 - 10000, true), T0).edadS, 10);
  // Con datos reducidos la última cubeta empieza hace horas: el estado no debe depender de ella.
  const respuesta = {
    clientes: { ts: [T0 - 7 * HORA, T0 - 3600000 * 3, T0 - 2 * HORA], enLinea: [true, true, false] },
    ultimo: u(T0 - 20000, true), reducido: true,
  };
  assert.equal(estadoActual(respuesta.ultimo, T0).texto, "En línea");
});

test("huecos con la forma real de reducirSeries", () => {
  // 3 horas de muestras cada 30 s con un corte de 40 min en el medio, reducidas a 100 puntos.
  const ts = [];
  for (let t = T0; t < T0 + 3 * HORA; t += 30000) if (t < T0 + 70 * 60000 || t >= T0 + 110 * 60000) ts.push(t);
  const r = reducirSeries(ts, { valores: ts.map(() => 10) }, { valores: "min" }, 100);
  assert.equal(r.reducido, true);
  const p = periodoEfectivo(PERIODO_CLIENTES_MS, r.ts, r.reducido);
  assert.ok(p > PERIODO_CLIENTES_MS);
  const filas = puntosSerie(r.ts, r.series, p);
  const cortes = filas.filter((f) => f.valores === null);
  assert.equal(cortes.length, 1, "el corte de 40 min se ve y el resto no se corta");
  assert.ok(cortes[0].ts > T0 + 70 * 60000 && cortes[0].ts < T0 + 110 * 60000);
});

test("muestra aislada entre nulos se marca para dibujarla como punto", () => {
  const f = puntosSerie([T0, T0 + 30000, T0 + 60000, T0 + 90000, T0 + 120000], { v: [null, 5, null, 6, 7] }, 30000);
  assert.deepEqual(f.map((x) => x.v__solo), [false, true, false, false, false]);
  const g = puntosSerie([T0, T0 + 30000], { v: [4, null] }, 30000);
  assert.deepEqual(g.map((x) => x.v__solo), [true, false]);
  const h = puntosSerie([T0, T0 + 600000, T0 + 630000], { v: [4, 5, 6] }, 30000);
  assert.deepEqual(h.map((x) => x.v__solo), [true, false, false, false].slice(0, h.length));
});

test("texto de período: efectivo cuando hay datos reducidos", () => {
  assert.equal(textoPeriodo(30000, false), "Una muestra cada 30 s.");
  assert.equal(textoPeriodo(300000, false), "Una muestra cada 5 min.");
  assert.equal(textoPeriodo(900000, true), "Datos reducidos: un punto cada 15 min.");
});

test("tabla: últimas 200 filas e indica si recortó", () => {
  const filas = Array.from({ length: 250 }, (_, i) => ({ ts: i, v: i }));
  const r = filasTabla(filas);
  assert.equal(r.filas.length, 200);
  assert.equal(r.filas[0].ts, 50);
  assert.equal(r.recortada, true);
  assert.equal(filasTabla(filas.slice(0, 5)).recortada, false);
});

test("I9: la marca de un evento incierto lo dice", () => {
  const [m] = eventosAMarcas([{ id: "x|1", inicioTs: 10, finTs: 20, clase: "ap_sin_contacto", inicioIncierto: true }], { desde: 0, hasta: 100 });
  assert.equal(m.inicioIncierto, true);
});
