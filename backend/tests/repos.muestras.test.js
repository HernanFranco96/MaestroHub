import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { conectarMongoPrueba } from "./conectarMongo.js";

const motivoSalto = await conectarMongoPrueba();

const R = motivoSalto ? null : await import("../src/repos/muestras.js");
const L = motivoSalto ? null : await import("../src/repos/lecturas.js");
const db = () => mongoose.connection.db;
const HORA = 3600000;
const base = Math.floor(Date.now() / HORA) * HORA - 3 * HORA; // inicio de hora UTC, pasado reciente
const ap = (mac, o = {}) => ({
  mac, torre: "T", red: "R", modelo: "m", enLinea: true, clientesOnline: 10, clientesOffline: 1,
  nosta: 0, lstUpd: 1000, motivoCaida: null, motivoReinicio: null, metricas: { cpu: 5 }, ...o,
});

describe("repos/muestras", { skip: motivoSalto }, () => {
  before(async () => {
    await db().dropDatabase();
    await R.asegurarIndices();
  });
  after(async () => { await mongoose.disconnect(); });

  it("estado_mismo_doc_por_hora: 120 muestras -> 1 documento", async () => {
    for (let i = 0; i < 120; i++) await R.guardarEstados(base + i * 30000, [ap("AA", { clientesOnline: i })]);
    const docs = await db().collection("estado_ap").find({ _id: /^AA\|/ }).toArray();
    assert.equal(docs.length, 1);
    assert.equal(docs[0].m.length, 120);
    assert.equal(docs[0]._id, `AA|${new Date(base).toISOString()}`);
    assert.ok(docs[0].fecha instanceof Date);
  });

  it("estado: mismo ts dos veces no duplica; clientes null se guarda", async () => {
    const ts = base + 5000;
    await R.guardarEstados(ts, [ap("BB", { clientesOnline: null })]);
    await R.guardarEstados(ts, [ap("BB", { clientesOnline: null })]);
    const d = await db().collection("estado_ap").findOne({ _id: /^BB\|/ });
    assert.equal(d.m.length, 1);
    assert.equal(d.m[0].clientes, null);
    assert.equal(d.m[0].offline, 1);
    assert.equal(d.m[0].enLinea, true);
    assert.equal(d.m[0].hueco, false);
  });

  it("lee_estados_cruzando_hora: ascendente, ts >= dado, agrupado por MAC", async () => {
    const t0 = base + 2 * HORA - 60000; // 1 min antes del cambio de hora
    for (let i = 0; i < 6; i++) {
      await R.guardarEstados(t0 + i * 30000, [ap("CC", { clientesOnline: i }), ap("DD", { clientesOnline: 100 + i })]);
    }
    const r = await R.leerEstadosDesde(t0 + 30000);
    assert.ok(r instanceof Map);
    const cc = r.get("CC");
    assert.deepEqual(cc.map((x) => x.clientes), [1, 2, 3, 4, 5]);
    assert.ok(cc.every((x, i) => i === 0 || x.ts > cc[i - 1].ts));
    assert.equal(r.get("DD").length, 5);
    assert.deepEqual(Object.keys(cc[0]).sort(), ["clientes", "enLinea", "hueco", "lstUpd", "nosta", "offline", "ts"]);
    assert.equal(r.has("AA"), false); // AA esta antes de t0
  });

  it("metrica_no_duplica_lstupd y metrica_nueva_devuelve_mac", async () => {
    const sm = new Map([["EE", { rssiMed: -60 }]]);
    const n1 = await R.guardarMetricasNuevas([ap("EE", { lstUpd: 1 }), ap("FF", { lstUpd: 1 })], sm);
    assert.deepEqual(n1.sort(), ["EE", "FF"]);
    const n2 = await R.guardarMetricasNuevas([ap("EE", { lstUpd: 1 }), ap("FF", { lstUpd: 2 })], sm);
    assert.deepEqual(n2, ["FF"]);
    assert.equal(await db().collection("metricas_ap").countDocuments({ mac: "EE" }), 1);
    assert.equal(await db().collection("metricas_ap").countDocuments({ mac: "FF" }), 2);
    const d = await db().collection("metricas_ap").findOne({ mac: "EE" });
    assert.deepEqual(d.agregadosSm, { rssiMed: -60 });
    assert.ok(d.fecha instanceof Date);
    assert.equal(d.clientesOnline, 10);
  });

  it("metrica: lstUpd null o no numerico no guarda ni lanza; duplicado en el mismo lote", async () => {
    const n = await R.guardarMetricasNuevas(
      [ap("GG", { lstUpd: null }), ap("GG", { lstUpd: "x" }), ap("GG", { lstUpd: NaN }), ap("HH", { lstUpd: 7 }), ap("HH", { lstUpd: 7 })],
      {},
    );
    assert.deepEqual(n, ["HH"]);
    assert.equal(await db().collection("metricas_ap").countDocuments({ mac: "GG" }), 0);
    assert.deepEqual(await R.guardarMetricasNuevas([], {}), []);
  });

  it("leerUltimasMetricas: n mas recientes, descendente", async () => {
    for (const l of [10, 30, 20, 40]) await R.guardarMetricasNuevas([ap("II", { lstUpd: l })], {});
    const r = await R.leerUltimasMetricas("II", 3);
    assert.deepEqual(r.map((x) => x.lstUpd), [40, 30, 20]);
    assert.deepEqual(await R.leerUltimasMetricas("nadie", 3), []);
  });

  it("transiciones: guarda, tolera reintento, fecha Date", async () => {
    const t = { ts: base, smMac: "S1", apMac: "AA", de: true, a: false, motivo: 5, dnTime: 12 };
    await R.guardarTransiciones([t, { ...t, smMac: "S2", de: null }]);
    await R.guardarTransiciones([t]);
    await R.guardarTransiciones([]);
    const docs = await db().collection("transiciones_sm").find().toArray();
    assert.equal(docs.length, 2);
    assert.ok(docs.every((d) => d.fecha instanceof Date));
  });

  it("identidades: upsert por MAC actualiza", async () => {
    await R.guardarIdentidades([{ mac: "AA", nombre: "uno", ip: "1.1.1.1", modelo: "m", firmware: "1", torre: "T", red: "R", serie: "s" }]);
    await R.guardarIdentidades([{ mac: "AA", nombre: "dos", ip: "1.1.1.1", modelo: "m", firmware: "2", torre: "T", red: "R", serie: "s" }]);
    await R.guardarIdentidades([]);
    const docs = await db().collection("aps").find().toArray();
    assert.equal(docs.length, 1);
    assert.equal(docs[0].nombre, "dos");
    assert.equal(docs[0].firmware, "2");
  });

  it("ronda: se guarda con fecha Date", async () => {
    await R.guardarRonda({ ts: base, ms: 1200, bytesRed: 5000, equipos: 300, error: null, hueco: false });
    const d = await db().collection("muestras_recolector").findOne({});
    assert.equal(d.equipos, 300);
    assert.ok(d.fecha instanceof Date);
  });

  it("ttl_existe: indices con expireAfterSeconds", async () => {
    const ttl = async (col) => (await db().collection(col).indexes()).find((i) => i.expireAfterSeconds !== undefined)?.expireAfterSeconds;
    assert.equal(await ttl("estado_ap"), 90 * 86400);
    assert.equal(await ttl("metricas_ap"), 90 * 86400);
    assert.equal(await ttl("muestras_recolector"), 30 * 86400);
    assert.equal(await ttl("transiciones_sm"), 365 * 86400);
    const idx = await db().collection("metricas_ap").indexes();
    assert.ok(idx.some((i) => i.unique && i.key.mac === 1 && i.key.lstUpd === 1));
  });

  it("leerUltimosEstados: toma la muestra de mayor ts aunque `m` no venga ordenada, sin huecos ni futuras", async () => {
    const ahora = base + 2 * HORA + 30 * 60000;
    const h = new Date(base + 2 * HORA);
    const m = (ts, o = {}) => ({ ts, clientes: ts % 1000, offline: 0, nosta: 0, enLinea: true, hueco: false, ...o });
    await db().collection("estado_ap").insertOne({
      _id: `UU|${h.toISOString()}`, mac: "uu", hora: h, fecha: h,
      // El último elemento NO es el de mayor ts; el de mayor ts válido es base+2H+10min.
      m: [m(base + 2 * HORA + 600000), m(base + 2 * HORA + 300000), m(base + 2 * HORA + 900000, { hueco: true }), m(ahora + 60000)],
    });
    const mapa = await L.leerUltimosEstados(ahora);
    assert.equal(mapa.get("UU").ts, base + 2 * HORA + 600000);
  });

  it("I4: marcarRondaHueco corrige la ronda ya guardada", async () => {
    await R.guardarRonda({ ts: 77, ms: 1, bytesRed: 1, equipos: 3, error: null, hueco: false });
    await R.marcarRondaHueco(77, "lista_corta: x");
    const d = await mongoose.connection.db.collection("muestras_recolector").findOne({ ts: 77 });
    assert.equal(d.hueco, true);
    assert.equal(d.error, "lista_corta: x");
  });
});
