// Lista negra (config.excluidos): un AP en la lista no aparece en ninguna lista ni cuenta en totales y reportes;
// por enlace directo se sigue viendo, marcado con listaNegra: true. Mongo de prueba.
import { describe, it, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import mongoose from "mongoose";
import { conectarMongoPrueba } from "./conectarMongo.js";

const motivoSalto = await conectarMongoPrueba();

const R = motivoSalto ? null : await import("../src/repos/muestras.js");
const E = motivoSalto ? null : await import("../src/repos/eventos.js");
const L = motivoSalto ? null : await import("../src/repos/lecturas.js");
const V = motivoSalto ? null : await import("../src/repos/vistas.js");
const A = motivoSalto ? null : await import("../src/repos/alarmas.js");
const C = motivoSalto ? null : await import("../src/repos/config.js");
const { crearRutaAhora } = motivoSalto ? {} : await import("../src/rutas/ahora.js");
const { crearRutaEventos } = motivoSalto ? {} : await import("../src/rutas/eventos.js");
const { crearRutaAlarmas } = motivoSalto ? {} : await import("../src/rutas/alarmas.js");
const { crearRutaAps } = motivoSalto ? {} : await import("../src/rutas/aps.js");
const { crearRutaReportes } = motivoSalto ? {} : await import("../src/rutas/reportes.js");
const { crearRutaConfig } = motivoSalto ? {} : await import("../src/rutas/config.js");
const { crearServicioConfig } = motivoSalto ? {} : await import("../src/config/servicioConfig.js");

const db = () => mongoose.connection.db;
const S = 30000, MIN = 60000, DIA = 86400000;
const NOW = Math.floor(Date.now() / S) * S;
const mudo = { info() {}, warn() {}, error() {}, debug() {} };
const NEGRO = "AA:00:00:00:00:01", OTRO = "AA:00:00:00:00:02";
const q = encodeURIComponent;

const identidad = (mac, nombre) => ({ _id: mac, nombre, ip: "10.0.0.1", modelo: "F300", firmware: "4.7", torre: "T1", red: "R", serie: "S", actualizado: new Date() });
const evento = (mac, inicioTs, o = {}) => ({
  _id: `${mac}|${inicioTs}`, mac, torre: "T1", nombreAp: `AP ${mac}`, clase: "clientes_en_linea", estado: "abierto",
  inicioTs, referencia: 20, repeticiones: 1, sinContactoProlongado: false, fecha: new Date(inicioTs),
  episodios: [{ inicioTs, finTs: null, clase: "clientes_en_linea", evidencia: { valores: [] } }], ...o,
});
const alarma = (mac, inicioTs, o = {}) => ({
  _id: `${mac}|${inicioTs}`, mac, nombre: `AP ${mac}`, torre: "T1", red: "R", clase: "clientes_en_linea", inicioTs, finTs: null,
  desde: inicioTs - 6 * 3600000, hasta: inicioTs + 24 * 3600000, cerrada: false,
  evento: { estado: "abierto", cierre: null, episodios: [], referencia: 20, incidenteId: null },
  resumen: { clientesAntes: 20, clientesMin: 5 }, ap: { ts: [inicioTs], clientes: [5] }, clientes: [], metricas: {}, transiciones: [],
  clasificacion: null, historialClasificacion: [], reconocidoPor: null, reconocidoTs: null, ...o,
});
const muestra = (mac, ts, clientes, o = {}) => ({
  _id: `${mac}|${ts}`, mac, hora: new Date(Math.floor(ts / 3600000) * 3600000), fecha: new Date(ts),
  m: [{ ts, clientes, offline: 0, nosta: clientes, enLinea: true, lstUpd: ts, hueco: false, ...o }],
});

let servidor, base, lista, falla;
const get = (p) => fetch(base + p);
const leerConfig = async () => {
  if (falla) throw new Error("sin conexión");
  return { excluidos: lista };
};

describe("lista negra", { skip: motivoSalto }, () => {
  before(async () => {
    await db().dropDatabase();
    await R.asegurarIndices();
    await E.asegurarIndicesEventos();
    await A.asegurarIndicesAlarmas();
    await C.asegurarIndicesConfig();
    const repos = { ...R, ...E, ...L, ...A, ...V };
    const colector = { estado: () => ({ ultimaRondaTs: NOW, ultimaExitosaTs: NOW, ultimoError: null, rondasHoy: 1, huecosHoy: 0, apsEnLinea: 0 }) };
    const servicio = crearServicioConfig({ repos: C, logger: mudo, ttlMs: 0 });
    const app = express();
    const rutaAhora = crearRutaAhora({ repos, colector, leerConfig, ahora: () => NOW, logger: mudo });
    app.use("/api", (req, _res, next) => { rutaAhora.invalidar(); next(); }); // cada pedido calcula de nuevo
    app.use("/api", rutaAhora);
    app.use("/api", crearRutaEventos({ repos, motor: { olvidarEvento() {} }, leerConfig, ahora: () => NOW, logger: mudo }));
    app.use("/api", crearRutaAlarmas({ repos, leerConfig, ahora: () => NOW, logger: mudo }));
    app.use("/api", crearRutaAps({ repos, leerConfig, ahora: () => NOW, logger: mudo }));
    app.use("/api", crearRutaReportes({ repos, leerConfig, ahora: () => NOW, logger: mudo }));
    app.use("/api", crearRutaConfig({ repos: C, servicio, logger: mudo }));
    servidor = await new Promise((r) => { const x = app.listen(0, "127.0.0.1", () => r(x)); });
    base = `http://127.0.0.1:${servidor.address().port}/api`;
  });
  after(async () => {
    await new Promise((r) => servidor.close(r));
    await mongoose.disconnect();
  });
  beforeEach(async () => {
    for (const c of ["eventos", "incidentes", "alarmas", "aps", "estado_ap", "config"]) await db().collection(c).deleteMany({});
    lista = [NEGRO];
    falla = false;
    await db().collection("aps").insertMany([identidad(NEGRO, "Negro"), identidad(OTRO, "Otro")]);
  });

  it("ahora: sin filas, alarmas ni totales del AP en lista negra", async () => {
    await db().collection("estado_ap").insertMany([muestra(NEGRO, NOW, 7), muestra(OTRO, NOW, 5)]);
    await db().collection("eventos").insertMany([
      evento(NEGRO, NOW - 10 * MIN), evento(OTRO, NOW - 5 * MIN),
      evento(NEGRO, NOW - 20 * MIN, { estado: "abierto", clase: "ap_sin_contacto", sinContactoProlongado: true }),
    ]);
    const b = await (await get("/ahora")).json();
    assert.deepEqual(b.grilla.filas.map((f) => f.mac), [OTRO]);
    assert.deepEqual(b.resumen, { aps: 1, apsEnLinea: 1, apsSinContacto: 0, clientes: 5 });
    assert.deepEqual(b.alarmas.map((a) => a.clave), [OTRO]);
    assert.deepEqual(b.sinContactoProlongado, []);
    // Sin lista, todo vuelve.
    lista = [];
    const t = await (await get("/ahora")).json();
    assert.equal(t.grilla.filas.length, 2);
    assert.equal(t.resumen.clientes, 12);
  });

  it("ahora: un incidente lista solo a sus AP fuera de la lista y desaparece si no le queda ninguno", async () => {
    await db().collection("eventos").insertMany([
      evento(NEGRO, NOW - 10 * MIN, { incidenteId: "torre|T1|1" }), evento(OTRO, NOW - 10 * MIN, { incidenteId: "torre|T1|1" }),
      evento(NEGRO, NOW - 9 * MIN, { mac: NEGRO, _id: `${NEGRO}|${NOW - 9 * MIN}`, incidenteId: "torre|T2|1", torre: "T2" }),
    ]);
    await db().collection("incidentes").insertMany([
      { _id: "torre|T1|1", alcance: "torre", clave: "T1", estado: "abierto", inicioTs: NOW - 10 * MIN, repeticiones: 1, eventoIds: [`${NEGRO}|${NOW - 10 * MIN}`, `${OTRO}|${NOW - 10 * MIN}`], fecha: new Date() },
      { _id: "torre|T2|1", alcance: "torre", clave: "T2", estado: "abierto", inicioTs: NOW - 9 * MIN, repeticiones: 1, eventoIds: [`${NEGRO}|${NOW - 9 * MIN}`], fecha: new Date() },
    ]);
    const b = await (await get("/ahora")).json();
    assert.deepEqual(b.alarmas.map((a) => [a.id, a.cantidadAps]), [["torre|T1|1", 1]]);
    assert.deepEqual(b.alarmas[0].eventoIds, [`${OTRO}|${NOW - 10 * MIN}`]);
  });

  it("ahora: si la configuración no se puede leer, responde error (no muestra todo sin decirlo)", async () => {
    falla = true;
    const r = await get("/ahora");
    assert.equal(r.status, 500);
    assert.deepEqual(await r.json(), { error: "error_interno" });
  });

  it("aps: no lista al AP en lista negra (la MAC guardada en minúsculas tampoco)", async () => {
    let b = await (await get("/aps")).json();
    assert.deepEqual(b.map((a) => a.mac), [OTRO]);
    await db().collection("aps").insertOne(identidad(NEGRO.toLowerCase(), "Negro en minúsculas"));
    b = await (await get("/aps")).json();
    assert.deepEqual(b.map((a) => a.mac), [OTRO]);
  });

  it("aps: error al leer la configuración da 500", async () => {
    falla = true;
    assert.equal((await get("/aps")).status, 500);
  });

  it("ap/:mac: se sigue viendo por enlace, con listaNegra true", async () => {
    let b = await (await get(`/ap/${q(NEGRO)}`)).json();
    assert.equal(b.identidad.nombre, "Negro");
    assert.equal(b.listaNegra, true);
    b = await (await get(`/ap/${q(OTRO)}`)).json();
    assert.equal(b.listaNegra, undefined);
  });

  it("alarmas: la lista y el total no cuentan las del AP en lista negra, aunque sean viejas", async () => {
    await db().collection("alarmas").insertMany([
      alarma(NEGRO, NOW - 10 * MIN), alarma(NEGRO, NOW - 40 * DIA, { cerrada: true }), alarma(OTRO, NOW - 5 * MIN),
    ]);
    let b = await (await get("/alarmas")).json();
    assert.equal(b.total, 1);
    assert.deepEqual(b.filas.map((f) => f.mac), [OTRO]);
    b = await (await get(`/alarmas?mac=${q(NEGRO)}`)).json();
    assert.equal(b.total, 0, "filtrar por su MAC tampoco lo trae");
    assert.deepEqual(b.filas, []);
    falla = true;
    assert.equal((await get("/alarmas")).status, 500);
  });

  it("alarmas/:id: se sigue viendo por enlace, con listaNegra true", async () => {
    await db().collection("alarmas").insertMany([alarma(NEGRO, NOW - 10 * MIN), alarma(OTRO, NOW - 5 * MIN)]);
    const b = await (await get(`/alarmas/${q(`${NEGRO}|${NOW - 10 * MIN}`)}`)).json();
    assert.equal(b.listaNegra, true);
    assert.equal(b.mac, NEGRO);
    assert.equal((await (await get(`/alarmas/${q(`${OTRO}|${NOW - 5 * MIN}`)}`)).json()).listaNegra, undefined);
  });

  it("eventos y eventos.csv: sin los del AP en lista negra", async () => {
    await db().collection("eventos").insertMany([evento(NEGRO, NOW - 10 * MIN), evento(OTRO, NOW - 5 * MIN)]);
    const b = await (await get("/eventos")).json();
    assert.deepEqual(b.eventos.map((e) => e.mac), [OTRO]);
    assert.equal(b.hayMas, false);
    const csv = await (await get("/eventos.csv")).text();
    assert.ok(csv.includes(OTRO));
    assert.ok(!csv.includes(NEGRO));
    assert.deepEqual((await (await get(`/eventos?mac=${q(NEGRO)}`)).json()).eventos, []);
    falla = true;
    assert.equal((await get("/eventos")).status, 500);
    assert.equal((await get("/eventos.csv")).status, 500);
  });

  it("eventos/:id: se sigue viendo por enlace, con listaNegra true", async () => {
    await db().collection("eventos").insertMany([evento(NEGRO, NOW - 10 * MIN), evento(OTRO, NOW - 5 * MIN)]);
    const b = await (await get(`/eventos/${q(`${NEGRO}|${NOW - 10 * MIN}`)}`)).json();
    assert.equal(b.listaNegra, true);
    assert.equal((await (await get(`/eventos/${q(`${OTRO}|${NOW - 5 * MIN}`)}`)).json()).listaNegra, undefined);
  });

  it("incidentes/:id: no lista a sus AP en lista negra", async () => {
    const ids = [`${NEGRO}|${NOW - 10 * MIN}`, `${OTRO}|${NOW - 10 * MIN}`];
    await db().collection("eventos").insertMany([evento(NEGRO, NOW - 10 * MIN, { incidenteId: "torre|T1|1" }), evento(OTRO, NOW - 10 * MIN, { incidenteId: "torre|T1|1" })]);
    await db().collection("incidentes").insertOne({ _id: "torre|T1|1", alcance: "torre", clave: "T1", estado: "abierto", inicioTs: NOW - 10 * MIN, repeticiones: 1, eventoIds: ids, fecha: new Date() });
    const b = await (await get(`/incidentes/${q("torre|T1|1")}`)).json();
    assert.deepEqual(b.eventos.map((e) => e.mac), [OTRO]);
    assert.deepEqual(b.eventoIds, [ids[1]]);
  });

  it("reportes de coincidencias y su CSV: el AP en lista negra no cuenta en ningún número", async () => {
    await db().collection("eventos").insertMany([
      evento(NEGRO, NOW - 2 * DIA), evento(NEGRO, NOW - 3 * DIA), evento(OTRO, NOW - DIA, { torre: "T9" }),
    ]);
    const desde = NOW - 10 * DIA, hasta = NOW - 1000;
    const b = await (await get(`/reportes/coincidencias?desde=${desde}&hasta=${hasta}`)).json();
    assert.equal(b.eventos, 1);
    assert.equal(b.casos, 1);
    assert.deepEqual(b.apsMasAfectados.map((a) => a.mac), [OTRO]);
    assert.deepEqual(b.porTorre, [{ clave: "T9", eventos: 1 }]);
    const csv = await (await get(`/reportes/coincidencias.csv?desde=${desde}&hasta=${hasta}`)).text();
    assert.ok(!csv.includes(NEGRO));
    // Sacarlo de la lista se ve enseguida, aunque el mismo rango esté guardado en caché.
    lista = [];
    const t = await (await get(`/reportes/coincidencias?desde=${desde}&hasta=${hasta}`)).json();
    assert.equal(t.eventos, 3);
  });

  it("config: devuelve el nombre de los AP en lista negra (solo lectura) y no lo acepta al guardar", async () => {
    await db().collection("config").insertOne({ _id: "actual", umbrales: {}, porModelo: [], excluidos: [NEGRO, "AA:00:00:00:00:09"] });
    const b = await (await get("/config")).json();
    assert.deepEqual(b.excluidos, [NEGRO, "AA:00:00:00:00:09"]);
    assert.deepEqual(b.nombresExcluidos, { [NEGRO]: "Negro" }, "una MAC que no es de un AP conocido no tiene nombre");
    const { validarConfig } = await import("../src/config/ajustes.js");
    assert.equal(validarConfig({ nombresExcluidos: {} }).ok, false);
  });
});
