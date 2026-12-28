import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  PARAMETROS_COMPARAR, MAX_PUNTOS, alinear, asignarLugares, candidatas, colorAlarma, ejeComparar, habitual, marcasDiscretas, reducir, relativo, idsPorPedir, serieComparable, unirParaGrafico, vistaParametro,
} from "./comparar.js";

const T0 = 1_700_000_000_000;
const MIN = 60000;
const HORA = 60 * MIN;

function alarma(extra = {}) {
  const ts = [T0 - 7 * HORA, T0 - 3 * HORA, T0 - HORA, T0, T0 + 30 * MIN];
  return {
    id: "a", inicioTs: T0, finTs: T0 + 30 * MIN, desde: T0 - 6 * HORA, hasta: T0 + 90 * MIN,
    ap: { ts, clientes: [99, 10, 20, 0, 12], offline: [] },
    metricas: { ts, cpu: [1, 10, 30, 90, 20], retransDl: [0, 1, 3, 9, 2], rfFreq: [5180, 5180, 5200, 5200, 5200], rebCnt: [1, 1, 1, 2, 2] },
    clientes: [], ...extra,
  };
}

test("PARAMETROS_COMPARAR: ocho parámetros con el modo relativo acordado", () => {
  const modos = Object.fromEntries(PARAMETROS_COMPARAR.map((p) => [p.id, p.modoRelativo]));
  assert.deepEqual(modos, {
    clientes: "porcentaje", retransDl: "diferencia", snr: "diferencia", rssi: "diferencia",
    frameDl: "porcentaje", dlTPut: "porcentaje", cpu: "porcentaje", dropCount: "diferencia",
  });
  assert.deepEqual(PARAMETROS_COMPARAR.map((p) => p.id), ["clientes", "retransDl", "snr", "rssi", "frameDl", "dlTPut", "cpu", "dropCount"]);
});

test("alinear: el minuto 0 es el inicio", () => {
  const { t, v } = alinear(alarma(), "clientes");
  assert.deepEqual(t, [-420, -180, -60, 0, 30]);
  assert.equal(v[3], 0);
});

test("alinear: alarma sin clientes y parámetro snr no lanza y todo es null", () => {
  const { t, v } = alinear(alarma({ clientes: [] }), "snr");
  assert.equal(t.length, v.length);
  assert.ok(v.length > 0 && v.every((x) => x === null));
  assert.doesNotThrow(() => alinear({}, "snr"));
  assert.deepEqual(alinear({}, "clientes"), { t: [], v: [] });
  assert.deepEqual(alinear(null, "cpu"), { t: [], v: [] });
});

test("alinear: rssi y snr salen de la mediana de los clientes en línea", () => {
  const radio = (dl) => ({ ts: [T0 - 7 * HORA], dlRSSI: [dl], dlSNR: [30], ulSNR: [30], ulRSSI: [dl] });
  const cli = (mac, dl) => ({ mac, cambios: [[T0 - 7 * HORA, true, null]], radio: radio(dl) });
  const a = alarma({ clientes: [cli("A", -60), cli("B", -70), cli("C", -80)] });
  assert.equal(alinear(a, "rssi").v[0], -70);
  assert.equal(alinear(a, "snr").v[0], 30);
});

test("habitual: mediana en [inicio - 6 h, inicio), sin contar el inicio ni lo anterior a la ventana", () => {
  // clientes: -3 h = 10 y -1 h = 20 entran; -7 h (99) y el inicio (0) no.
  assert.equal(habitual(alarma(), "clientes"), 15);
  assert.equal(habitual(alarma(), "cpu"), 20);
  assert.equal(habitual(alarma({ ap: { ts: [T0], clientes: [0] } }), "clientes"), null);
  assert.equal(habitual({}, "clientes"), null);
  assert.equal(habitual(alarma({ clientes: [] }), "snr"), null);
});

