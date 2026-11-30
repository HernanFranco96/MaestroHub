import { describe, it, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { execFileSync } from "node:child_process";
import express from "express";
import mongoose from "mongoose";
import { conectarMongoPrueba } from "./conectarMongo.js";

const motivoSalto = await conectarMongoPrueba();

const R = motivoSalto ? null : await import("../src/repos/muestras.js");
const E = motivoSalto ? null : await import("../src/repos/eventos.js");
const L = motivoSalto ? null : await import("../src/repos/lecturas.js");
const A = motivoSalto ? null : await import("../src/repos/alarmas.js");
const V = motivoSalto ? null : await import("../src/repos/vistas.js");
const { crearRutaAhora, publicarInvalidando, rondaInvalidando } = motivoSalto ? {} : await import("../src/rutas/ahora.js");
const { crearRutaEventos } = motivoSalto ? {} : await import("../src/rutas/eventos.js");
const { crearRutaAps } = motivoSalto ? {} : await import("../src/rutas/aps.js");
const U = motivoSalto ? null : await import("../src/repos/usuarios.js");
const RS = motivoSalto ? null : await import("../src/repos/sesiones.js");
const { hashClave } = await import("../src/auth/claves.js");
const { crearSesiones, exigirMismoOrigen } = await import("../src/auth/sesiones.js");
const { crearRutaSesion } = await import("../src/rutas/sesion.js");

const db = () => mongoose.connection.db;
const S = 30000, MIN = 60000, H = 3600000, DIA = 86400000;
// Fijo a la media hora de la hora en curso: el minuto del reloj no cambia el resultado (p. ej. cuántos huecos caen en un documento).
const NOW = Math.floor(Date.now() / H) * H + 30 * MIN;
const M = (n) => `AA:00:00:00:00:${String(n).padStart(2, "0")}`;
const q = encodeURIComponent;

const identidad = (mac, nombre, torre = "T1") => ({ _id: mac, nombre, ip: "10.0.0.1", modelo: "F300", firmware: "4.7", torre, red: "R", serie: "S", actualizado: new Date() });
const evento = (mac, inicioTs, o = {}) => ({
  _id: `${mac}|${inicioTs}`, mac, torre: "T1", nombreAp: `AP ${mac}`, clase: "clientes_en_linea", estado: "abierto",
  inicioTs, referencia: 20, repeticiones: 1, sinContactoProlongado: false, fecha: new Date(inicioTs),
  episodios: [{ inicioTs, finTs: null, clase: "clientes_en_linea", evidencia: { valores: [] } }], ...o,
});

async function sembrarEstado(mac, desde, hasta, f = () => ({ clientes: 20 })) {
  const porHora = new Map();
  for (let ts = desde; ts <= hasta; ts += S) {
    const h = Math.floor(ts / H) * H;
    if (!porHora.has(h)) porHora.set(h, []);
    porHora.get(h).push({ ts, clientes: 20, offline: 0, nosta: 20, enLinea: true, lstUpd: ts, hueco: false, ...f(ts) });
  }
  const docs = [...porHora].map(([h, m]) => ({ _id: `${mac}|${new Date(h).toISOString()}`, mac, hora: new Date(h), fecha: new Date(h), m }));
  if (docs.length) await db().collection("estado_ap").insertMany(docs);
}

let servidor, base;
let ultimaRonda = NOW;
let llamadas = {};
let olvidados = [];
let cambios = 0;
let rutaAhora;
let reloj = () => NOW;

function contar(repos) {
  const out = {};
  for (const [k, v] of Object.entries(repos)) {
    out[k] = typeof v === "function" ? (...a) => { llamadas[k] = (llamadas[k] ?? 0) + 1; return v(...a); } : v;
  }
  return out;
}

const refrescos = [];
async function levantar(over = {}) {
  const repos = contar({ ...R, ...E, ...L, ...A, ...V, ...over });
  const colector = { estado: () => ({ ultimaRondaTs: ultimaRonda, ultimaExitosaTs: ultimaRonda, ultimoError: null, rondasHoy: 1, huecosHoy: 0, apsEnLinea: 0 }) };
  const motor = { olvidarEvento: (...a) => { olvidados.push(a); } };
  const app = express();
  const logger = { info() {}, warn() {}, error() {}, debug() {} };
  app.use("/api", exigirMismoOrigen);
  // Como en app.js: entrar sin sesión y todo lo demás detrás de exigirSesion.
  const sesiones = crearSesiones({ logger });
  app.use("/api", crearRutaSesion({ sesiones, logger }));
  app.use("/api", sesiones.exigirSesion);
  const ahoraRuta = crearRutaAhora({ repos, colector, ahora: () => reloj(), logger });
  app.use("/api", ahoraRuta);
  if (!Object.keys(over).length) rutaAhora = ahoraRuta;
  app.use("/api", crearRutaEventos({ repos, motor, ahora: () => NOW, logger, alCambiar: () => { cambios++; ahoraRuta.invalidar(); }, refrescarVistas: async (a) => { refrescos.push(a); } }));
  app.use("/api", crearRutaAps({ repos, ahora: () => NOW, logger }));
  const s = await new Promise((r) => { const x = app.listen(0, "127.0.0.1", () => r(x)); });
  return { s, base: `http://127.0.0.1:${s.address().port}/api` };
}

// Las pruebas entran con un usuario de prueba y reusan su cookie en cada pedido.
let cookie = "";
// Con el Origin del propio servidor, como el navegador en una página de la app.
const pedir = (url, o = {}) => fetch(url, { ...o, headers: { cookie, origin: new URL(url).origin, ...(o.headers ?? {}) } });
const get = (p) => pedir(base + p);
const post = (p) => pedir(base + p, { method: "POST" });
async function entrarDePrueba() {
  await U.asegurarIndicesUsuarios();
  await RS.asegurarIndicesSesiones();
  await U.crearUsuario({ usuario: "prueba", nombre: "Prueba", rol: "operador", hash: await hashClave("clave-de-prueba") });
  const r = await fetch(`${base}/sesion`, {
    method: "POST", headers: { "content-type": "application/json", origin: new URL(base).origin }, body: JSON.stringify({ usuario: "prueba", clave: "clave-de-prueba" }),
  });
  assert.equal(r.status, 200);
  cookie = r.headers.get("set-cookie").split(";")[0];
}

describe("rutas de lectura", { skip: motivoSalto }, () => {
  before(async () => {
    await db().dropDatabase();
    await R.asegurarIndices();
    await E.asegurarIndicesEventos();
    ({ s: servidor, base } = await levantar());
    await entrarDePrueba();
  });
  beforeEach(async () => {
    for (const c of ["eventos", "incidentes", "estado_ap", "metricas_ap", "aps", "alarmas_vista"]) await db().collection(c).deleteMany({});
    llamadas = {}; olvidados = []; cambios = 0; ultimaRonda = NOW; reloj = () => NOW;
    rutaAhora.invalidar();
  });
  after(async () => {
    await new Promise((r) => servidor.close(r));
    await mongoose.disconnect();
  });

  it("ahora_ordena_por_gravedad", async () => {
    await db().collection("aps").insertMany([
      identidad(M(1), "Zeta sin contacto"), identidad(M(2), "Mike con evento"), identidad(M(3), "Bravo cerrado"),
      identidad(M(4), "Alfa normal"), identidad(M(5), "Aaa sin muestras"), identidad(M(6), "Viejo"),
    ]);
    await sembrarEstado(M(1), NOW - 2 * S, NOW, () => ({ enLinea: false, clientes: 0 }));
    await sembrarEstado(M(2), NOW - 2 * S, NOW, (ts) => ({ clientes: ts === NOW ? 5 : 20 }));
    await sembrarEstado(M(3), NOW - 2 * S, NOW);
    await sembrarEstado(M(4), NOW - 2 * S, NOW, (ts) => (ts === NOW - S ? { hueco: true, clientes: 99 } : {}));
    await sembrarEstado(M(6), NOW - 3 * H, NOW - 2 * H, () => ({ clientes: 77 })); // fuera del periodo
    await db().collection("eventos").insertMany([
      evento(M(1), NOW - 20 * MIN, { clase: "ap_sin_contacto" }),
      evento(M(2), NOW - 5 * MIN),
      evento(M(3), NOW - 40 * MIN, { estado: "cerrado", cierre: "recuperado", finTs: NOW - 10 * MIN }),
    ]);
    const r = await get("/ahora");
    assert.equal(r.status, 200);
    const b = await r.json();
    assert.deepEqual(b.grilla.filas.map((f) => [f.nombre, f.gravedad]), [
      ["Zeta sin contacto", 3], ["Mike con evento", 2], ["Bravo cerrado", 1],
      ["Aaa sin muestras", 0], ["Alfa normal", 0], ["Viejo", 0],
    ]);
    assert.equal(b.grilla.pasos.length, 120);
    assert.equal(b.grilla.pasos.at(-1), NOW);
    assert.equal(b.grilla.pasos[1] - b.grilla.pasos[0], S);
    const fila = (n) => b.grilla.filas.find((f) => f.nombre === n);
    assert.ok(fila("Aaa sin muestras").valores.every((v) => v === null), "sin muestras: todo null");
    assert.ok(fila("Viejo").valores.every((v) => v === null), "nunca se presenta un valor viejo como actual");
    assert.deepEqual(fila("Mike con evento").valores.slice(-3), [20, 20, 5]);
    assert.deepEqual(fila("Mike con evento").estados.slice(-3), ["evento", "evento", "evento"]);
    assert.equal(fila("Alfa normal").valores.at(-2), null, "una muestra hueco no es un valor");
    assert.equal(fila("Alfa normal").estados.at(-2), "sin_datos");
    assert.equal(fila("Zeta sin contacto").estados.at(-1), "sin_contacto");
    assert.deepEqual(b.resumen, { aps: 6, apsEnLinea: 3, apsSinContacto: 1, clientes: 0 + 5 + 20 + 20 });
    assert.equal(b.salud.apsConocidos, 6);
    assert.equal(b.alarmas.length, 2);
  });

  it("ahora_alarmas_por_incidente_y_prolongado_aparte", async () => {
    await db().collection("aps").insertMany([identidad(M(1), "A"), identidad(M(2), "B"), identidad(M(3), "C"), identidad(M(4), "D")]);
    await sembrarEstado(M(1), NOW - S, NOW);
    const inc = { _id: `torre|T1|${NOW - 9 * MIN}`, alcance: "torre", clave: "T1", estado: "abierto", inicioTs: NOW - 10 * MIN, eventoIds: [`${M(1)}|${NOW - 10 * MIN}`, `${M(2)}|${NOW - 9 * MIN}`], repeticiones: 1, fecha: new Date() };
    await db().collection("incidentes").insertOne(inc);
    await db().collection("eventos").insertMany([
      evento(M(1), NOW - 10 * MIN, { incidenteId: inc._id }),
      evento(M(2), NOW - 9 * MIN, { incidenteId: inc._id, estado: "reconocido" }),
      evento(M(3), NOW - 3 * MIN),
      evento(M(4), NOW - 30 * H, { clase: "ap_sin_contacto", sinContactoProlongado: true }),
    ]);
    const b = await (await get("/ahora")).json();
    assert.equal(b.alarmas.length, 2, "el incidente y el evento suelto; nada del AP dentro del incidente ni el prolongado");
    const i = b.alarmas.find((a) => a.id === inc._id);
    assert.deepEqual(i.eventoIds, inc.eventoIds);
    assert.equal(i.cantidadAps, 2);
    assert.ok(b.alarmas.some((a) => a.id === `${M(3)}|${NOW - 3 * MIN}`));
    assert.equal(b.sinContactoProlongado.length, 1);
    assert.equal(b.sinContactoProlongado[0].mac, M(4));
  });

  it("ahora_alarmas_activas_vistas_ordenadas_sin_senales_y_cacheadas", async () => {
    const vista = (id, o) => ({
      _id: id, alcance: "ap", torre: "T1", red: "R", nombre: id, macs: [M(1)], eventoIds: [id], estado: "abierto", inicioTs: NOW - MIN,
      clientesPerdidos: 5, gravedad: "media", senales: [{ clave: "x" }], fecha: new Date(NOW), aps: [], ...o,
    });
    await db().collection("alarmas_vista").insertMany([
      vista("media-10", { gravedad: "media", clientesPerdidos: 10 }), vista("media-null", { gravedad: "media", clientesPerdidos: null }),
      vista("critica-1", { gravedad: "critica", clientesPerdidos: 1 }), vista("media-30", { gravedad: "media", clientesPerdidos: 30 }),
      vista("cerrada", { gravedad: "critica", estado: "cerrado" }),
    ]);
    reloj = () => NOW; rutaAhora.invalidar();
    const b = await (await get("/ahora")).json();
    assert.deepEqual(b.alarmasActivas.map((a) => a.id), ["critica-1", "media-30", "media-10", "media-null"]);
    assert.ok(b.alarmasActivas.every((a) => !("senales" in a) && !("_id" in a) && !("fecha" in a)));
    assert.equal(b.alarmasActivasError, undefined);
    assert.ok(Array.isArray(b.alarmas), "el campo alarmas sigue");
    const antes = llamadas.leerVistas ?? 0;
    await get("/ahora");
    assert.equal(llamadas.leerVistas ?? 0, antes, "segunda lectura sale de la caché");
  });

  it("ahora_alarmas_activas_omite_las_prolongadas", async () => {
    await db().collection("alarmas_vista").deleteMany({});
    const vista = (id, o) => ({
      _id: id, alcance: "ap", torre: "T1", red: "R", nombre: id, macs: [M(1)], eventoIds: [id], estado: "abierto", inicioTs: NOW - MIN,
      clientesPerdidos: 5, gravedad: "media", fecha: new Date(NOW), aps: [], ...o,
    });
    await db().collection("alarmas_vista").insertMany([vista("normal", { prolongado: false }), vista("larga", { prolongado: true }), vista("vieja", {})]);
    reloj = () => NOW; rutaAhora.invalidar();
    const b = await (await get("/ahora")).json();
    assert.deepEqual(b.alarmasActivas.map((a) => a.id).sort(), ["normal", "vieja"]);
  });

  it("ahora_sin_alarmas_activas_si_falla_la_lectura_de_vistas", async () => {
    const avisos = [];
    const repos = { ...R, ...E, ...L, ...V, idsActivos: async () => { throw new Error("vistas caídas"); } };
    const colector = { estado: () => ({ ultimaRondaTs: NOW, ultimaExitosaTs: NOW, ultimoError: null, rondasHoy: 1, huecosHoy: 0, apsEnLinea: 0 }) };
    const app = express();
    app.use("/api", crearRutaAhora({ repos, colector, ahora: () => NOW, logger: { info() {}, warn: (...a) => avisos.push(a), error() {}, debug() {} } }));
    const srv = await new Promise((r) => { const x = app.listen(0, "127.0.0.1", () => r(x)); });
    try {
      const r = await pedir(`http://127.0.0.1:${srv.address().port}/api/ahora`);
      assert.equal(r.status, 200);
      const b = await r.json();
      assert.deepEqual(b.alarmasActivas, []);
      assert.equal(b.alarmasActivasError, true, "el cliente no debe leer la lista vacía como «sin alarmas»");
      assert.ok(Array.isArray(b.alarmas) && b.grilla);
      assert.equal(avisos[0][1], "Ahora: no se pudieron leer las alarmas activas");
    } finally { await new Promise((r) => srv.close(r)); }
  });

  it("ahora_cache_por_ronda", async () => {
    await db().collection("aps").insertOne(identidad(M(1), "A"));
    await sembrarEstado(M(1), NOW - S, NOW);
    await get("/ahora"); await get("/ahora"); await get("/ahora");
    assert.equal(llamadas.leerEventosAbiertos, 1);
    ultimaRonda = NOW + S;
    await get("/ahora");
    assert.equal(llamadas.leerEventosAbiertos, 2);
  });

  it("ahora_evento_de_incidente_cerrado_sigue_como_alarma", async () => {
    await db().collection("aps").insertMany([identidad(M(1), "A"), identidad(M(2), "B")]);
    await sembrarEstado(M(1), NOW - S, NOW);
    const cerrado = { _id: `torre|T1|${NOW - 90 * MIN}`, alcance: "torre", clave: "T1", estado: "cerrado", inicioTs: NOW - 90 * MIN, finTs: NOW - 60 * MIN, eventoIds: [`${M(1)}|${NOW - 90 * MIN}`], repeticiones: 1, fecha: new Date() };
    const abierto = { _id: `torre|T1|${NOW - 5 * MIN}`, alcance: "torre", clave: "T1", estado: "abierto", inicioTs: NOW - 5 * MIN, eventoIds: [`${M(2)}|${NOW - 5 * MIN}`], repeticiones: 1, fecha: new Date() };
    await db().collection("incidentes").insertMany([cerrado, abierto]);
    await db().collection("eventos").insertMany([
      evento(M(1), NOW - 90 * MIN, { incidenteId: cerrado._id }), // su incidente cerro y el evento sigue abierto
      evento(M(2), NOW - 5 * MIN, { incidenteId: abierto._id }),
    ]);
    const b = await (await get("/ahora")).json();
    assert.deepEqual(b.alarmas.map((a) => a.id).sort(), [abierto._id, `${M(1)}|${NOW - 90 * MIN}`].sort());
  });

  it("ahora_cache_vence_a_los_30_s_aunque_el_colector_no_anote_rondas", async () => {
    await db().collection("aps").insertOne(identidad(M(1), "A"));
    await sembrarEstado(M(1), NOW - S, NOW);
    await get("/ahora");
    reloj = () => NOW + 29000;
    await get("/ahora");
    assert.equal(llamadas.leerEventosAbiertos, 1, "dentro de 30 s sigue la cache");
    reloj = () => NOW + 31000;
    await get("/ahora");
    assert.equal(llamadas.leerEventosAbiertos, 2, "pasados 30 s se recalcula");
  });

  it("ap_rango_excesivo_400", async () => {
    await db().collection("aps").insertOne(identidad(M(1), "A"));
    for (const qs of [`desde=${NOW - 31 * DIA}&hasta=${NOW}`, `desde=${NOW}&hasta=${NOW - S}`, "desde=abc", `desde=${NOW}&hasta=${NOW}`, "desde=1e12", "desde=-5", "desde=1&desde=2"]) {
      const r = await get(`/ap/${q(M(1))}?${qs}`);
      assert.equal(r.status, 400, qs);
    }
    assert.equal((await get(`/ap/${q(M(1))}?desde=${NOW - 30 * DIA}&hasta=${NOW}`)).status, 200, "30 días justos");
  });

  it("ap_mac_invalida_400", async () => {
    for (const mac of ["zz", "AA:00:00:00:00", "AA:00:00:00:00:0G", "AA:00:00:00:00:011", "AA:00:00:00:00:01;$gt"]) {
      assert.equal((await get(`/ap/${q(mac)}`)).status, 400, mac);
    }
    assert.equal((await get(`/ap/${q(M(9))}`)).status, 404, "bien formada pero desconocida");
  });

  it("ap_reduce_a_1000", async () => {
    await db().collection("aps").insertOne(identidad(M(1), "A"));
    const desde = NOW - 2 * DIA;
    const caida = NOW - DIA - 7 * S;
    await sembrarEstado(M(1), desde, NOW, (ts) => ({ clientes: ts === caida ? 1 : 20 + (ts % 3) }));
    await db().collection("metricas_ap").insertMany(Array.from({ length: 3000 }, (_, i) => ({
      mac: M(1), lstUpd: desde + i * 50000, ts: desde + i * 50000, fecha: new Date(desde + i * 50000),
      metricas: { cpu: 10 + (i % 5), nombre: "texto" }, nosta: 20, clientesOnline: 20,
    })));
    await db().collection("eventos").insertOne(evento(M(1), NOW - H));
    const r = await get(`/ap/${q(M(1))}?desde=${desde}&hasta=${NOW}`);
    assert.equal(r.status, 200);
    const b = await r.json();
    assert.equal(b.reducido, true);
    assert.ok(b.clientes.ts.length <= 1000 && b.clientes.ts.length > 500);
    assert.equal(b.clientes.valores.length, b.clientes.ts.length);
    assert.ok(b.clientes.valores.includes(1), "la caída no se promedia");
    assert.ok(b.metricas.ts.length <= 1000);
    assert.equal(b.metricas.series.cpu.length, b.metricas.ts.length);
    assert.equal(b.metricas.series.nombre, undefined, "solo series numéricas");
    assert.equal(b.identidad.nombre, "A");
    assert.deepEqual(b.rango, { desde, hasta: NOW });
    assert.equal(b.eventos.length, 1);
    assert.equal(b.eventos[0].episodios, undefined);
  });

  it("ap_por_defecto_24h_sin_reducir", async () => {
    await db().collection("aps").insertOne(identidad(M(1), "A"));
    await sembrarEstado(M(1), NOW - 2 * H, NOW);
    const b = await (await get(`/ap/${q(M(1))}`)).json();
    assert.deepEqual(b.rango, { desde: NOW - DIA, hasta: NOW });
    assert.equal(b.reducido, false);
    assert.equal(b.clientes.ts.length, 2 * 120 + 1);
  });

  it("ap_ultimo_real_con_datos_reducidos", async () => {
    await db().collection("aps").insertOne(identidad(M(1), "A"));
    const desde = NOW - 2 * DIA + 2 * S; // 5759 muestras: la última cubeta de 6 empieza antes de NOW
    await sembrarEstado(M(1), desde, NOW, (ts) => ({ clientes: 20 + (ts % 3), enLinea: ts !== NOW - 5 * H }));
    const b = await (await get(`/ap/${q(M(1))}?desde=${desde}&hasta=${NOW}`)).json();
    assert.equal(b.reducido, true);
    assert.deepEqual(b.ultimo, { ts: NOW, enLinea: true, clientes: 20 + (NOW % 3) });
    assert.notEqual(b.clientes.ts.at(-1), NOW, "la última cubeta reducida no es la muestra real");
  });

  it("ap_ultimo_hueco_y_sin_datos", async () => {
    await db().collection("aps").insertOne(identidad(M(1), "A"));
    await sembrarEstado(M(1), NOW - H, NOW, (ts) => (ts === NOW ? { hueco: true, clientes: 99, enLinea: true } : {}));
    const b = await (await get(`/ap/${q(M(1))}`)).json();
    assert.deepEqual(b.ultimo, { ts: NOW, enLinea: null, clientes: null }, "un hueco no presenta lo guardado");
    await db().collection("aps").insertOne(identidad(M(2), "B"));
    assert.equal((await (await get(`/ap/${q(M(2))}`)).json()).ultimo, null);
  });

  it("aps_lista", async () => {
    await db().collection("aps").insertMany([identidad(M(2), "B"), identidad(M(1), "A")]);
    const b = await (await get("/aps")).json();
    assert.deepEqual(b.map((a) => [a.mac, a.nombre]), [[M(1), "A"], [M(2), "B"]]);
    assert.equal(b[0].torre, "T1");
  });

  describe("aps_estado", () => {
    const vista = (id, macs, o = {}) => ({ _id: id, macs, estado: "abierto", prolongado: false, inicioTs: NOW - H, fecha: new Date(NOW), ...o });
    const porMac = async () => Object.fromEntries((await (await get("/aps")).json()).map((a) => [a.mac, a]));
    beforeEach(async () => {
      await db().collection("aps").insertMany([1, 2, 3, 4, 5].map((n) => identidad(M(n), `AP${n}`)));
    });

    it("estado y clientes por la ultima muestra no hueco de la hora previa", async () => {
      await sembrarEstado(M(2), NOW - 10 * MIN, NOW - 10 * MIN + S, (ts) => (ts === NOW - 10 * MIN ? { clientes: 9 } : { enLinea: false, clientes: 0 }));
      await sembrarEstado(M(3), NOW - 5 * MIN, NOW - 5 * MIN + S, (ts) => (ts === NOW - 5 * MIN ? { clientes: 4 } : { hueco: true, clientes: 99 }));
      const b = await porMac();
      assert.equal(b[M(2)].estado, "sin_contacto");
      assert.equal(b[M(2)].clientes, null);
      assert.equal(b[M(3)].estado, "en_linea");
      assert.equal(b[M(3)].clientes, 4, "el hueco no cuenta");
      assert.equal(b[M(4)].estado, "sin_datos");
      assert.equal(b[M(4)].clientes, null);
    });

    it("muestra de hace mas de dos horas no cuenta", async () => {
      await sembrarEstado(M(1), NOW - 3 * H, NOW - 3 * H + S);
      assert.equal((await porMac())[M(1)].estado, "sin_datos");
    });

    it("muestra de mas de una hora o sin enLinea: sin_datos y sin clientes", async () => {
      const h = Math.floor((NOW - H) / H) * H;
      await sembrarEstado(M(1), h, h);
      await sembrarEstado(M(2), NOW - MIN, NOW - MIN, () => ({ enLinea: null, clientes: 6 }));
      const b = await porMac();
      assert.equal(b[M(1)].estado, "sin_datos");
      assert.equal(b[M(1)].clientes, null);
      assert.equal(b[M(2)].estado, "sin_datos");
      assert.equal(b[M(2)].clientes, null);
    });

    it("una racha de mas de 20 huecos no esconde la ultima muestra real", async () => {
      const real = NOW - 55 * MIN;
      await sembrarEstado(M(1), real, NOW, (ts) => (ts === real ? { clientes: 8 } : { hueco: true, clientes: 99 }));
      const b = (await porMac())[M(1)];
      assert.equal(b.estado, "en_linea");
      assert.equal(b.clientes, 8);
    });

    it("alarma activa gana aunque este en linea; prolongada no marca", async () => {
      await sembrarEstado(M(1), NOW - MIN, NOW);
      await sembrarEstado(M(2), NOW - MIN, NOW);
      await db().collection("alarmas_vista").insertMany([
        vista("v1", [M(1).toLowerCase()]),
        vista("v2", [M(2)], { prolongado: true }),
        vista("v3", [M(3)], { estado: "cerrado" }),
        vista("v4", [M(5)], { estado: "reconocido" }),
      ]);
      const b = await porMac();
      assert.equal(b[M(1)].estado, "alarma");
      assert.equal(b[M(1)].alarmaActiva, true);
      assert.equal(b[M(1)].clientes, 20);
      assert.equal(b[M(2)].estado, "en_linea");
      assert.equal(b[M(2)].alarmaActiva, false);
      assert.equal(b[M(2)].alarmas7d, 0);
      assert.equal(b[M(3)].alarmaActiva, false);
      assert.equal(b[M(3)].alarmas7d, 1);
      assert.equal(b[M(5)].estado, "alarma");
    });

    it("alarmas7d cuenta una vez por vista y respeta la ventana", async () => {
      await db().collection("alarmas_vista").insertMany([
        vista("a", [M(1), M(1)], { estado: "cerrado" }),
        vista("b", [M(1), M(2)], { estado: "cerrado", inicioTs: NOW - 6 * DIA }),
        vista("c", [M(1)], { estado: "cerrado", inicioTs: NOW - 8 * DIA }),
      ]);
      const b = await porMac();
      assert.equal(b[M(1)].alarmas7d, 2);
      assert.equal(b[M(2)].alarmas7d, 1);
      assert.equal(b[M(4)].alarmas7d, 0);
    });

    it("alarmas7d usa la misma ventana que la ficha y el pedido: siete dias calendario desde la medianoche local", async () => {
      // La misma cuenta que rangoPeriodo("7d") del frontend con la hora de Buenos Aires (UTC-3 fijo).
      const out = execFileSync(process.execPath, ["--input-type=module", "-e",
        `import { rangoPeriodo } from "${process.cwd().replace(/\\/g, "/")}/../frontend/src/utils/periodo.js"; console.log(rangoPeriodo("7d", ${NOW}).desde);`],
      { env: { ...process.env, TZ: "America/Argentina/Buenos_Aires" } });
      const desde = Number(out.toString().trim());
      await db().collection("alarmas_vista").insertMany([
        vista("dentro", [M(1)], { estado: "cerrado", inicioTs: desde }),
        vista("fuera", [M(2)], { estado: "cerrado", inicioTs: desde - 1 }),
      ]);
      const b = await porMac();
      assert.equal(b[M(1)].alarmas7d, 1, "la medianoche local de hace 6 dias entra");
      assert.equal(b[M(2)].alarmas7d, 0, "un ms antes, no");
    });

    it("conserva campos y orden", async () => {
      const b = await (await get("/aps")).json();
      assert.deepEqual(Object.keys(b[0]).slice(0, 7), ["mac", "nombre", "ip", "modelo", "firmware", "torre", "red"]);
      assert.deepEqual(b.map((a) => a.nombre), ["AP1", "AP2", "AP3", "AP4", "AP5"]);
    });
  });

  it("eventos_limit_200", async () => {
    await db().collection("eventos").insertMany(Array.from({ length: 250 }, (_, i) => evento(M(1), NOW - (i + 1) * MIN)));
    const b = await (await get("/eventos?limit=1000")).json();
    assert.equal(b.eventos.length, 200);
    assert.equal(b.limit, 200);
    assert.equal(b.hayMas, true);
    assert.ok(b.eventos[0].inicioTs > b.eventos[1].inicioTs, "orden por inicioTs descendente");
    assert.equal(b.eventos[0].episodios, undefined, "la lista no trae la evidencia");
    const p2 = await (await get("/eventos?limit=200&page=2")).json();
    assert.equal(p2.eventos.length, 50);
    assert.equal(p2.hayMas, false);
    assert.equal((await get("/eventos?limit=0")).status, 400);
    assert.equal((await get("/eventos?page=0")).status, 400);
  });

  it("eventos_filtros", async () => {
    await db().collection("eventos").insertMany([
      evento(M(1), NOW - 3 * MIN), evento(M(2), NOW - 2 * MIN, { torre: "T2", clase: "gradual" }),
      evento(M(3), NOW - 1 * MIN, { estado: "cerrado", finTs: NOW }),
    ]);
    const ids = async (qs) => (await (await get(`/eventos?${qs}`)).json()).eventos.map((e) => e.mac);
    assert.deepEqual(await ids("torre=T2"), [M(2)]);
    assert.deepEqual(await ids("clase=gradual"), [M(2)]);
    assert.deepEqual(await ids("estado=cerrado"), [M(3)]);
    assert.deepEqual(await ids(`desde=${NOW - 150000}&hasta=${NOW}`), [M(3), M(2)]);
  });

  it("eventos_filtro_mac_e_incidenteId", async () => {
    const inc = "torre|T1|1";
    await db().collection("eventos").insertMany([
      evento(M(1), NOW - 3 * MIN, { incidenteId: inc }), evento(M(2), NOW - 2 * MIN, { incidenteId: inc }), evento(M(1), NOW - MIN),
    ]);
    const ids = async (qs) => (await (await get(`/eventos?${qs}`)).json()).eventos.map((e) => e.mac);
    assert.deepEqual(await ids(`mac=${q(M(1))}`), [M(1), M(1)]);
    assert.deepEqual(await ids(`incidenteId=${q(inc)}`), [M(2), M(1)]);
    assert.deepEqual(await ids(`mac=${q(M(1))}&incidenteId=${q(inc)}`), [M(1)]);
    const csv = await (await get(`/eventos.csv?mac=${q(M(2))}`)).text();
    assert.equal(csv.trim().split("\r\n").length, 2, "encabezado y una fila");
    const csv2 = await (await get(`/eventos.csv?incidenteId=${q(inc)}`)).text();
    assert.equal(csv2.trim().split("\r\n").length, 3);
    for (const qs of ["mac=zz", `mac=${q(M(1))}&mac=${q(M(2))}`, "mac[x]=1", "incidenteId=malo", "incidenteId[a]=1", `incidenteId=${q("torre|x|1")}&incidenteId=${q(inc)}`]) {
      assert.equal((await get(`/eventos?${qs}`)).status, 400, qs);
      assert.equal((await get(`/eventos.csv?${qs}`)).status, 400, qs);
    }
  });

  it("evento_repeticiones_previas", async () => {
    const e = evento(M(1), NOW - H);
    await db().collection("eventos").insertMany([
      e, evento(M(1), NOW - 2 * DIA), evento(M(1), NOW - 31 * DIA), evento(M(2), NOW - 3 * DIA),
      evento(M(3), NOW - DIA, { torre: "T2" }), evento(M(4), NOW - DIA, { torre: undefined }),
    ]);
    const b = await (await get(`/eventos/${q(e._id)}`)).json();
    assert.deepEqual(b.repeticionesPrevias, { ap30d: 2, torre30d: 3 });
    assert.equal(b.episodios.length, 1, "el resto de la respuesta sigue igual");
    const sinTorre = evento(M(5), NOW - H, { torre: undefined });
    await db().collection("eventos").insertOne(sinTorre);
    const c = await (await get(`/eventos/${q(sinTorre._id)}`)).json();
    assert.deepEqual(c.repeticionesPrevias, { ap30d: 1, torre30d: null });
  });

  it("evento_repeticiones_previas_null_si_falla_el_conteo", async () => {
    const e = evento(M(1), NOW - H);
    await db().collection("eventos").insertOne(e);
    const a = await levantar({ contarEventos: async () => { throw new Error("falla"); } });
    try {
      const r = await pedir(`${a.base}/eventos/${q(e._id)}`);
      assert.equal(r.status, 200);
      const b = await r.json();
      assert.equal(b.repeticionesPrevias, null);
      assert.equal(b.mac, M(1));
    } finally {
      await new Promise((r) => a.s.close(r));
    }
  });

  it("incidente_repeticiones_previas", async () => {
    const inc = (clave, ts, alcance = "torre") => ({ _id: `${alcance}|${clave}|${ts}`, alcance, clave, estado: "cerrado", inicioTs: ts, eventoIds: [], repeticiones: 1, fecha: new Date(ts) });
    const actual = inc("T 1", NOW - H);
    await db().collection("incidentes").insertMany([actual, inc("T 1", NOW - 2 * DIA), inc("T 1", NOW - 40 * DIA), inc("T 2", NOW - DIA), inc("T 1", NOW - 3 * DIA, "red")]);
    const b = await (await get(`/incidentes/${q(actual._id)}`)).json();
    assert.deepEqual(b.repeticionesPrevias, { torre30d: 2 });
    const red = inc("toda", NOW - H, "red");
    await db().collection("incidentes").insertOne(red);
    assert.equal((await (await get(`/incidentes/${q(red._id)}`)).json()).repeticionesPrevias, null);
  });

  it("eventos_query_con_objeto_400", async () => {
    for (const qs of ["torre[x]=1", "torre=a&torre=b", "estado[$ne]=x", "estado=raro", "clase=otra", "desde=abc", "limit=1&limit=2", "page[a]=1", "zzz=1", `torre=${"x".repeat(200)}`]) {
      const r = await get(`/eventos?${qs}`);
      assert.equal(r.status, 400, qs);
      assert.ok((await r.json()).error);
    }
    assert.equal((await get("/eventos.csv?torre[x]=1")).status, 400);
  });

  it("evento_por_id_y_incidente", async () => {
    const e = evento(M(1), NOW - MIN);
    await db().collection("eventos").insertOne(e);
    const inc = { _id: `torre|T 1|${NOW}`, alcance: "torre", clave: "T 1", estado: "abierto", inicioTs: NOW, eventoIds: [e._id], repeticiones: 1, fecha: new Date() };
    await db().collection("incidentes").insertOne(inc);
    const r = await get(`/eventos/${q(e._id)}`);
    assert.equal(r.status, 200);
    assert.equal((await r.json()).episodios.length, 1, "el detalle sí trae los episodios");
    assert.equal((await get(`/eventos/${q(M(1) + "|999")}`)).status, 404);
    for (const id of ["x", "abc|1", `${M(1)}|1x`, `${M(1)}|{"$ne":1}`]) assert.equal((await get(`/eventos/${q(id)}`)).status, 400, id);
    const i = await (await get(`/incidentes/${q(inc._id)}`)).json();
    assert.equal(i.clave, "T 1");
    assert.equal(i.eventos.length, 1);
    assert.equal(i.eventos[0].episodios.length, 1, "I9: el incidente trae los episodios de cada AP");
    assert.equal(i.eventos[0].episodios[0].evidencia.valores, undefined, "sin la evidencia pesada");
    assert.equal((await get(`/incidentes/${q("malo")}`)).status, 400);
    assert.equal((await get(`/incidentes/${q("torre|X|1")}`)).status, 404);
  });

  it("sin_lookup", () => {
    for (const f of ["src/rutas/ahora.js", "src/rutas/eventos.js", "src/rutas/aps.js", "src/rutas/comun.js", "src/repos/eventos.js", "src/repos/lecturas.js"]) {
      assert.ok(!fs.readFileSync(new URL(`../${f}`, import.meta.url), "utf8").includes("$lookup"), f);
    }
  });

  it("csv_con_encabezado", async () => {
    await db().collection("eventos").insertMany([evento(M(1), NOW - 2 * MIN, { nombreAp: 'Torre "Norte", 1' }), evento(M(2), NOW - MIN)]);
    const r = await get("/eventos.csv");
    assert.equal(r.status, 200);
    assert.match(r.headers.get("content-type"), /text\/csv; charset=utf-8/);
    assert.match(r.headers.get("content-disposition"), /attachment/);
    const t = (await r.text()).replace(/^﻿/, "");
    const lineas = t.trim().split("\r\n");
    assert.equal(lineas[0], "id,mac,nombreAp,torre,clase,estado,cierre,inicioTs,inicioIncierto,finTs,inicio,fin,repeticiones,confirmada,incidenteId,sinContactoProlongado");
    assert.equal(lineas.length, 3);
    assert.ok(lineas[2].includes('"Torre ""Norte"", 1"'), lineas[2]);
    assert.ok(lineas[1].includes(M(2)), "más reciente primero");
  });

  it("csv_neutraliza_formulas", async () => {
    await db().collection("eventos").insertMany([
      evento(M(1), NOW - 4 * MIN, { nombreAp: "=SUMA(A1:A2)" }), evento(M(2), NOW - 3 * MIN, { nombreAp: "+1" }),
      evento(M(3), NOW - 2 * MIN, { nombreAp: "-2" }), evento(M(4), NOW - MIN, { nombreAp: "@x" }),
    ]);
    const t = await (await get("/eventos.csv")).text();
    for (const v of ["'=SUMA(A1:A2)", "'+1", "'-2", "'@x"]) assert.ok(t.includes(v), v);
    assert.ok(!/,=SUMA|,\+1,|,-2,|,@x,/.test(t), "ninguna celda empieza con el signo");
  });

  it("csv_tope_5000", async () => {
    await db().collection("eventos").insertMany(Array.from({ length: 5003 }, (_, i) => evento(M(1), NOW - (i + 1) * 1000)));
    const r = await get("/eventos.csv");
    const t = (await r.text()).trim().split("\r\n");
    assert.equal(t.length, 5001);
    assert.equal(r.headers.get("x-truncado"), "true");
  });

  it("max_time_ms", async () => {
    const lento = async () => { throw Object.assign(new Error("operation exceeded time limit"), { code: 50, codeName: "MaxTimeMSExpired" }); };
    const roto = async () => { throw new Error("secreto interno /ruta/de/archivo.js"); };
    const a = await levantar({ listarEventos: lento, leerIdentidades: roto });
    try {
      const r = await pedir(`${a.base}/eventos`);
      assert.equal(r.status, 503);
      assert.deepEqual(await r.json(), { error: "tiempo_agotado" });
      const r2 = await pedir(`${a.base}/aps`);
      assert.equal(r2.status, 500);
      const t = await r2.text();
      assert.ok(!t.includes("secreto") && !t.includes("at "), "sin detalle ni stack");
      assert.deepEqual(JSON.parse(t), { error: "error_interno" });
    } finally {
      await new Promise((r) => a.s.close(r));
    }
  });

  it("max_time_ms_en_cada_consulta", () => {
    const src = fs.readFileSync(new URL("../src/repos/lecturas.js", import.meta.url), "utf8");
    const consultas = src.split(/\.collection\b/).slice(1);
    assert.ok(consultas.length >= 8);
    for (const c of consultas) assert.ok(c.split(/\nexport /)[0].includes("maxTimeMS"), c.slice(0, 120));
  });

  it("reconocer_evento", async () => {
    const e = evento(M(1), NOW - MIN, { avisoReabre: true });
    await db().collection("eventos").insertOne(e);
    const r = await post(`/eventos/${q(e._id)}/reconocer`);
    assert.equal(r.status, 200);
    const doc = await db().collection("eventos").findOne({ _id: e._id });
    assert.equal(doc.estado, "reconocido");
    assert.equal(doc.avisoReabre, undefined, "rearma el aviso de reapertura");
    assert.equal((await post(`/eventos/${q(e._id)}/reconocer`)).status, 200, "repetido");
    assert.equal((await db().collection("eventos").findOne({ _id: e._id })).estado, "reconocido");
    assert.ok(cambios >= 1);
    await db().collection("eventos").updateOne({ _id: e._id }, { $set: { estado: "cerrado", finTs: NOW } });
    const c = await post(`/eventos/${q(e._id)}/reconocer`);
    assert.equal(c.status, 409);
    assert.equal((await db().collection("eventos").findOne({ _id: e._id })).estado, "cerrado");
    assert.equal((await post(`/eventos/${q(M(1) + "|1")}/reconocer`)).status, 404);
    assert.equal((await post(`/eventos/${q("xx")}/reconocer`)).status, 400);
  });

  it("reconocer_incidente y cerrar_evento piden refrescar las vistas", async () => {
    refrescos.length = 0;
    const a = evento(M(1), NOW - 10 * MIN, { incidenteId: "torre|T1|1" });
    const b = evento(M(2), NOW - 9 * MIN);
    await db().collection("eventos").insertMany([a, b]);
    await db().collection("incidentes").insertOne({ _id: "torre|T1|1", alcance: "torre", clave: "T1", estado: "abierto", inicioTs: NOW - 10 * MIN, eventoIds: [a._id], repeticiones: 1, fecha: new Date() });
    assert.equal((await post(`/incidentes/${q("torre|T1|1")}/reconocer`)).status, 200);
    assert.deepEqual(refrescos.at(-1), { ids: ["torre|T1|1"], clientesPorMac: null });
    assert.equal((await post(`/eventos/${q(b._id)}/cerrar`)).status, 200);
    assert.deepEqual(refrescos.at(-1), { ids: [b._id], clientesPorMac: null });
  });

  it("acciones_sin_sesion_401", async () => {
    const e = evento(M(1), NOW - MIN);
    await db().collection("eventos").insertOne(e);
    for (const p of [`/eventos/${q(e._id)}/reconocer`, `/eventos/${q(e._id)}/cerrar`, `/incidentes/${q("torre|T1|1")}/reconocer`]) {
      const r = await fetch(base + p, { method: "POST", headers: { origin: new URL(base).origin } });
      assert.equal(r.status, 401, p);
      assert.deepEqual(await r.json(), { error: "sin_sesion" });
    }
    assert.equal((await fetch(`${base}/eventos`)).status, 401, "leer también exige sesión");
    // Aunque el router se monte sin exigirSesion, una acción sin usuario no corre.
    const app = express();
    app.use("/api", crearRutaEventos({ repos: { ...R, ...E, ...L }, motor: { olvidarEvento() {} }, logger: { info() {}, warn() {}, error() {}, debug() {} } }));
    const srv = await new Promise((r) => { const x = app.listen(0, "127.0.0.1", () => r(x)); });
    try {
      const r = await fetch(`http://127.0.0.1:${srv.address().port}/api/eventos/${q(e._id)}/cerrar`, { method: "POST" });
      assert.equal(r.status, 401);
    } finally {
      await new Promise((r) => srv.close(r));
    }
    assert.equal((await db().collection("eventos").findOne({ _id: e._id })).estado, "abierto");
  });

  it("cerrar_evento_por_operador", async () => {
    const e = evento(M(1), NOW - 10 * MIN);
    await db().collection("eventos").insertOne(e);
    const r = await post(`/eventos/${q(e._id)}/cerrar`);
    assert.equal(r.status, 200);
    const doc = await db().collection("eventos").findOne({ _id: e._id });
    assert.equal(doc.estado, "cerrado");
    assert.equal(doc.cierre, "operador");
    assert.equal(doc.finTs, NOW);
    assert.equal(doc.episodios.at(-1).finTs, NOW);
    assert.deepEqual(olvidados, [[M(1), e._id]]);
    assert.equal((await post(`/eventos/${q(e._id)}/cerrar`)).status, 409);
    assert.equal(olvidados.length, 1, "no se vuelve a pedir olvidar");
  });

  it("cerrar_evento_de_un_incidente_deja_el_incidente", async () => {
    const a = evento(M(1), NOW - 10 * MIN, { incidenteId: "torre|T1|1" });
    const b = evento(M(2), NOW - 9 * MIN, { incidenteId: "torre|T1|1" });
    await db().collection("eventos").insertMany([a, b]);
    await db().collection("incidentes").insertOne({ _id: "torre|T1|1", alcance: "torre", clave: "T1", estado: "abierto", inicioTs: NOW - 10 * MIN, eventoIds: [a._id, b._id], repeticiones: 1, fecha: new Date() });
    assert.equal((await post(`/eventos/${q(a._id)}/cerrar`)).status, 200);
    assert.equal((await db().collection("incidentes").findOne({ _id: "torre|T1|1" })).estado, "abierto");
    assert.equal((await db().collection("eventos").findOne({ _id: b._id })).estado, "abierto");
  });

  it("cerrar_toca_solo_el_episodio_abierto_del_final", async () => {
    const e = evento(M(1), NOW - 10 * MIN, {
      episodios: [
        { inicioTs: NOW - 10 * MIN, finTs: NOW - 9 * MIN, clase: "clientes_en_linea" },
        { inicioTs: NOW - 8 * MIN, finTs: null, clase: "clientes_en_linea" }, // recortado, sin cierre
        { inicioTs: NOW - 2 * MIN, finTs: null, clase: "clientes_en_linea", evidencia: { valores: [] } },
      ],
    });
    await db().collection("eventos").insertOne(e);
    assert.equal((await post(`/eventos/${q(e._id)}/cerrar`)).status, 200);
    const doc = await db().collection("eventos").findOne({ _id: e._id });
    assert.deepEqual(doc.episodios.map((x) => x.finTs), [NOW - 9 * MIN, null, NOW]);
  });

  it("cerrarEvento_no_se_bloquea_por_episodio_intermedio_sin_finTs", async () => {
    const e = evento(M(1), NOW - 10 * MIN, {
      episodios: [
        { inicioTs: NOW - 10 * MIN, finTs: null, clase: "clientes_en_linea" }, // recortado a la mitad con finTs null
        { inicioTs: NOW - 5 * MIN, finTs: null, clase: "clientes_en_linea", evidencia: { clientes: [], valores: [] } },
      ],
    });
    await db().collection("eventos").insertOne(e);
    assert.equal(await E.cerrarEvento(e._id, { cierre: "operador", finTs: null }), false, "un finTs que no es número no cierra ni bloquea");
    assert.equal(await E.cerrarEvento(e._id, { cierre: "recuperado", finTs: NOW }), true);
    const doc = await db().collection("eventos").findOne({ _id: e._id });
    assert.equal(doc.estado, "cerrado");
    assert.equal(doc.episodios.at(-1).finTs, NOW);
  });

  it("reconocer_incidente", async () => {
    const a = evento(M(1), NOW - 10 * MIN, { incidenteId: "torre|T1|1" });
    const b = evento(M(2), NOW - 9 * MIN, { incidenteId: "torre|T1|1", avisoReabre: true });
    const c = evento(M(3), NOW - 9 * MIN, { estado: "cerrado", finTs: NOW });
    await db().collection("eventos").insertMany([a, b, c]);
    await db().collection("incidentes").insertOne({ _id: "torre|T1|1", alcance: "torre", clave: "T1", estado: "abierto", inicioTs: NOW - 10 * MIN, eventoIds: [a._id, b._id, c._id], repeticiones: 1, fecha: new Date() });
    const id = q("torre|T1|1");
    assert.equal((await post(`/incidentes/${id}/reconocer`)).status, 200);
    assert.equal((await post(`/incidentes/${id}/reconocer`)).status, 200, "repetido");
    assert.equal((await db().collection("incidentes").findOne({ _id: "torre|T1|1" })).estado, "reconocido");
    assert.deepEqual((await db().collection("eventos").find({}).sort({ _id: 1 }).toArray()).map((x) => x.estado), ["reconocido", "reconocido", "cerrado"]);
    await db().collection("incidentes").updateOne({ _id: "torre|T1|1" }, { $set: { estado: "cerrado" } });
    assert.equal((await post(`/incidentes/${id}/reconocer`)).status, 409);
    assert.equal((await post(`/incidentes/${q("torre|X|1")}/reconocer`)).status, 404);
  });

  it("la_ruta_csv_va_antes_que_el_id", async () => {
    assert.match((await get("/eventos.csv")).headers.get("content-type"), /csv/);
  });

  describe("C2: la caché de /api/ahora no esconde una alarma", () => {
    // Reproduce la ventana: el colector ya movió ultimaRondaTs, un GET cachea la foto sin la alarma y recién después el motor la escribe.
    async function conFotoVieja() {
      const repos = { ...R, ...E, ...L, ...V };
      const colector = { estado: () => ({ ultimaRondaTs: NOW, ultimaExitosaTs: NOW, ultimoError: null, rondasHoy: 1, huecosHoy: 0, apsEnLinea: 0 }) };
      const ruta = crearRutaAhora({ repos, colector, ahora: () => NOW, logger: { info() {}, warn() {}, error() {}, debug() {} } });
      const app = express();
      app.use("/api", ruta);
      const srv = await new Promise((r) => { const x = app.listen(0, "127.0.0.1", () => r(x)); });
      const ids = async () => (await (await pedir(`http://127.0.0.1:${srv.address().port}/api/ahora`)).json()).alarmas.map((a) => a.id);
      assert.deepEqual(await ids(), [], "foto tomada antes de que corra el motor");
      await db().collection("eventos").insertOne(evento(M(1), NOW));
      assert.deepEqual(await ids(), [], "esa foto sigue en la caché: la recarga 3 s después de la alarma la vería sin la alarma");
      return { ruta, ids, cerrar: () => new Promise((r) => srv.close(r)) };
    }

    it("publicar_una_alarma_invalida_antes_de_emitir", async () => {
      const { ruta, ids, cerrar } = await conFotoVieja();
      try {
        const orden = [];
        const publicar = publicarInvalidando(async (ev) => { orden.push(`emite ${ev}`); orden.push(await ids()); }, () => { orden.push("invalida"); ruta.invalidar(); });
        await publicar("ronda", {});
        assert.deepEqual(orden, ["emite ronda", []], "una ronda no invalida");
        orden.length = 0;
        await publicar("alarma", {});
        assert.deepEqual(orden, ["invalida", "emite alarma", [`${M(1)}|${NOW}`]]);
      } finally { await cerrar(); }
    });

    it("al_terminar_la_ronda_del_motor_invalida_y_devuelve_lo_del_motor", async () => {
      const { ruta, ids, cerrar } = await conFotoVieja();
      try {
        const alRonda = rondaInvalidando(async () => ({ salud: "normal" }), () => ruta.invalidar());
        assert.deepEqual(await alRonda({ ts: NOW }), { salud: "normal" });
        assert.deepEqual(await ids(), [`${M(1)}|${NOW}`]);
      } finally { await cerrar(); }
    });

    it("una_ronda_que_falla_tambien_invalida", async () => {
      let invalidadas = 0;
      const alRonda = rondaInvalidando(async () => { throw new Error("x"); }, () => { invalidadas++; });
      await assert.rejects(alRonda({ ts: NOW }));
      assert.equal(invalidadas, 1);
    });

    it("app_js_usa_los_dos_envoltorios", () => {
      const app = fs.readFileSync(new URL("../app.js", import.meta.url), "utf8");
      assert.match(app, /publicarInvalidando\(/);
      assert.match(app, /rondaInvalidando\(/);
    });
  });

  describe("I1 e I2: clientes y vueltas al leer y al cerrar", () => {
    const tr = (ts, smMac, a, apMac = M(1)) => ({ ts, fecha: new Date(ts), smMac, apMac, de: !a, a, motivo: "m", dnTime: null });
    const cli = (mac, o = {}) => ({ mac, ultimas: [], dnTime: null, motivoCaida: null, ...o });
    const conClientes = (inicio, clientes, o = {}) => evento(M(1), inicio, { clase: "ap_sin_contacto", episodios: [{ inicioTs: inicio, finTs: null, clase: "ap_sin_contacto", evidencia: { valores: [], clientes, parcial: clientes.length === 0 } }], ...o });
    beforeEach(async () => { await db().collection("transiciones_sm").deleteMany({}); });

    it("leer_un_evento_abierto_recalcula_la_lista_desde_las_transiciones_y_la_marca_parcial", async () => {
      const ini = NOW - 10 * MIN;
      await db().collection("eventos").insertOne(conClientes(ini, [cli("S1")]));
      await db().collection("transiciones_sm").insertMany([
        tr(ini - 4 * MIN, "S0", false), tr(ini - 6 * MIN, "VIEJO", false), tr(ini + MIN, "S2", false), tr(ini + 2 * MIN, "S2", true), tr(ini + MIN, "OTRO", false, M(2)),
      ]);
      const b = await (await get(`/eventos/${q(`${M(1)}|${ini}`)}`)).json();
      const ev = b.episodios[0].evidencia;
      assert.deepEqual(ev.clientes.map((c) => c.mac).sort(), ["S0", "S1", "S2"]);
      assert.equal(ev.parcial, true, "mientras sigue abierto pueden caer más");
      assert.equal(ev.clientes.find((c) => c.mac === "S2").volvioS, 120);
      const doc = await db().collection("eventos").findOne({ _id: `${M(1)}|${ini}` });
      assert.equal(doc.episodios[0].evidencia.clientes.length, 1, "leer no escribe");
    });

    it("cerrar_por_operador_calcula_clientes_y_vueltas", async () => {
      const ini = NOW - 10 * MIN;
      await db().collection("eventos").insertOne(conClientes(ini, [cli("S1")]));
      await db().collection("transiciones_sm").insertMany([tr(ini + MIN, "S2", false), tr(ini + 2 * MIN, "S1", true)]);
      assert.equal((await post(`/eventos/${q(`${M(1)}|${ini}`)}/cerrar`)).status, 200);
      const doc = await db().collection("eventos").findOne({ _id: `${M(1)}|${ini}` });
      const ev = doc.episodios[0].evidencia;
      assert.deepEqual(ev.clientes.map((c) => c.mac), ["S1", "S2"]);
      assert.equal(ev.clientes[0].volvioS, 120);
      assert.equal(ev.clientes[1].volvioS, null, "se sabe que no volvió");
      assert.equal(ev.parcial, false);
    });

    it("un_fallo_al_calcular_no_impide_el_cierre", async () => {
      const ini = NOW - 10 * MIN;
      await db().collection("eventos").insertOne(conClientes(ini, [cli("S1")]));
      const { s, base: b } = await levantar({ leerTransicionesAp: async () => { throw new Error("x"); } });
      try {
        assert.equal((await pedir(`${b}/eventos/${q(`${M(1)}|${ini}`)}/cerrar`, { method: "POST" })).status, 200);
      } finally { await new Promise((r) => s.close(r)); }
      const doc = await db().collection("eventos").findOne({ _id: `${M(1)}|${ini}` });
      assert.equal(doc.estado, "cerrado");
      assert.equal(doc.episodios[0].evidencia.clientes[0].volvioS, undefined, "sin calcular: la pantalla dice sin dato");
    });

    it("un_sm_que_vuelve_despues_del_cierre_se_actualiza_al_leer", async () => {
      const ini = NOW - 30 * MIN, fin = NOW - 20 * MIN;
      await db().collection("eventos").insertOne(conClientes(ini, [cli("S1", { volvioS: null }), cli("S2", { volvioS: 60 })], { estado: "cerrado", finTs: fin, cierre: "operador", episodios: [{ inicioTs: ini, finTs: fin, clase: "ap_sin_contacto", evidencia: { valores: [], clientes: [cli("S1", { volvioS: null }), cli("S2", { volvioS: 60 })], parcial: false } }] }));
      await db().collection("transiciones_sm").insertOne(tr(fin + 5 * MIN, "S1", true));
      const b = await (await get(`/eventos/${q(`${M(1)}|${ini}`)}`)).json();
      const ev = b.episodios[0].evidencia;
      assert.equal(ev.clientes[0].volvioS, 15 * 60);
      assert.equal(ev.clientes[1].volvioS, 60);
      assert.equal(ev.parcial, false);
    });

    it("una_vuelta_del_episodio_siguiente_no_cuenta_para_el_anterior", async () => {
      const ini = NOW - 30 * MIN, ini2 = NOW - 20 * MIN;
      const a = { inicioTs: ini, finTs: ini + MIN, clase: "ap_sin_contacto", evidencia: { valores: [], clientes: [cli("S1", { volvioS: null })], parcial: false } };
      const c = { inicioTs: ini2, finTs: null, clase: "ap_sin_contacto", evidencia: { valores: [], clientes: [cli("S1")], parcial: false } };
      await db().collection("eventos").insertOne(conClientes(ini, [], { repeticiones: 2, episodios: [a, c] }));
      await db().collection("transiciones_sm").insertMany([tr(ini2 + 30000, "S1", false), tr(ini2 + MIN, "S1", true)]);
      const b = await (await get(`/eventos/${q(`${M(1)}|${ini}`)}`)).json();
      assert.equal(b.episodios[0].evidencia.clientes[0].volvioS, null);
      assert.equal(b.episodios[1].evidencia.clientes[0].volvioS, 60);
    });

    it("si_falla_el_calculo_al_leer_devuelve_lo_guardado", async () => {
      const ini = NOW - 10 * MIN;
      await db().collection("eventos").insertOne(conClientes(ini, [cli("S1")]));
      const { s, base: b } = await levantar({ leerVueltasSm: async () => { throw new Error("x"); } });
      try {
        const r = await pedir(`${b}/eventos/${q(`${M(1)}|${ini}`)}`);
        assert.equal(r.status, 200);
        assert.equal((await r.json()).episodios[0].evidencia.clientes[0].mac, "S1");
      } finally { await new Promise((r) => s.close(r)); }
    });
  });

  describe("I9: el incidente trae clientes y episodios por AP", () => {
    const tr = (ts, smMac, apMac, a = false) => ({ ts, fecha: new Date(ts), smMac, apMac, de: !a, a, motivo: null, dnTime: null });
    beforeEach(async () => { await db().collection("transiciones_sm").deleteMany({}); });

    it("suma_clientes_por_ap_desde_transiciones_y_marca_parcial_el_abierto_o_incierto", async () => {
      const ini = NOW - 30 * MIN;
      const cerrado = evento(M(1), ini, {
        estado: "cerrado", finTs: ini + 10 * MIN, repeticiones: 2,
        episodios: [
          { inicioTs: ini, finTs: ini + 2 * MIN, clase: "ap_sin_contacto", evidencia: { valores: [{ campo: "cpu", serie: [] }], clientes: [{ mac: "X" }], parcial: false } },
          { inicioTs: ini + 5 * MIN, finTs: ini + 10 * MIN, clase: "ap_sin_contacto" },
        ],
      });
      const abierto = evento(M(2), ini + MIN);
      const incierto = evento(M(3), ini - 60 * MIN, { estado: "cerrado", finTs: ini + 5 * MIN, inicioIncierto: true });
      await db().collection("eventos").insertMany([cerrado, abierto, incierto]);
      await db().collection("incidentes").insertOne({ _id: "torre|T1|9", alcance: "torre", clave: "T1", estado: "abierto", inicioTs: ini, eventoIds: [cerrado._id, abierto._id, incierto._id], repeticiones: 1, fecha: new Date() });
      await db().collection("transiciones_sm").insertMany([
        tr(ini + 30000, "S1", M(1)), tr(ini + 6 * MIN, "S2", M(1)), tr(ini + 6 * MIN, "S1", M(1)), tr(ini + 30 * MIN, "TARDE", M(1)),
        tr(ini + 2 * MIN, "S3", M(2)), tr(ini + 3 * MIN, "S3", M(2), true),
        tr(ini - 10 * MIN, "S4", M(3)),
      ]);
      const b = await (await get(`/incidentes/${q("torre|T1|9")}`)).json();
      const por = Object.fromEntries(b.eventos.map((e) => [e.mac, e]));
      assert.equal(por[M(1)].clientesAfectados, 2);
      assert.equal(por[M(1)].clientesParcial, false);
      assert.equal(por[M(2)].clientesAfectados, 1);
      assert.equal(por[M(2)].clientesParcial, true, "sigue abierto");
      assert.equal(por[M(3)].clientesParcial, true, "inicio incierto");
      assert.deepEqual(b.clientesAfectados, { total: 4, parcial: true });
      assert.deepEqual(por[M(1)].episodios.map((e) => [e.inicioTs, e.finTs]), [[ini, ini + 2 * MIN], [ini + 5 * MIN, ini + 10 * MIN]]);
      assert.equal(por[M(1)].episodios[0].evidencia?.valores, undefined, "sin la evidencia pesada");
      assert.equal(por[M(1)].repeticiones, 2);
    });

    it("si_falla_el_conteo_el_resto_sigue", async () => {
      await db().collection("eventos").insertOne(evento(M(1), NOW - MIN));
      await db().collection("incidentes").insertOne({ _id: "torre|T1|8", alcance: "torre", clave: "T1", estado: "abierto", inicioTs: NOW - MIN, eventoIds: [`${M(1)}|${NOW - MIN}`], repeticiones: 1, fecha: new Date() });
      const { s, base: b } = await levantar({ leerCaidasSmDeAps: async () => { throw new Error("x"); } });
      try {
        const r = await (await pedir(`${b}/incidentes/${q("torre|T1|8")}`)).json();
        assert.equal(r.eventos.length, 1);
        assert.equal(r.clientesAfectados, null);
      } finally { await new Promise((r) => s.close(r)); }
    });
  });

  describe("M9: AP sin identidad", () => {
    it("con_muestras_responde_con_su_mac_y_sin_nombre", async () => {
      await sembrarEstado(M(7), NOW - 10 * MIN, NOW);
      const r = await get(`/ap/${q(M(7))}`);
      assert.equal(r.status, 200);
      const b = await r.json();
      assert.equal(b.identidad.mac, M(7));
      assert.equal(b.identidad.nombre, null);
      assert.ok(b.clientes.ts.length > 0);
    });
    it("sin_nada_sigue_siendo_404", async () => {
      assert.equal((await get(`/ap/${q(M(8))}`)).status, 404);
    });
  });
});
