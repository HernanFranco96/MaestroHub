import { describe, it, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import express from "express";
import mongoose from "mongoose";
import { conectarMongoPrueba } from "./conectarMongo.js";
import { armarReporte, banderasReporte, compararConControl, elegirPares, fisherBilateral, horaLocal, vectoresDeCasos } from "../src/reportes/coincidencias.js";
import { armarEvidencia } from "../src/comparador/evidencia.js";

const motivoSalto = await conectarMongoPrueba();
const L = motivoSalto ? null : await import("../src/repos/lecturas.js");
const E = motivoSalto ? null : await import("../src/repos/eventos.js");
const { crearRutaReportes } = motivoSalto ? {} : await import("../src/rutas/reportes.js");

const S = 30000, MIN = 60000, H = 3600000, DIA = 86400000;
const NOW = Math.floor(Date.now() / S) * S;
const M = (n) => `AA:00:00:00:00:${String(n).padStart(2, "0")}`;
const db = () => mongoose.connection.db;

// n casos de los cuales `activos` tienen la condición activa.
const vectores = (n, activos, condicion = "cpu_fuera") => Array.from({ length: n }, (_, i) => [{ condicion, activa: i < activos }]);
const cond = (r, c = "cpu_fuera") => r.find((x) => x.condicion === c);

describe("fisherBilateral", () => {
  it("valores conocidos", () => {
    assert.ok(Math.abs(fisherBilateral(12, 8, 20, 80) - 0.000577) < 1e-5);
    assert.ok(Math.abs(fisherBilateral(6, 4, 20, 30) - 0.305) < 1e-3);
    assert.ok(Math.abs(fisherBilateral(7, 3, 10, 40) - 0.00349) < 1e-4);
    assert.equal(fisherBilateral(0, 0, 0, 0), 1);
    assert.equal(fisherBilateral(5, 5, 5, 5), 1);
  });
});

describe("compararConControl", () => {
  it("ejemplo_no_distingue: 60 % frente a 55 %", () => {
    const r = cond(compararConControl(vectores(20, 12), vectores(100, 55)));
    assert.deepEqual(r.enEventos, { n: 12, total: 20, pct: 60 });
    assert.deepEqual(r.enNormal, { n: 55, total: 100, pct: 55 });
    assert.equal(r.distingue, false);
    assert.equal(r.pocosCasos, false);
    assert.ok(r.p > 0.5);
  });

  it("distingue: 60 % frente a 20 %, con 20 casos y 100 controles", () => {
    const r = cond(compararConControl(vectores(20, 12), vectores(100, 20)));
    assert.equal(r.distingue, true);
    assert.equal(r.pocosCasos, false);
    assert.ok(r.p < 0.01);
  });

  it("20 puntos con 10 casos no alcanzan si Fisher no lo respalda; 7/10 frente a 10/50 si", () => {
    assert.equal(cond(compararConControl(vectores(10, 6), vectores(50, 20))).distingue, false, "6/10 contra 20/50: p cerca de 0,3");
    assert.equal(cond(compararConControl(vectores(10, 7), vectores(50, 10))).distingue, true);
  });

  it("limites exactos: 20 puntos con Fisher, 10 casos, 50 controles", () => {
    assert.equal(cond(compararConControl(vectores(100, 70), vectores(200, 100))).distingue, true, "justo 20 puntos");
    assert.equal(cond(compararConControl(vectores(100, 69), vectores(200, 100))).distingue, false, "19 puntos");
    assert.equal(cond(compararConControl(vectores(10, 10), vectores(50, 0))).distingue, true, "10 casos y 50 controles");
    assert.equal(cond(compararConControl(vectores(9, 9), vectores(50, 0))).distingue, false, "9 casos");
    assert.equal(cond(compararConControl(vectores(10, 10), vectores(49, 0))).distingue, false, "49 controles");
  });

  it("pocos_casos: 5 casos", () => {
    const r = cond(compararConControl(vectores(5, 5), vectores(100, 0)));
    assert.equal(r.pocosCasos, true);
    assert.equal(r.distingue, false, "con pocos casos nunca se afirma que distingue");
  });

  it("el denominador cuenta solo donde la condicion se evaluo", () => {
    const casos = [...vectores(10, 5), [], [{ condicion: "otra", activa: true }]];
    const r = cond(compararConControl(casos, vectores(60, 0)));
    assert.equal(r.enEventos.total, 10);
    assert.equal(cond(compararConControl(casos, []), "otra").enNormal.pct, null);
  });
});

// Evento de prueba con evidencia por mano: `activo` pone cpu_fuera.
const evEv = (mac, inicioTs, activo, o = {}) => ({
  _id: `${mac}|${inicioTs}`, mac, inicioTs,
  episodios: [{ inicioTs, evidencia: { valores: [{ campo: "cpu", estado: activo ? "fuera" : "normal" }], cambiosDiscretos: [], ultimosDiscretos: {} } }], ...o,
});

describe("C3: reportes con inicio incierto", () => {
  it("porHora_excluye_los_inciertos_pero_siguen_contando_como_eventos", () => {
    const hora = new Date(1700000000000);
    const r = armarReporte({
      eventos: [
        { _id: "a|1", mac: "a", inicioTs: hora.getTime(), episodios: [{}] },
        { _id: "b|1", mac: "b", inicioTs: hora.getTime(), inicioIncierto: true, episodios: [{}] },
      ],
      identidades: new Map(),
      controles: [],
    });
    assert.equal(r.eventos, 2);
    assert.equal(r.porHora.reduce((s, h) => s + h.eventos, 0), 1);
  });
  it("el_vector_de_un_incidente_no_sale_de_un_evento_incierto", () => {
    const evidencia = (cpu) => ({ valores: [{ campo: "cpu", estado: cpu }], cambiosDiscretos: [] });
    const v = vectoresDeCasos([
      { _id: "a|1", mac: "a", inicioTs: 100, inicioIncierto: true, incidenteId: "i", episodios: [{ inicioTs: 100, evidencia: evidencia("fuera") }] },
      { _id: "b|1", mac: "b", inicioTs: 900, incidenteId: "i", episodios: [{ inicioTs: 900, evidencia: evidencia("normal") }] },
    ]);
    assert.equal(v.length, 1);
    assert.equal(v[0].some((c) => c.condicion === "cpu_fuera" && c.activa), false);
  });
});

describe("casos", () => {
  it("C1: un incidente de 13 AP se representa con su primer evento y no infla la coincidencia", () => {
    // 10 % de los eventos con la condicion, repartidos: la union de 13 saldria casi siempre activa.
    const casos = [];
    for (let i = 0; i < 30; i++) {
      for (let j = 0; j < 13; j++) casos.push(evEv(M(j + 1), 1000 + i * 100000 + j, (i * 13 + j) % 10 === 0, { incidenteId: `torre|T|${i}` }));
    }
    const v = vectoresDeCasos(casos);
    assert.equal(v.length, 30);
    const r = cond(compararConControl(v, vectores(100, 10)));
    assert.equal(r.enEventos.total, 30);
    assert.equal(r.enEventos.n, 3, "solo el primer evento de cada incidente");
    assert.equal(r.distingue, false);
  });

  it("C1: el primer evento es el de menor inicioTs, y a igual inicio el de menor mac", () => {
    const e = [evEv(M(3), 5000, false, { incidenteId: "i" }), evEv(M(2), 4000, false, { incidenteId: "i" }), evEv(M(1), 4000, true, { incidenteId: "i" })];
    assert.equal(vectoresDeCasos(e)[0][0].activa, true, "M(1) gana el desempate");
    const f = [evEv(M(1), 6000, true, { incidenteId: "i" }), evEv(M(2), 4000, false, { incidenteId: "i" })];
    assert.equal(vectoresDeCasos(f)[0][0].activa, false);
  });
});

describe("banderasReporte (con armarEvidencia real)", () => {
  const T = 10_000_000_000;
  const muestra = (ts, extra = {}) => ({ lstUpd: ts, metricas: { cpu: 20, rfFreq: 5180, ...extra } });
  const ev = (previas, inicio = T) => armarEvidencia({ inicioTs: inicio, metricasPrevias: previas, bandas: {}, identidad: { firmware: "4.7" } });
  const por = (bs, c) => bs.find((b) => b.condicion === c);

  it("C2: cambio_X se evalua donde hay valor y es activa solo si hubo cambio", () => {
    const sin = banderasReporte(ev([muestra(T - 20 * MIN), muestra(T - 10 * MIN)]), T);
    assert.deepEqual(por(sin, "cambio_rfFreq"), { condicion: "cambio_rfFreq", activa: false });
    const con = banderasReporte(ev([muestra(T - 20 * MIN), muestra(T - 10 * MIN, { rfFreq: 5200 })]), T);
    assert.deepEqual(por(con, "cambio_rfFreq"), { condicion: "cambio_rfFreq", activa: true });
    assert.equal(por(sin, "cambio_chWidth"), undefined, "sin valor no se evalua");
  });

  it("C2: 4 cambios en 20 eventos dan 4 de 20, no 4 de 4", () => {
    const casos = Array.from({ length: 20 }, (_, i) => banderasReporte(ev([muestra(T - 20 * MIN), muestra(T - 10 * MIN, i < 4 ? { rfFreq: 5200 } : {})]), T));
    const controles = Array.from({ length: 60 }, () => banderasReporte(ev([muestra(T - 20 * MIN), muestra(T - 10 * MIN)]), T));
    const r = cond(compararConControl(casos, controles), "cambio_rfFreq");
    assert.deepEqual([r.enEventos.n, r.enEventos.total], [4, 20]);
    assert.deepEqual([r.enNormal.n, r.enNormal.total], [0, 60]);
  });

  it("I2: clientesOnline y nosta no se comparan (el evento se define por esa caida); firmware tampoco", () => {
    const banda = { mediana: 10, q1: 9, q3: 11, n: 50 };
    const e = armarEvidencia({
      inicioTs: T, bandas: { nosta: banda, clientesOnline: banda, cpu: { mediana: 20, q1: 19, q3: 21, n: 50 } }, identidad: { firmware: "4.7" },
      metricasPrevias: [
        { lstUpd: T - 2 * MIN, nosta: 0, clientesOnline: 0, metricas: { cpu: 90, firmware: "4.5" } },
        { lstUpd: T - MIN, nosta: 0, clientesOnline: 0, metricas: { cpu: 90, firmware: "4.6" } },
      ],
    });
    const nombres = banderasReporte(e, T).map((b) => b.condicion);
    assert.ok(nombres.includes("cpu_fuera"), "las demas siguen");
    for (const c of ["nosta_fuera", "clientesOnline_fuera", "cambio_firmware"]) assert.ok(!nombres.includes(c), c);
  });

  it("I3: solo cuentan los cambios desde 30 min antes del inicio, igual para casos y controles", () => {
    const viejo = ev([muestra(T - 3 * H), muestra(T - 2 * H, { rfFreq: 5200 }), muestra(T - 10 * MIN, { rfFreq: 5200 })]);
    assert.equal(por(banderasReporte(viejo, T), "cambio_rfFreq").activa, false, "cambio de hace 2 h");
    const reciente = ev([muestra(T - 3 * H), muestra(T - 40 * MIN), muestra(T - 29 * MIN, { rfFreq: 5200 })]);
    assert.equal(por(banderasReporte(reciente, T), "cambio_rfFreq").activa, true, "cambio de hace 29 min");
    const justo = ev([muestra(T - 3 * H), muestra(T - 30 * MIN, { rfFreq: 5200 })]);
    assert.equal(por(banderasReporte(justo, T), "cambio_rfFreq").activa, true, "justo 30 min");
  });
});

describe("control", () => {
  const eventos = [{ mac: M(1), inicioTs: NOW - 5 * DIA, finTs: NOW - 5 * DIA + 10 * MIN }, { mac: M(2), inicioTs: NOW - 3 * DIA, finTs: null }];
  const dentro = (ts, e, tope) => ts >= e.inicioTs - H && ts <= (e.finTs ?? tope) + H;

  it("control_repetible: misma semilla, mismos pares, sin evento en +-1 h", () => {
    const base = { eventos, vecinos: [], desde: NOW - 10 * DIA, hasta: NOW, torre: "T1" };
    const a = elegirPares(base);
    assert.deepEqual(a, elegirPares(base));
    assert.equal(a.length, 200);
    assert.notDeepEqual(a, elegirPares({ ...base, torre: "T2" }));
    for (const { mac, ts } of a) for (const e of eventos.filter((x) => x.mac === mac)) assert.ok(!dentro(ts, e, NOW));
  });

  it("I4: el AP se sortea entre los eventos (mas eventos, mas peso) y los vecinos tambien excluyen", () => {
    const muchos = [
      ...Array.from({ length: 9 }, (_, i) => ({ mac: M(1), inicioTs: NOW - 9 * DIA + i * 1000, finTs: NOW - 9 * DIA + i * 1000 + MIN })),
      { mac: M(2), inicioTs: NOW - 8 * DIA, finTs: NOW - 8 * DIA + MIN },
    ];
    const base = { eventos: muchos, desde: NOW - 10 * DIA, hasta: NOW, torre: null };
    const pares = elegirPares({ ...base, vecinos: [] });
    const deUno = pares.filter((p) => p.mac === M(1)).length / pares.length;
    assert.ok(deUno > 0.75 && deUno < 0.99, `proporcion ${deUno}`);
    // un evento iniciado antes de `desde` que sigue abierto ocupa todo el rango del AP 1
    const abierto = elegirPares({ ...base, vecinos: [{ mac: M(1), inicioTs: NOW - 12 * DIA, finTs: null }] });
    assert.ok(abierto.length > 0 && abierto.every((p) => p.mac === M(2)));
    // uno que termina dentro del rango excluye hasta 1 h despues de su fin
    const fin = NOW - 9.5 * DIA;
    const termina = elegirPares({ ...base, vecinos: [{ mac: M(1), inicioTs: NOW - 12 * DIA, finTs: fin }] });
    assert.equal(termina.filter((p) => p.mac === M(1) && p.ts <= fin + H).length, 0);
    assert.ok(pares.some((p) => p.mac === M(1) && p.ts <= fin + H), "sin el vecino, esos instantes si salian");
  });

  it("I6: un hasta futuro no cambia la secuencia: con tope menor salen los mismos pares que valen", () => {
    const base = { eventos, vecinos: [], desde: NOW - 10 * DIA, hasta: NOW + 20 * DIA, torre: null };
    const todos = elegirPares(base);
    const tope = NOW - 2 * DIA;
    const cortados = elegirPares({ ...base, tope });
    assert.deepEqual(cortados, elegirPares({ ...base, tope }));
    assert.ok(cortados.length > 0 && cortados.every((p) => p.ts <= tope));
    for (const p of todos.filter((x) => x.ts <= tope)) assert.ok(cortados.some((c) => c.mac === p.mac && c.ts === p.ts));
  });

  it("sin eventos no hay pares", () => {
    assert.deepEqual(elegirPares({ eventos: [], vecinos: [], desde: 0, hasta: DIA, torre: null }), []);
  });
});

it("sin_lookup en el reporte", () => {
  for (const f of ["src/reportes/coincidencias.js", "src/rutas/reportes.js"]) {
    assert.ok(!fs.readFileSync(new URL(`../${f}`, import.meta.url), "utf8").includes("$lookup"), f);
  }
});

it("I5: la evidencia congela el firmware del AP al abrir el evento", () => {
  assert.equal(armarEvidencia({ inicioTs: 1, metricasPrevias: [], identidad: { firmware: "4.7" } }).firmware, "4.7");
  assert.equal(armarEvidencia({ inicioTs: 1, metricasPrevias: [], identidad: {} }).firmware, null);
});

it("horaLocal usa Buenos Aires", () => {
  assert.equal(horaLocal(Date.parse("2026-11-05T03:00:00Z")), 0);
  assert.equal(horaLocal(Date.parse("2026-11-05T15:30:00Z")), 12);
});

const evidencia = (estadoCpu, extra = {}) => ({
  valores: [{ campo: "cpu", ultimo: 90, estado: estadoCpu, serie: [] }], cambiosDiscretos: [], clientes: [], parcial: true,
  ultimosDiscretos: { rfFreq: 5180, firmware: "4.7" }, ...extra,
});
const evento = (mac, inicioTs, o = {}) => ({
  _id: `${mac}|${inicioTs}`, mac, torre: "T1", nombreAp: `AP ${mac}`, clase: "clientes_en_linea", estado: "cerrado", cierre: "recuperado",
  inicioTs, finTs: inicioTs + 10 * MIN, referencia: 20, repeticiones: 1, fecha: new Date(inicioTs),
  episodios: [{ inicioTs, finTs: inicioTs + 10 * MIN, clase: "clientes_en_linea", evidencia: evidencia("fuera") }], ...o,
});
const metrica = (mac, lstUpd, cpu) => ({ mac, lstUpd, ts: lstUpd, fecha: new Date(lstUpd), metricas: { cpu }, nosta: 10, clientesOnline: 10 });

let servidor, base, tiempoMs;
let adelanto = 0; // cada prueba empieza con el caché vencido
async function levantar(over = {}) {
  const logger = { info() {}, warn() {}, error() {}, debug() {} };
  const app = express();
  app.use("/api", crearRutaReportes({ repos: { ...L, ...E, ...over }, ahora: () => NOW + adelanto, reloj: () => tiempoMs, logger }));
  const s = await new Promise((r) => { const x = app.listen(0, "127.0.0.1", () => r(x)); });
  return { s, base: `http://127.0.0.1:${s.address().port}/api` };
}
const get = (p) => fetch(base + p);
const rango = (dias = 30) => `desde=${NOW - dias * DIA}&hasta=${NOW}`;
const conServidor = async (over, fn) => {
  const { s, base: b } = await levantar(over);
  try { return await fn(b); } finally { await new Promise((r) => s.close(r)); }
};

describe("GET /reportes/coincidencias", { skip: motivoSalto }, () => {
  before(async () => {
    await E.asegurarIndicesEventos();
    ({ s: servidor, base } = await levantar());
  });
  beforeEach(async () => {
    for (const c of ["eventos", "metricas_ap", "aps"]) await db().collection(c).deleteMany({});
    tiempoMs = 0;
    adelanto += 11 * MIN;
  });
  after(async () => {
    await new Promise((r) => servidor.close(r));
    await mongoose.disconnect();
  });

  it("rango_excesivo_400 y validacion estricta", async () => {
    const r = await get(`/reportes/coincidencias?desde=${NOW - 91 * DIA}&hasta=${NOW}`);
    assert.equal(r.status, 400);
    assert.deepEqual(await r.json(), { error: "rango_excesivo" });
    assert.equal((await get(`/reportes/coincidencias?desde=${NOW}&hasta=${NOW - DIA}`)).status, 400);
    assert.equal((await get("/reportes/coincidencias?desde=abc")).status, 400);
    assert.equal((await get(`/reportes/coincidencias?${rango()}&otro=1`)).status, 400);
    assert.equal((await get(`/reportes/coincidencias?${rango()}&torre=A&torre=B`)).status, 400);
    assert.equal((await get(`/reportes/coincidencias?${rango(90)}`)).status, 200, "90 dias exactos es valido");
  });

  it("sin_eventos: responde vacio, sin error", async () => {
    const r = await get(`/reportes/coincidencias?${rango()}`);
    assert.equal(r.status, 200);
    const b = await r.json();
    assert.equal(b.casos, 0);
    assert.equal(b.episodios, 0);
    assert.deepEqual(b.condiciones, []);
    assert.deepEqual(b.apsMasAfectados, []);
    assert.equal(b.porHora.length, 24);
    assert.ok(b.porHora.every((h) => h.eventos === 0));
    assert.equal(b.control.n, 0);
    assert.equal((await get(`/reportes/coincidencias.csv?${rango()}`)).status, 200);
  });

  it("incidente_cuenta_una_vez: 13 AP en un incidente son 1 caso; episodios suma todos; notas", async () => {
    const t = NOW - 2 * DIA;
    const incidenteId = `torre|T1|${t}`;
    const dos = (mac, ini) => ({ episodios: [...evento(mac, ini).episodios, { inicioTs: ini + H, finTs: ini + H + MIN, clase: "clientes_en_linea" }] });
    const docs = Array.from({ length: 13 }, (_, i) => evento(M(i + 1), t + i * 1000, { incidenteId, ...(i < 3 ? dos(M(i + 1), t + i * 1000) : {}) }));
    docs.push(evento(M(20), t + 5 * H));
    await db().collection("eventos").insertMany(docs);
    const b = await (await get(`/reportes/coincidencias?${rango()}`)).json();
    assert.equal(b.casos, 2, "el incidente y el evento suelto");
    assert.equal(b.episodios, 13 + 3 + 1);
    assert.equal(b.porTorre[0].eventos, 14, "por torre se cuentan eventos");
    assert.equal(b.apsMasAfectados.length, 14);
    const c = b.condiciones.find((x) => x.condicion === "cpu_fuera");
    assert.equal(c.enEventos.total, 2, "denominador: casos, no eventos");
    assert.equal(c.pocosCasos, true);
    assert.equal(c.p, null, "sin períodos normales no hay p");
    assert.equal(b.porFrecuencia[0].clave, "5180");
    assert.ok(b.notas.normales.startsWith("Períodos normales: momentos sin evento de los mismos AP"));
    assert.ok(b.notas.conteos.includes("sin comparar con cuántos AP hay de cada tipo"));
    assert.ok(b.notas.circulares.includes("nosta"));
  });

  it("I5: firmware congelado en la evidencia; sin el, se rotula como firmware actual del AP", async () => {
    await db().collection("aps").insertMany([{ _id: M(1), nombre: "A", modelo: "F300", firmware: "4.9", torre: "T1" }, { _id: M(2), nombre: "B", modelo: "F300", firmware: "4.9", torre: "T1" }]);
    await db().collection("eventos").insertMany([
      evento(M(1), NOW - DIA, { episodios: [{ inicioTs: NOW - DIA, evidencia: evidencia("normal", { firmware: "4.5", ultimosDiscretos: {} }) }] }),
      evento(M(2), NOW - 2 * DIA, { episodios: [{ inicioTs: NOW - 2 * DIA, evidencia: evidencia("normal", { ultimosDiscretos: {} }) }] }),
    ]);
    const b = await (await get(`/reportes/coincidencias?${rango()}`)).json();
    assert.deepEqual(b.porFirmware.map((f) => f.clave).sort(), ["4.5", "4.9 (firmware actual del AP)"]);
  });

  it("compara con control: usa metricas previas y es repetible", async () => {
    const t0 = NOW - 10 * DIA;
    await db().collection("aps").insertMany([1, 2].map((n) => ({ _id: M(n), nombre: `AP ${n}`, modelo: "F300", firmware: "4.7", torre: "T1" })));
    const docs = [];
    for (let i = 0; i < 12; i++) docs.push(evento(M(1 + (i % 2)), t0 + i * 6 * H + i * MIN));
    await db().collection("eventos").insertMany(docs);
    const ms = [];
    for (const n of [1, 2]) for (let ts = NOW - 30 * DIA; ts <= NOW; ts += 15 * MIN) ms.push(metrica(M(n), ts, 20 + Math.floor(ts / MIN) % 3));
    await db().collection("metricas_ap").insertMany(ms);
    const a = await (await get(`/reportes/coincidencias?${rango()}`)).json();
    assert.ok(a.control.n > 0 && a.control.n <= 200);
    const c = a.condiciones.find((x) => x.condicion === "cpu_fuera");
    assert.equal(c.enEventos.pct, 100);
    assert.ok(c.enNormal.total > 0 && c.enNormal.pct < 10, `normal ${JSON.stringify(c.enNormal)}`);
    const b = await conServidor({}, async (b2) => (await fetch(`${b2}/reportes/coincidencias?${rango()}`)).json());
    assert.deepEqual(b.condiciones, a.condiciones);
    assert.equal(b.control.n, a.control.n);
  });

  it("cache: la misma consulta no recalcula y las simultaneas comparten", async () => {
    await db().collection("eventos").insertOne(evento(M(1), NOW - DIA));
    let llamadas = 0;
    await conServidor({ leerEventosReporte: (...a) => { llamadas++; return L.leerEventosReporte(...a); } }, async (b) => {
      const url = `${b}/reportes/coincidencias?${rango()}`;
      await Promise.all([fetch(url), fetch(url), fetch(url)]);
      await fetch(url);
      assert.equal(llamadas, 1);
      await fetch(`${b}/reportes/coincidencias?${rango()}&torre=T1`);
      assert.equal(llamadas, 2);
    });
  });

  it("un solo calculo a la vez: otra clave recibe 503 calculo_en_curso", async () => {
    await db().collection("eventos").insertOne(evento(M(1), NOW - DIA));
    let soltar;
    const puerta = new Promise((r) => { soltar = r; });
    await conServidor({ leerEventosReporte: async (...a) => { await puerta; return L.leerEventosReporte(...a); } }, async (b) => {
      const primera = fetch(`${b}/reportes/coincidencias?${rango()}`);
      await new Promise((r) => setTimeout(r, 100));
      const otra = await fetch(`${b}/reportes/coincidencias?${rango(10)}`);
      assert.equal(otra.status, 503);
      assert.deepEqual(await otra.json(), { error: "calculo_en_curso" });
      soltar();
      assert.equal((await primera).status, 200);
      assert.equal((await fetch(`${b}/reportes/coincidencias?${rango(10)}`)).status, 200, "libre de nuevo");
    });
  });

  it("presupuesto de tiempo del control: se corta y informa control.consultados", async () => {
    await db().collection("eventos").insertOne(evento(M(1), NOW - DIA));
    let n = 0;
    const b = await conServidor({
      leerMetricasAntes: async () => { tiempoMs += 5000; n++; return []; },
      leerMetricasFranja: async () => [],
    }, async (u) => (await fetch(`${u}/reportes/coincidencias?${rango()}`)).json());
    assert.ok(b.control.consultados < 200 && b.control.consultados === n, `consultados=${b.control.consultados} consultas=${n}`);
    assert.ok(b.control.consultados <= 8, "20 s de presupuesto con 5 s por par, en lotes");
    assert.equal(b.control.n, 0, "pares sin metricas no cuentan");
  });

  it("el presupuesto incluye la lectura de eventos", async () => {
    await db().collection("eventos").insertOne(evento(M(1), NOW - DIA));
    const b = await conServidor({ leerEventosReporte: async (...a) => { tiempoMs += 20000; return L.leerEventosReporte(...a); } },
      async (u) => (await fetch(`${u}/reportes/coincidencias?${rango()}`)).json());
    assert.equal(b.control.consultados, 0);
    assert.equal(b.casos, 1);
  });

  it("un par que falla se saltea y se informa control.fallidos; uno con metrica vieja se descarta", async () => {
    await db().collection("eventos").insertOne(evento(M(1), NOW - DIA));
    const fallan = await conServidor({ leerMetricasAntes: async () => { throw new Error("tiempo"); }, leerMetricasFranja: async () => [] },
      async (u) => { const r = await fetch(`${u}/reportes/coincidencias?${rango()}`); return { status: r.status, b: await r.json() }; });
    assert.equal(fallan.status, 200);
    assert.ok(fallan.b.control.fallidos > 0 && fallan.b.control.fallidos === fallan.b.control.consultados);
    assert.equal(fallan.b.control.n, 0);
    adelanto += 11 * MIN;
    const viejas = await conServidor({ leerMetricasAntes: async (mac, ts) => [{ lstUpd: ts - 31 * MIN, metricas: { cpu: 1 } }], leerMetricasFranja: async () => [] },
      async (u) => (await fetch(`${u}/reportes/coincidencias?${rango()}`)).json());
    assert.equal(viejas.control.n, 0);
    assert.ok(viejas.control.descartados > 0);
  });

  it("csv: BOM, neutraliza formulas, secciones y contexto", async () => {
    await db().collection("eventos").insertOne(evento(M(1), NOW - DIA, { torre: "=cmd", nombreAp: "+AP" }));
    const r = await get(`/reportes/coincidencias.csv?${rango()}`);
    assert.match(r.headers.get("content-type"), /text\/csv/);
    const bytes = Buffer.from(await r.clone().arrayBuffer());
    assert.deepEqual([...bytes.subarray(0, 3)], [0xef, 0xbb, 0xbf], "UTF-8 con BOM");
    const t = `﻿${await r.text()}`;
    assert.match(t, /^﻿seccion,/);
    assert.match(t, /porTorre,'=cmd,/);
    assert.match(t, /apsMasAfectados,/);
    assert.match(t, /'\+AP/);
    assert.match(t, /contexto,aviso,Coincidencia no significa causa\./);
    assert.match(t, /contexto,rango,/);
    assert.match(t, /contexto,pedidos,/);
    assert.match(t, /contexto,truncado,/);
    assert.match(t, /contexto,periodos_normales,"?Períodos normales: momentos sin evento/);
  });
});

describe("GET /reportes/resumen", { skip: motivoSalto }, () => {
  let llamadas, servidor2, base2;
  const falso = { async resumenPeriodo(a) { llamadas.push(a); return { desde: a.desde, hasta: a.hasta, totales: { alarmas: 0 } }; } };
  before(async () => { ({ s: servidor2, base: base2 } = await levantar(falso)); });
  after(async () => { await new Promise((r) => servidor2.close(r)); });
  beforeEach(() => { llamadas = []; });
  const pedir = (p) => fetch(base2 + p);

  it("valida el rango como coincidencias (90 días máximo, parámetros estrictos)", async () => {
    const r = await pedir(`/reportes/resumen?desde=${NOW - 91 * DIA}&hasta=${NOW}`);
    assert.equal(r.status, 400);
    assert.deepEqual(await r.json(), { error: "rango_excesivo" });
    assert.equal((await pedir(`/reportes/resumen?desde=${NOW}&hasta=${NOW - DIA}`)).status, 400);
    assert.equal((await pedir(`/reportes/resumen?${rango()}&otro=1`)).status, 400);
    assert.equal((await pedir(`/reportes/resumen?${rango()}&red=A&red=B`)).status, 400);
    assert.equal((await pedir(`/reportes/resumen?${rango(90)}`)).status, 200);
  });

  it("pasa desde, hasta, red y la lista negra al repo", async () => {
    const r = await pedir(`/reportes/resumen?${rango(7)}&red=Esquel`);
    assert.equal(r.status, 200);
    assert.deepEqual(await r.json(), { desde: NOW - 7 * DIA, hasta: NOW, totales: { alarmas: 0 } });
    assert.equal(llamadas[0].desde, NOW - 7 * DIA);
    assert.equal(llamadas[0].red, "Esquel");
    assert.ok(llamadas[0].excluidos instanceof Set);
  });

  it("sin red pide todas (red null)", async () => {
    await pedir(`/reportes/resumen?${rango(1)}`);
    assert.equal(llamadas[0].red, null);
  });
});