test("relativo: porcentaje y diferencia", () => {
  assert.deepEqual(relativo([5, 5, 0], 5, "porcentaje"), [100, 100, 0]);
  assert.deepEqual(relativo([0, 2], 0, "porcentaje"), [null, null]);
  assert.deepEqual(relativo([1, 2], null, "porcentaje"), [null, null]);
  assert.deepEqual(relativo([1, 2], -3, "porcentaje"), [null, null]);
  assert.deepEqual(relativo([-60, -70], -60, "diferencia"), [0, -10]);
  assert.deepEqual(relativo([0, 4, null], 0, "diferencia"), [0, 4, null]);
  assert.deepEqual(relativo([1, 2], null, "diferencia"), [null, null]);
  assert.deepEqual(relativo([5, null, 10], 5, "porcentaje"), [100, null, 200]);
});

test("serieComparable: modo real, relativo y sin referencia", () => {
  const real = serieComparable(alarma(), "clientes", "real");
  assert.deepEqual(real.v, [99, 10, 20, 0, 12]);
  assert.equal(real.sinReferencia, false);
  const rel = serieComparable(alarma(), "clientes", "relativo");
  assert.deepEqual(rel.v.map((x) => Math.round(x)), [660, 67, 133, 0, 80]);
  assert.equal(rel.sinReferencia, false);
  const sin = serieComparable(alarma({ ap: { ts: [T0], clientes: [0] } }), "clientes", "relativo");
  assert.equal(sin.sinReferencia, true);
  assert.ok(sin.v.every((x) => x === null));
  const sinMed = serieComparable(alarma({ clientes: [] }), "snr", "relativo");
  assert.equal(sinMed.sinReferencia, true);
  // En valores reales importa la falta de datos, no la de referencia.
  assert.equal(serieComparable(alarma(), "cpu", "real").sinReferencia, false);
  assert.equal(serieComparable(alarma({ clientes: [] }), "snr", "real").sinReferencia, true);
});

test("unirParaGrafico: eje común sin inventar valores entre muestras de pasos distintos", () => {
  const a = { t: [0, 5, 10], v: [1, 2, 3] };
  const b = { t: [0, 2, 4, 6], v: [10, 20, 30, 40] };
  const filas = unirParaGrafico([a, b]);
  assert.deepEqual(filas.map((f) => f.t), [0, 2, 4, 5, 6, 10]);
  assert.deepEqual(filas.map((f) => f.s0), [1, null, null, 2, null, 3]);
  assert.deepEqual(filas.map((f) => f.s1), [10, 20, 30, null, 40, null]);
});

test("unirParaGrafico: un hueco real sigue siendo null y una serie vacía no rompe", () => {
  const filas = unirParaGrafico([{ t: [0, 1, 2], v: [1, null, 3] }, { t: [], v: [] }]);
  assert.deepEqual(filas.map((f) => f.s0), [1, null, 3]);
  assert.ok(filas.every((f) => f.s1 === null));
  assert.deepEqual(unirParaGrafico([]), []);
});

test("unirParaGrafico: con escalón, el valor de una muestra se mantiene solo dentro de su período", () => {
  const a = { t: [0, 5, 30], v: [1, 2, 3], escalon: 5 };
  const b = { t: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 30], v: Array(17).fill(0) };
  const por = Object.fromEntries(unirParaGrafico([a, b]).map((f) => [f.t, f.s0]));
  assert.equal(por[3], 1);
  assert.equal(por[9], 2);
  assert.equal(por[10], null); // pasó el período de la muestra de 5: sin dato, no se estira
  assert.equal(por[30], 3);
});

test("unirParaGrafico: un hueco real (null) dentro del escalón no se rellena", () => {
  const a = { t: [0, 5], v: [1, null], escalon: 5 };
  const b = { t: [0, 1, 2, 3, 4, 5, 6, 7], v: Array(8).fill(0) };
  const por = Object.fromEntries(unirParaGrafico([a, b]).map((f) => [f.t, f.s0]));
  assert.equal(por[4], 1);
  assert.equal(por[6], null);
  assert.equal(por[7], null);
});

