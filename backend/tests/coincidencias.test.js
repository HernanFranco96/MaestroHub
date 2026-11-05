import { describe, it, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import express from "express";
import mongoose from "mongoose";
import { conectarMongoPrueba } from "./conectarMongo.js";
import { compararConControl, elegirPares, horaLocal } from "../src/reportes/coincidencias.js";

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

describe("compararConControl", () => {
  it("ejemplo_no_distingue: 60 % frente a 55 %", () => {
    const r = cond(compararConControl(vectores(20, 12), vectores(100, 55)));
    assert.deepEqual(r.enEventos, { n: 12, total: 20, pct: 60 });
    assert.deepEqual(r.enNormal, { n: 55, total: 100, pct: 55 });
    assert.equal(r.distingue, false);
    assert.equal(r.pocosCasos, false);
  });

  it("distingue: 60 % frente a 20 %, con 20 casos", () => {
    const r = cond(compararConControl(vectores(20, 12), vectores(100, 20)));
    assert.equal(r.distingue, true);
    assert.equal(r.pocosCasos, false);
  });

  it("limites exactos cuentan: 20 puntos, 10 casos, 50 controles", () => {
    assert.equal(cond(compararConControl(vectores(10, 6), vectores(50, 20))).distingue, true);
    assert.equal(cond(compararConControl(vectores(10, 6), vectores(50, 21))).distingue, false, "19 puntos no distingue");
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

describe("control", () => {
  it("control_repetible: misma semilla, mismos pares, sin evento en +-1 h", () => {
    const eventos = [{ mac: M(1), inicioTs: NOW - 5 * DIA, finTs: NOW - 5 * DIA + 10 * MIN }, { mac: M(2), inicioTs: NOW - 3 * DIA, finTs: null }];
    const a = elegirPares({ eventos, desde: NOW - 10 * DIA, hasta: NOW, torre: "T1" });
    const b = elegirPares({ eventos, desde: NOW - 10 * DIA, hasta: NOW, torre: "T1" });
    assert.deepEqual(a, b);
    assert.equal(a.length, 200);
    const otra = elegirPares({ eventos, desde: NOW - 10 * DIA, hasta: NOW, torre: "T2" });
    assert.notDeepEqual(a, otra);
    for (const { mac, ts } of a) {
      for (const e of eventos.filter((x) => x.mac === mac)) {
        assert.ok(ts < e.inicioTs - H || ts > (e.finTs ?? NOW) + H, "fuera de la franja del evento");
      }
    }
  });
  it("sin eventos no hay pares", () => {
    assert.deepEqual(elegirPares({ eventos: [], desde: 0, hasta: DIA, torre: null }), []);
  });
});

it("sin_lookup en el reporte", () => {
  for (const f of ["src/reportes/coincidencias.js", "src/rutas/reportes.js"]) {
    assert.ok(!fs.readFileSync(new URL(`../${f}`, import.meta.url), "utf8").includes("$lookup"), f);
  }
});

it("horaLocal usa Buenos Aires", () => {
  assert.equal(horaLocal(Date.parse("2026-11-05T03:00:00Z")), 0);
  assert.equal(horaLocal(Date.parse("2026-11-05T15:30:00Z")), 12);
});

const evidencia = (estadoCpu) => ({
  valores: [{ campo: "cpu", ultimo: 90, estado: estadoCpu, serie: [] }], cambiosDiscretos: [], clientes: [], parcial: true,
  ultimosDiscretos: { rfFreq: 5180, firmware: "4.7" },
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
    const csv = await get(`/reportes/coincidencias.csv?${rango()}`);
    assert.equal(csv.status, 200);
  });

  it("incidente_cuenta_una_vez: 13 AP en un incidente son 1 caso; episodios suma todos", async () => {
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
    assert.equal(b.apsMasAfectados[0].nombre.startsWith("AP "), true);
    const c = b.condiciones.find((x) => x.condicion === "cpu_fuera");
    assert.equal(c.enEventos.total, 2, "denominador: casos, no eventos");
    assert.equal(c.enEventos.n, 2);
    assert.equal(c.pocosCasos, true);
    assert.equal(b.porFrecuencia[0].clave, "5180");
    assert.equal(b.porFirmware[0].clave, "4.7");
  });

  it("compara con control: usa metricas previas y es repetible", async () => {
    const t0 = NOW - 10 * DIA;
    await db().collection("aps").insertMany([1, 2].map((n) => ({ _id: M(n), nombre: `AP ${n}`, modelo: "F300", firmware: "4.7", torre: "T1" })));
    const docs = [];
    for (let i = 0; i < 12; i++) docs.push(evento(M(1 + (i % 2)), t0 + i * 6 * H + i * MIN));
    await db().collection("eventos").insertMany(docs);
    // 30 dias de metricas cada 15 min con cpu estable (la banda pide 20 muestras): el control no debe salir "fuera".
    const ms = [];
    for (const n of [1, 2]) for (let ts = NOW - 30 * DIA; ts <= NOW; ts += 15 * MIN) ms.push(metrica(M(n), ts, 20 + Math.floor(ts / MIN) % 3));
    await db().collection("metricas_ap").insertMany(ms);
    const a = await (await get(`/reportes/coincidencias?${rango()}`)).json();
    assert.ok(a.control.n > 0 && a.control.n <= 200);
    const c = a.condiciones.find((x) => x.condicion === "cpu_fuera");
    assert.equal(c.enEventos.pct, 100);
    assert.ok(c.enNormal.total > 0 && c.enNormal.pct < 10, `normal ${JSON.stringify(c.enNormal)}`);
    const { s: s2, base: base2 } = await levantar();
    const b = await (await fetch(`${base2}/reportes/coincidencias?${rango()}`)).json();
    await new Promise((r) => s2.close(r));
    assert.deepEqual(b.condiciones, a.condiciones);
    assert.equal(b.control.n, a.control.n);
  });

  it("cache: la misma consulta no recalcula y las simultaneas comparten", async () => {
    await db().collection("eventos").insertOne(evento(M(1), NOW - DIA));
    let llamadas = 0;
    const { s: s2, base: base2 } = await levantar({ leerEventosReporte: (...a) => { llamadas++; return L.leerEventosReporte(...a); } });
    const url = `${base2}/reportes/coincidencias?${rango()}`;
    await Promise.all([fetch(url), fetch(url), fetch(url)]);
    await fetch(url);
    assert.equal(llamadas, 1);
    await fetch(`${base2}/reportes/coincidencias?${rango()}&torre=T1`);
    assert.equal(llamadas, 2);
    await new Promise((r) => s2.close(r));
  });

  it("presupuesto de tiempo del control: se corta y informa control.n", async () => {
    await db().collection("eventos").insertOne(evento(M(1), NOW - DIA));
    let n = 0;
    const { s: s2, base: base2 } = await levantar({
      leerMetricasAntes: async () => { tiempoMs += 5000; n++; return []; },
      leerMetricasFranja: async () => [],
    });
    const b = await (await fetch(`${base2}/reportes/coincidencias?${rango()}`)).json();
    await new Promise((r) => s2.close(r));
    assert.ok(b.control.n < 200 && b.control.n === n, `n=${b.control.n} consultas=${n}`);
    assert.ok(b.control.n <= 8, "20 s de presupuesto con 5 s por par, en lotes");
  });

  it("csv: BOM, neutraliza formulas y secciones", async () => {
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
  });
});