test("reducir: promedia por intervalo, conserva el hueco y limita los puntos", () => {
  const t = Array.from({ length: 2000 }, (_, i) => -360 + i * 0.5);
  const v = t.map((x) => (x >= 100 && x < 110 ? null : 1));
  const r = reducir({ t, v }, { desde: -360, hasta: 640 });
  assert.ok(r.t.length <= MAX_PUNTOS + 2, String(r.t.length));
  assert.ok(r.v.some((x) => x === null));
  assert.ok(r.v.every((x) => x === null || x === 1));
  assert.deepEqual(reducir({ t: [0.2, 0.7], v: [2, 4] }, { desde: -360, hasta: 60 }), { t: [0], v: [3] });
});

test("reducir: recorta lo que queda fuera del eje y conserva el escalón", () => {
  const r = reducir({ t: [-500, 0, 400], v: [1, 2, 3], escalon: 5 }, { desde: -360, hasta: 60 });
  assert.deepEqual(r.t, [0]);
  assert.equal(r.escalon, 5);
});

test("ejeComparar: de -6 h a +1 h después de la recuperación más larga", () => {
  const corta = alarma({ finTs: T0 + 30 * MIN });
  const larga = alarma({ finTs: T0 + 200 * MIN, hasta: T0 + 300 * MIN });
  assert.deepEqual(ejeComparar([corta]), { desde: -360, hasta: 90 });
  assert.deepEqual(ejeComparar([corta, larga]), { desde: -360, hasta: 260 });
  assert.deepEqual(ejeComparar([]), { desde: -360, hasta: 60 });
});

test("marcasDiscretas: cambios de rfFreq y rebCnt con su minuto relativo", () => {
  const m = marcasDiscretas(alarma());
  assert.deepEqual(m.map((x) => [x.campo, x.t, x.antes, x.despues]), [["rfFreq", -60, 5180, 5200], ["rebCnt", 0, 1, 2]]);
  assert.deepEqual(marcasDiscretas({}), []);
});

test("colorAlarma: 8 colores distintos y fijos; el noveno repite", () => {
  const colores = Array.from({ length: 8 }, (_, i) => colorAlarma(i));
  assert.equal(new Set(colores).size, 8);
  assert.equal(colorAlarma(8), colorAlarma(0));
  assert.equal(colorAlarma(0), "var(--color-alarma-1)");
});

test("tema.css define los 8 colores de alarma", () => {
  const css = readFileSync(new URL("../tema.css", import.meta.url), "utf8");
  for (let i = 1; i <= 8; i++) assert.match(css, new RegExp(`--color-alarma-${i}:\\s*#[0-9A-Fa-f]{6}`));
});

test("vistaParametro: una alarma sin referencia no se dibuja y no corre las columnas de las demás", () => {
  const sin = alarma({ id: "b", ap: { ts: [T0], clientes: [0] } });
  const vista = vistaParametro([sin, alarma()], "clientes", "relativo", { desde: -360, hasta: 90 });
  assert.deepEqual(vista.series, [{ sinReferencia: true, dibujada: false }, { sinReferencia: false, dibujada: true }]);
  assert.ok(vista.filas.length > 0 && vista.filas.every((f) => f.s0 === null));
  assert.ok(vista.filas.some((f) => f.s1 !== null));
  assert.equal(vista.unidad, "% de lo habitual");
  assert.equal(vistaParametro([alarma()], "cpu", "real", { desde: -360, hasta: 90 }).unidad, "%");
  assert.equal(vistaParametro([alarma()], "cpu", "relativo", { desde: -360, hasta: 90 }).unidad, "% de lo habitual");
  assert.equal(vistaParametro([alarma()], "retransDl", "relativo", { desde: -360, hasta: 90 }).unidad, "Δ pts");
  assert.equal(vistaParametro([alarma()], "dlTPut", "real", { desde: -360, hasta: 90 }).unidad, "Mb/s");
});

test("reducir: un tramo sin muestras (más de 3 períodos) queda como null, no como línea unida", () => {
  const r = reducir({ t: [0, 5, 10, 60, 65], v: [1, 1, 1, 2, 2], escalon: 5, periodo: 5 }, { desde: -360, hasta: 90 });
  const i = r.t.indexOf(15);
  assert.ok(i >= 0, "falta el null de corte");
  assert.equal(r.v[i], null);
  assert.deepEqual(r.t.filter((x) => x > 15 && x < 60), []);
  // un salto normal (un período) no se corta
  const ok = reducir({ t: [0, 5, 10], v: [1, 1, 1], escalon: 5, periodo: 5 }, { desde: -360, hasta: 90 });
  assert.deepEqual(ok.v, [1, 1, 1]);
});

test("vistaParametro: durante un corte de muestras la curva de una sola alarma queda null (no se mantiene)", () => {
  const ts = [T0 - 200 * MIN, T0 - 195 * MIN, T0 - 60 * MIN, T0 - 55 * MIN];
  const a = alarma({ metricas: { ts, cpu: [10, 11, 12, 13] } });
  const vista = vistaParametro([a], "cpu", "real", { desde: -360, hasta: 90 });
  const por = Object.fromEntries(vista.filas.map((f) => [f.t, f.s0]));
  assert.equal(por[-200], 10);
  assert.equal(por[-195], 11);
  assert.equal(por[-190], null);
  assert.ok(vista.filas.filter((f) => f.t > -190 && f.t < -60).every((f) => f.s0 === null));
  assert.equal(por[-60], 12);
});

test("idsPorPedir: pide lo que falta, no repite lo que está en vuelo y vuelve a pedir lo que quedó en error", () => {
  const estado = { a: { estado: "lista" }, b: { estado: "no_encontrada" }, c: { estado: "error" }, d: { estado: "cargando" } };
  assert.deepEqual(idsPorPedir(["a", "b", "c", "d", "e"], estado, new Set(["d"])), ["c", "e"]);
  // "cargando" sin pedido en vuelo (se cortó): se vuelve a pedir, no se queda colgado
  assert.deepEqual(idsPorPedir(["d"], estado, new Set()), ["d"]);
  assert.deepEqual(idsPorPedir([], {}, new Set()), []);
});

test("asignarLugares: quitar una no cambia el color de las demás y la nueva toma el lugar libre", () => {
  const uno = asignarLugares(null, ["a", "b", "c"]);
  assert.deepEqual(uno, { a: 0, b: 1, c: 2 });
  const dos = asignarLugares(uno, ["b", "c"]);
  assert.deepEqual(dos, { b: 1, c: 2 });
  assert.deepEqual(asignarLugares(dos, ["b", "c", "d", "e"]), { b: 1, c: 2, d: 0, e: 3 });
  assert.equal(asignarLugares(dos, ["b", "c"]), dos);
});
test("candidatas: los AP de una torre van sueltos y lo que no tiene evento se omite", () => {
  const filas = [
    { alcance: "ap", nombre: "A1", torre: "T", eventoIds: ["a|1"], inicioTs: 1, estado: "cerrado" },
    { alcance: "torre", nombre: "T2", eventoIds: ["b|1", "c|1"], inicioTs: 2, estado: "abierto", aps: [{ eventoId: "b|1", nombre: "B1" }, { mac: "x" }, { eventoId: "c|1", mac: "CC" }] },
    { alcance: "ap", nombre: "sin evento", eventoIds: [] },
  ];
  assert.deepEqual(candidatas(filas).map((c) => [c.id, c.nombre, c.torre]), [["a|1", "A1", "T"], ["b|1", "B1", "T2"], ["c|1", "CC", "T2"]]);
  assert.deepEqual(candidatas(undefined), []);
});
