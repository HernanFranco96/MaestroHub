// API de alarmas: lista, detalle, clasificación y reconocer con causa y nota. Mongo de prueba.
import { describe, it, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import mongoose from "mongoose";
import { conectarMongoPrueba } from "./conectarMongo.js";

const motivoSalto = await conectarMongoPrueba();
const R = motivoSalto ? null : await import("../src/repos/muestras.js");
const E = motivoSalto ? null : await import("../src/repos/eventos.js");
const L = motivoSalto ? null : await import("../src/repos/lecturas.js");
const A = motivoSalto ? null : await import("../src/repos/alarmas.js");
const V = motivoSalto ? null : await import("../src/repos/vistas.js");
const U = motivoSalto ? null : await import("../src/repos/usuarios.js");
const RS = motivoSalto ? null : await import("../src/repos/sesiones.js");
const { hashClave } = await import("../src/auth/claves.js");
const { crearSesiones, exigirMismoOrigen } = await import("../src/auth/sesiones.js");
const { crearRutaSesion } = await import("../src/rutas/sesion.js");
const { crearRutaEventos } = await import("../src/rutas/eventos.js");
const { crearRutaAlarmas, leerClasificacion } = await import("../src/rutas/alarmas.js");
const { CAUSAS, CLAVES_CAUSA } = await import("../src/alarmas/causas.js");

const db = () => mongoose.connection.db;
const MIN = 60000;
const NOW = 1793883600000;
const M = (n) => `AA:00:00:00:00:${String(n).padStart(2, "0")}`;
const q = encodeURIComponent;
const mudo = { info() {}, warn() {}, error() {}, debug() {} };

const evento = (mac, inicioTs, o = {}) => ({
  _id: `${mac}|${inicioTs}`, mac, torre: "T1", nombreAp: `AP ${mac}`, clase: "clientes_en_linea", estado: "abierto",
  inicioTs, referencia: 20, repeticiones: 1, fecha: new Date(inicioTs),
  episodios: [{ inicioTs, finTs: null, clase: "clientes_en_linea", evidencia: { valores: [] } }], ...o,
});
// Una alarma mínima, con la forma que deja el armador.
const alarma = (mac, inicioTs, o = {}) => ({
  _id: `${mac}|${inicioTs}`, mac, nombre: `AP ${mac}`, torre: "T1", red: "R", clase: "clientes_en_linea", inicioTs, finTs: null,
  desde: inicioTs - 6 * 3600000, hasta: inicioTs + 24 * 3600000, cerrada: false,
  evento: { estado: "abierto", cierre: null, episodios: [], referencia: 20, incidenteId: null },
  resumen: { clientesAntes: 20, clientesMin: 5 }, ap: { ts: [inicioTs], clientes: [5] }, clientes: [], metricas: {}, transiciones: [],
  clasificacion: null, historialClasificacion: [], reconocidoPor: null, reconocidoTs: null, ...o,
});

let servidor, base, cookieOp, ahoraMs = NOW, fallaRefresco = false;
const refrescos = [];
const pedir = (ruta, { metodo = "GET", cuerpo, cookie = cookieOp, origen = new URL(base).origin, crudo } = {}) => fetch(base + ruta, {
  method: metodo,
  headers: { ...(origen ? { origin: origen } : {}), ...(cookie ? { cookie } : {}), ...(cuerpo !== undefined || crudo !== undefined ? { "content-type": "application/json" } : {}) },
  body: crudo ?? (cuerpo === undefined ? undefined : JSON.stringify(cuerpo)),
});
async function entrar(usuario, rol) {
  await U.crearUsuario({ usuario, nombre: usuario, rol, hash: await hashClave("clave-de-prueba") });
  const r = await fetch(`${base}/sesion`, {
    method: "POST", headers: { "content-type": "application/json", origin: new URL(base).origin }, body: JSON.stringify({ usuario, clave: "clave-de-prueba" }),
  });
  assert.equal(r.status, 200);
  return r.headers.get("set-cookie").split(";")[0];
}

describe("api de alarmas", { skip: motivoSalto }, () => {
  before(async () => {
    await db().dropDatabase();
    await R.asegurarIndices();
    await E.asegurarIndicesEventos();
    await A.asegurarIndicesAlarmas();
    await U.asegurarIndicesUsuarios();
    await RS.asegurarIndicesSesiones();
    await V.asegurarIndicesVistas();
    const repos = { ...R, ...E, ...L, ...A, ...V };
    // Como en app.js: el repo real de vistas, con los mismos argumentos.
    const refrescarVistas = async (a) => {
      refrescos.push(a);
      if (fallaRefresco) throw new Error("vistas caídas");
      await V.refrescarVistas({ ...a, excluidos: new Set(), ahora: ahoraMs });
    };
    const app = express();
    app.use("/api", exigirMismoOrigen);
    const sesiones = crearSesiones({ logger: mudo });
    app.use("/api", crearRutaSesion({ sesiones, logger: mudo }));
    app.use("/api", sesiones.exigirSesion);
    app.use("/api", crearRutaEventos({ repos, motor: { olvidarEvento() {} }, ahora: () => ahoraMs, logger: mudo, refrescarVistas }));
    app.use("/api", crearRutaAlarmas({ repos, ahora: () => ahoraMs, logger: mudo, refrescarVistas }));
    servidor = await new Promise((r) => { const x = app.listen(0, "127.0.0.1", () => r(x)); });
    base = `http://127.0.0.1:${servidor.address().port}/api`;
    cookieOp = await entrar("ana", "operador");
  });
  after(async () => {
    await new Promise((r) => servidor.close(r));
    await mongoose.disconnect();
  });
  beforeEach(async () => {
    for (const c of ["eventos", "incidentes", "alarmas", "aps", "alarmas_vista"]) await db().collection(c).deleteMany({});
    ahoraMs = NOW;
    fallaRefresco = false;
    refrescos.length = 0;
  });

  it("causas: la lista compartida tiene las siete claves", () => {
    assert.deepEqual(CLAVES_CAUSA, ["corte_luz", "enlace", "radio_ap", "reinicio_manual", "clientes", "desconocida", "otra"]);
    assert.equal(CAUSAS.find((c) => c.clave === "enlace").etiqueta, "Enlace / backhaul");
  });

  it("exige sesión", async () => {
    assert.equal((await pedir("/alarmas", { cookie: "" })).status, 401);
  });

  it("lista: filtra por causa, estado y red; pagina de a 50 con total; filas sin series", async () => {
    const docs = [];
    for (let i = 0; i < 53; i++) docs.push(alarma(M(1), NOW - (i + 1) * MIN, { clasificacion: i < 3 ? { causa: "corte_luz", nota: null, usuario: "x", ts: NOW } : null }));
    docs.push(alarma(M(2), NOW - 100 * MIN, { red: "OTRA", evento: { estado: "cerrado" }, cerrada: true, finTs: NOW - 90 * MIN }));
    await db().collection("alarmas").insertMany(docs);
    let j = await (await pedir("/alarmas")).json();
    assert.equal(j.total, 54);
    assert.equal(j.filas.length, 50);
    assert.ok(j.filas[0].inicioTs > j.filas[1].inicioTs, "orden inicioTs desc");
    assert.deepEqual(Object.keys(j.filas[0]).sort(), ["causa", "cerrada", "clase", "clientesAntes", "clientesMin", "estado", "finTs", "id", "inicioTs", "mac", "nombre", "red", "torre"]);
    assert.equal(j.filas[0].clientesAntes, 20);
    assert.equal(j.filas[0].estado, "abierto");
    assert.equal(j.hayMas, true, "54 alarmas: la primera página no es la última");
    j = await (await pedir("/alarmas?pagina=2")).json();
    assert.equal(j.filas.length, 4);
    assert.equal(j.hayMas, false);
    j = await (await pedir("/alarmas?causa=corte_luz")).json();
    assert.equal(j.total, 3);
    assert.ok(j.filas.every((f) => f.causa === "corte_luz"));
    j = await (await pedir("/alarmas?estado=cerrado")).json();
    assert.deepEqual(j.filas.map((f) => [f.mac, f.estado, f.cerrada]), [[M(2), "cerrado", true]]);
    j = await (await pedir("/alarmas?red=OTRA")).json();
    assert.equal(j.total, 1);
    j = await (await pedir(`/alarmas?mac=${M(2)}&desde=${NOW - 200 * MIN}&hasta=${NOW}&torre=T1&clase=clientes_en_linea`)).json();
    assert.equal(j.total, 1);
    for (const mal of ["causa=nada", "estado=x", "pagina=0", "foo=1", "mac=zz"]) assert.equal((await pedir(`/alarmas?${mal}`)).status, 400, mal);
  });

  describe("vista agrupada", () => {
    const vista = (id, o = {}) => ({
      _id: id, alcance: "ap", torre: "T1", red: "R", nombre: `AP ${id}`, macs: [M(1)], eventoIds: [id], estado: "abierto", inicioTs: NOW - MIN,
      clientesAntes: 10, clientesAhora: 5, clientesPerdidos: 5, apAfectados: 1, apTorre: 3, todaLaTorre: false, torreSinContacto: false,
      tipo: "caida_clientes", gravedad: "media", motivo: { clave: "x", texto: "x" }, senales: [{ clave: "s" }], causaSugerida: null, causa: null,
      reconocidoPor: null, actualizada: NOW, aps: [], fecha: new Date(NOW - MIN), ...o,
    });
    const ids = async (qs) => (await (await pedir(`/alarmas?agrupar=1${qs}`)).json()).filas.map((f) => f.id).sort();
    // Un servidor aparte con otra configuración (lista negra) o repos distintos.
    async function conServidor(opciones, fn) {
      const app = express();
      const sesiones = crearSesiones({ logger: mudo });
      app.use("/api", exigirMismoOrigen);
      app.use("/api", crearRutaSesion({ sesiones, logger: mudo }));
      app.use("/api", sesiones.exigirSesion);
      app.use("/api", crearRutaAlarmas({ logger: mudo, ...opciones }));
      const s2 = await new Promise((r) => { const x = app.listen(0, "127.0.0.1", () => r(x)); });
      try {
        const b2 = `http://127.0.0.1:${s2.address().port}/api`;
        const origin = new URL(b2).origin;
        const r = await fetch(`${b2}/sesion`, { method: "POST", headers: { "content-type": "application/json", origin }, body: JSON.stringify({ usuario: "ana", clave: "clave-de-prueba" }) });
        const cookie = r.headers.get("set-cookie").split(";")[0];
        await fn((ruta) => fetch(b2 + ruta, { headers: { origin, cookie } }));
      } finally { await new Promise((r) => s2.close(r)); }
    }

    it("filtra por gravedad, estado, torre sin contacto y texto; expone id sin _id ni fecha", async () => {
      await db().collection("alarmas_vista").insertMany([
        vista("a", { gravedad: "critica", nombre: "Norte Alto", torre: "T1", macs: [M(1)] }),
        vista("b", { gravedad: "media", estado: "reconocido", torre: "Sur", macs: [M(2)], causa: "enlace" }),
        vista("c", { gravedad: "info", estado: "cerrado", torreSinContacto: true, torre: "Sur", macs: [M(3), M(4)] }),
        vista("d", { gravedad: "alta", torreSinContacto: true, torre: "Este", macs: [M(5)], tipo: "torre_sin_contacto" }),
      ]);
      const j = await (await pedir("/alarmas?agrupar=1")).json();
      assert.equal(j.total, 4);
      assert.ok(!("_id" in j.filas[0]) && !("fecha" in j.filas[0]) && j.filas[0].id);
      assert.deepEqual(await ids("&gravedad=critica"), ["a"]);
      assert.deepEqual(await ids("&gravedad=critica,media"), ["a", "b"]);
      assert.deepEqual(await ids("&activas=1"), ["a", "b", "d"]);
      assert.deepEqual(await ids("&sinReconocer=1"), ["a", "c", "d"].filter((x) => x !== "c"));
      assert.deepEqual(await ids("&ocultarTorreSinContacto=1"), ["a", "b"]);
      assert.deepEqual(await ids("&q=t1"), ["a"]);
      assert.deepEqual(await ids("&q=norte"), ["a"]);
      assert.deepEqual(await ids(`&q=${q(M(4).toLowerCase())}`), ["c"]);
      assert.deepEqual(await ids("&q=."), [], "el texto es literal, no regex");
      assert.deepEqual(await ids("&torre=sur"), ["b", "c"], "torre exacta, sin distinguir mayúsculas");
      assert.deepEqual(await ids("&torre=su"), [], "torre es exacta, no parcial");
      assert.deepEqual(await ids(`&mac=${M(4).toLowerCase()}`), ["c"]);
      assert.deepEqual(await ids("&tipo=torre_sin_contacto"), ["d"]);
      assert.deepEqual(await ids("&causa=enlace"), ["b"]);
      assert.deepEqual(await ids("&estado=cerrado"), ["c"]);
      assert.deepEqual(await ids("&activas=1&estado=cerrado"), ["c"], "estado manda sobre activas");
      assert.deepEqual(await ids("&sinReconocer=1&estado=reconocido"), ["b"], "estado manda sobre sinReconocer");
      assert.deepEqual(await ids(`&red=R&desde=${NOW - 2 * MIN}&hasta=${NOW}`), ["a", "b", "c", "d"]);
      assert.deepEqual(await ids(`&desde=${NOW + MIN}`), []);
      for (const mal of ["gravedad=urgente", "gravedad=", "activas=2", "tipo=otro", "causa=nada", "estado=x", "mac=zz", "clase=gradual", `q=${"x".repeat(65)}`, "pagina=0", "foo=1"]) assert.equal((await pedir(`/alarmas?agrupar=1&${mal}`)).status, 400, mal);
      assert.equal((await pedir("/alarmas?gravedad=critica")).status, 400, "los filtros nuevos solo con agrupar");
    });

    it("pagina de a 50 y oculta las filas cuyos AP están todos en la lista negra", async () => {
      const docs = [];
      for (let i = 0; i < 52; i++) docs.push(vista(`v${i}`, { inicioTs: NOW - (i + 1) * 1000 }));
      docs.push(vista("neg", { macs: [M(8), M(9)] }), vista("mixta", { macs: [M(8), M(1)] }));
      await db().collection("alarmas_vista").insertMany(docs);
      const p1 = await (await pedir("/alarmas?agrupar=1")).json();
      assert.equal(p1.filas.length, 50);
      assert.equal(p1.hayMas, true);
      const p2 = await (await pedir("/alarmas?agrupar=1&pagina=2")).json();
      assert.equal(p2.filas.length, 4);
      assert.equal(p2.hayMas, false);
      await conServidor({ repos: { ...R, ...E, ...L, ...A, ...V }, leerConfig: async () => ({ excluidos: [M(8).toLowerCase(), M(9)] }) }, async (get) => {
        const j = await (await get("/alarmas?agrupar=1&pagina=2")).json();
        assert.deepEqual([j.total, j.filas.length], [53, 3], "neg fuera, mixta se queda");
        assert.equal((await get("/alarmas/vista/neg")).status, 400, "id no válido igual que sin lista negra");
      });
    });

    it("el conteo que falla deja total null", async () => {
      await db().collection("alarmas_vista").insertOne(vista("a"));
      await conServidor({ repos: { ...R, ...E, ...L, ...A, ...V, contarVistas: async () => { throw new Error("lento"); } } }, async (get) => {
        const j = await (await get("/alarmas?agrupar=1")).json();
        assert.equal(j.total, null);
        assert.equal(j.filas.length, 1);
      });
    });

    it("/alarmas/vista/:id resuelve evento a incidente, trae señales, 404 y 400; lista negra oculta", async () => {
      const inc = "torre|T1|1000";
      await db().collection("incidentes").insertOne({ _id: inc, alcance: "torre", clave: "T1", estado: "abierto", inicioTs: 1000, eventoIds: [`${M(1)}|1000`] });
      await db().collection("eventos").insertOne(evento(M(1), 1000, { incidenteId: inc }));
      await db().collection("alarmas_vista").insertOne(vista(inc, { alcance: "torre", eventoIds: [`${M(1)}|1000`] }));
      for (const id of [inc, `${M(1)}|1000`]) {
        const r = await pedir(`/alarmas/vista/${q(id)}`);
        assert.equal(r.status, 200, id);
        const j = await r.json();
        assert.equal(j.id, inc);
        assert.deepEqual(j.senales, [{ clave: "s" }]);
        assert.ok(!("_id" in j) && !("fecha" in j));
      }
      const nf = await pedir(`/alarmas/vista/${q(`${M(7)}|5`)}`);
      assert.equal(nf.status, 404);
      assert.deepEqual(await nf.json(), { error: "alarma_no_encontrada" });
      assert.equal((await pedir("/alarmas/vista/xx")).status, 400);
      assert.equal((await pedir(`/alarmas/vista/${q(inc)}?a=1`)).status, 400);
      await conServidor({ repos: { ...R, ...E, ...L, ...A, ...V }, leerConfig: async () => ({ excluidos: [M(1)] }) }, async (get) => {
        assert.equal((await get(`/alarmas/vista/${q(inc)}`)).status, 404);
      });
    });
  });

  it("detalle completo y 404", async () => {
    const a = alarma(M(1), NOW - MIN);
    await db().collection("alarmas").insertOne(a);
    const r = await pedir(`/alarmas/${q(a._id)}`);
    assert.equal(r.status, 200);
    const j = await r.json();
    assert.deepEqual(j.ap, a.ap);
    const nf = await pedir(`/alarmas/${q(M(9) + "|1")}`);
    assert.equal(nf.status, 404);
    assert.deepEqual(await nf.json(), { error: "alarma_no_encontrada" });
    assert.equal((await pedir("/alarmas/xx")).status, 400);
  });

  it("clasificar: guarda el usuario de la sesión y suma al historial; null limpia; operador puede", async () => {
    const a = alarma(M(1), NOW - MIN);
    await db().collection("alarmas").insertOne(a);
    const ruta = `/alarmas/${q(a._id)}/clasificacion`;
    assert.equal((await pedir(ruta, { metodo: "PUT", cuerpo: { causa: "enlace", nota: "cayó el backhaul" } })).status, 200);
    let doc = await db().collection("alarmas").findOne({ _id: a._id });
    assert.deepEqual(doc.clasificacion, { causa: "enlace", nota: "cayó el backhaul", usuario: "ana", ts: NOW });
    ahoraMs = NOW + MIN;
    assert.equal((await pedir(ruta, { metodo: "PUT", cuerpo: { causa: null, nota: "" } })).status, 200);
    doc = await db().collection("alarmas").findOne({ _id: a._id });
    assert.equal(doc.clasificacion.causa, null);
    assert.equal(doc.historialClasificacion.length, 2);
    assert.equal(doc.historialClasificacion[0].causa, "enlace");
    assert.equal(doc.historialClasificacion[1].ts, NOW + MIN);
    const lista = await (await pedir("/alarmas")).json();
    assert.equal(lista.filas[0].causa, null);
  });

  it("clasificar sin la clave nota conserva la nota; nota vacía la borra", async () => {
    const a = alarma(M(1), NOW - MIN);
    await db().collection("alarmas").insertOne(a);
    const ruta = `/alarmas/${q(a._id)}/clasificacion`;
    assert.equal((await pedir(ruta, { metodo: "PUT", cuerpo: { causa: "enlace", nota: "cayó el backhaul" } })).status, 200);
    assert.equal((await pedir(ruta, { metodo: "PUT", cuerpo: { causa: "radio_ap" } })).status, 200);
    let doc = await db().collection("alarmas").findOne({ _id: a._id });
    assert.equal(doc.clasificacion.causa, "radio_ap");
    assert.equal(doc.clasificacion.nota, "cayó el backhaul");
    // La respuesta trae la nota que quedó guardada, no la que (no) vino en el cuerpo.
    const r2 = await pedir(ruta, { metodo: "PUT", cuerpo: { causa: "corte_luz" } });
    assert.deepEqual(await r2.json(), { id: a._id, causa: "corte_luz", nota: "cayó el backhaul" });
    await pedir(ruta, { metodo: "PUT", cuerpo: { causa: "radio_ap" } });
    assert.equal(doc.historialClasificacion.at(-1).nota, "cayó el backhaul");
    assert.equal((await pedir(ruta, { metodo: "PUT", cuerpo: { causa: "radio_ap", nota: "" } })).status, 200);
    doc = await db().collection("alarmas").findOne({ _id: a._id });
    assert.equal(doc.clasificacion.nota, null);
  });

  it("leerClasificacion distingue nota ausente (undefined) de nota vacía o null (null)", () => {
    assert.deepEqual(leerClasificacion({ causa: "otra" }), { causa: "otra", nota: undefined });
    assert.deepEqual(leerClasificacion({ causa: "otra", nota: "" }), { causa: "otra", nota: null });
    assert.deepEqual(leerClasificacion({ causa: "otra", nota: null }), { causa: "otra", nota: null });
    assert.deepEqual(leerClasificacion({ causa: "otra", nota: "x" }), { causa: "otra", nota: "x" });
  });

  it("clasificar: validaciones", async () => {
    const a = alarma(M(1), NOW - MIN);
    await db().collection("alarmas").insertOne(a);
    const ruta = `/alarmas/${q(a._id)}/clasificacion`;
    for (const cuerpo of [{ causa: "magia" }, { causa: 5 }, { nota: "x" }, { causa: "otra", nota: "x".repeat(501) }, { causa: "otra", nota: 7 }, { causa: "otra", otro: 1 }]) {
      assert.equal((await pedir(ruta, { metodo: "PUT", cuerpo })).status, 400, JSON.stringify(cuerpo).slice(0, 40));
    }
    assert.equal((await pedir(ruta, { metodo: "PUT", crudo: "{no" })).status, 400);
    assert.equal((await pedir(ruta, { metodo: "PUT", cuerpo: { causa: "otra", nota: "x".repeat(500) } })).status, 200);
    assert.equal((await pedir(ruta, { metodo: "PUT", cuerpo: { causa: "otra" }, origen: null })).status, 403, "sin Origin");
    assert.equal((await db().collection("alarmas").findOne({ _id: a._id })).historialClasificacion.length, 1);
  });

  it("clasificar vale con el evento cerrado y crea la alarma si el armador todavía no la hizo (ruling 11)", async () => {
    await db().collection("aps").insertOne({ _id: M(1), nombre: "Sector A", ip: "10.0.0.1", modelo: "F300", firmware: "4.7", torre: "T1", red: "R" });
    const e = evento(M(1), NOW - 30 * MIN, { estado: "cerrado", finTs: NOW - 10 * MIN });
    await db().collection("eventos").insertOne(e);
    const r = await pedir(`/alarmas/${q(e._id)}/clasificacion`, { metodo: "PUT", cuerpo: { causa: "radio_ap", nota: "n" } });
    assert.equal(r.status, 200);
    const doc = await db().collection("alarmas").findOne({ _id: e._id });
    assert.equal(doc.clasificacion.causa, "radio_ap");
    assert.equal(doc.nombre, "Sector A");
    assert.equal(doc.evento.estado, "cerrado");
    assert.equal(doc.cerrada, false, "el armador la cierra y completa después");
    const nf = await pedir(`/alarmas/${q(M(9) + "|1")}/clasificacion`, { metodo: "PUT", cuerpo: { causa: "otra" } });
    assert.equal(nf.status, 404);
    assert.deepEqual(await nf.json(), { error: "alarma_no_encontrada" });
  });

  it("reconocer con causa y nota: evento reconocido con usuario, alarma clasificada y marcada", async () => {
    const e = evento(M(1), NOW - 5 * MIN);
    await db().collection("eventos").insertOne(e);
    await db().collection("alarmas").insertOne(alarma(M(1), NOW - 5 * MIN));
    const r = await pedir(`/eventos/${q(e._id)}/reconocer`, { metodo: "POST", cuerpo: { causa: "corte_luz", nota: "sin luz en la torre" } });
    assert.equal(r.status, 200);
    assert.deepEqual(await r.json(), { id: e._id, estado: "reconocido" });
    const ev = await db().collection("eventos").findOne({ _id: e._id });
    assert.equal(ev.estado, "reconocido");
    assert.equal(ev.reconocidoPor, "ana");
    assert.equal(ev.reconocidoTs, NOW);
    const al = await db().collection("alarmas").findOne({ _id: e._id });
    assert.equal(al.clasificacion.causa, "corte_luz");
    assert.equal(al.clasificacion.nota, "sin luz en la torre");
    assert.equal(al.reconocidoPor, "ana");
    assert.equal(al.reconocidoTs, NOW);
    assert.equal(al.evento.estado, "reconocido");
    assert.equal((await (await pedir("/alarmas?estado=reconocido")).json()).total, 1);
  });

  it("reconocer sin alarma la crea (ruling 11); sin cuerpo sigue funcionando como hoy", async () => {
    const e = evento(M(1), NOW - 5 * MIN);
    await db().collection("eventos").insertOne(e);
    const r = await pedir(`/eventos/${q(e._id)}/reconocer`, { metodo: "POST" });
    assert.equal(r.status, 200);
    assert.equal((await db().collection("eventos").findOne({ _id: e._id })).estado, "reconocido");
    const al = await db().collection("alarmas").findOne({ _id: e._id });
    assert.ok(al, "alarma creada");
    assert.equal(al.clasificacion, null);
    assert.equal(al.reconocidoPor, "ana");
    ahoraMs = NOW + MIN;
    assert.equal((await pedir(`/eventos/${q(e._id)}/reconocer`, { metodo: "POST", cuerpo: {} })).status, 200, "cuerpo vacío");
    assert.equal((await db().collection("eventos").findOne({ _id: e._id })).reconocidoTs, NOW, "no se pisa");
  });

  it("reconocer solo con nota: reconoce y guarda causa null con la nota y su historial", async () => {
    const e = evento(M(1), NOW - 5 * MIN);
    await db().collection("eventos").insertOne(e);
    const r = await pedir(`/eventos/${q(e._id)}/reconocer`, { metodo: "POST", cuerpo: { nota: "solo una nota" } });
    assert.equal(r.status, 200);
    assert.equal((await db().collection("eventos").findOne({ _id: e._id })).estado, "reconocido");
    const al = await db().collection("alarmas").findOne({ _id: e._id });
    assert.deepEqual(al.clasificacion, { causa: null, nota: "solo una nota", usuario: "ana", ts: NOW });
    assert.equal(al.historialClasificacion.length, 1);
  });

  it("reconocer solo con nota conserva la causa que ya tenía la alarma", async () => {
    const e = evento(M(1), NOW - 5 * MIN);
    await db().collection("eventos").insertOne(e);
    await db().collection("alarmas").insertOne(alarma(M(1), NOW - 5 * MIN));
    assert.equal((await pedir(`/alarmas/${q(e._id)}/clasificacion`, { metodo: "PUT", cuerpo: { causa: "corte_luz" } })).status, 200);
    ahoraMs = NOW + MIN;
    assert.equal((await pedir(`/eventos/${q(e._id)}/reconocer`, { metodo: "POST", cuerpo: { nota: "x" } })).status, 200);
    const al = await db().collection("alarmas").findOne({ _id: e._id });
    assert.deepEqual(al.clasificacion, { causa: "corte_luz", nota: "x", usuario: "ana", ts: NOW + MIN });
    assert.deepEqual(al.historialClasificacion.map((h) => [h.causa, h.nota]), [["corte_luz", null], ["corte_luz", "x"]]);
  });

  it("incidente con solo nota conserva la causa de cada alarma", async () => {
    const a = evento(M(1), NOW - 10 * MIN, { incidenteId: "torre|T1|1" });
    const b = evento(M(2), NOW - 9 * MIN, { incidenteId: "torre|T1|1" });
    await db().collection("eventos").insertMany([a, b]);
    await db().collection("incidentes").insertOne({ _id: "torre|T1|1", alcance: "torre", clave: "T1", estado: "abierto", inicioTs: NOW - 10 * MIN, eventoIds: [a._id, b._id], repeticiones: 1, fecha: new Date() });
    await db().collection("alarmas").insertOne(alarma(M(1), NOW - 10 * MIN, { clasificacion: { causa: "enlace", nota: null, usuario: "x", ts: 1 } }));
    assert.equal((await pedir(`/incidentes/${q("torre|T1|1")}/reconocer`, { metodo: "POST", cuerpo: { nota: "n" } })).status, 200);
    const als = await db().collection("alarmas").find({}).sort({ _id: 1 }).toArray();
    assert.deepEqual(als.map((x) => [x.clasificacion.causa, x.clasificacion.nota]), [["enlace", "n"], [null, "n"]]);
  });

  it("reconocer solo con nota en un incidente: la nota va a todas sus alarmas", async () => {
    const a = evento(M(1), NOW - 10 * MIN, { incidenteId: "torre|T1|1" });
    const b = evento(M(2), NOW - 9 * MIN, { incidenteId: "torre|T1|1" });
    await db().collection("eventos").insertMany([a, b]);
    await db().collection("incidentes").insertOne({ _id: "torre|T1|1", alcance: "torre", clave: "T1", estado: "abierto", inicioTs: NOW - 10 * MIN, eventoIds: [a._id, b._id], repeticiones: 1, fecha: new Date() });
    assert.equal((await pedir(`/incidentes/${q("torre|T1|1")}/reconocer`, { metodo: "POST", cuerpo: { nota: "toda la torre" } })).status, 200);
    const als = await db().collection("alarmas").find({}).toArray();
    assert.equal(als.length, 2);
    assert.ok(als.every((x) => x.clasificacion.causa === null && x.clasificacion.nota === "toda la torre" && x.historialClasificacion.length === 1));
    assert.equal((await pedir(`/incidentes/${q("torre|T1|1")}/reconocer`, { metodo: "POST", cuerpo: { nota: "x".repeat(501) } })).status, 400);
  });

  it("reconocer con { causa: null } y sin nota no clasifica: como sin cuerpo, sin historial", async () => {
    const e = evento(M(1), NOW - 5 * MIN);
    await db().collection("eventos").insertOne(e);
    assert.equal((await pedir(`/eventos/${q(e._id)}/reconocer`, { metodo: "POST", cuerpo: { causa: null } })).status, 200);
    const al = await db().collection("alarmas").findOne({ _id: e._id });
    assert.equal(al.clasificacion, null);
    assert.deepEqual(al.historialClasificacion, []);
    assert.equal(al.reconocidoPor, "ana");
  });

  it("lista: si el conteo se agota, devuelve total null con las filas", async () => {
    await db().collection("alarmas").insertOne(alarma(M(1), NOW - MIN));
    const app = express();
    app.use((req, _res, next) => { req.usuario = { usuario: "ana", rol: "operador" }; next(); });
    const fallido = { ...A, contarAlarmas: async () => { throw Object.assign(new Error("exceeded time limit"), { code: 50 }); } };
    app.use("/api", crearRutaAlarmas({ repos: fallido, ahora: () => NOW, logger: mudo }));
    const srv = await new Promise((r) => { const x = app.listen(0, "127.0.0.1", () => r(x)); });
    try {
      const r = await fetch(`http://127.0.0.1:${srv.address().port}/api/alarmas`);
      assert.equal(r.status, 200);
      const j = await r.json();
      assert.equal(j.total, null);
      assert.equal(j.filas.length, 1);
    } finally {
      await new Promise((r) => srv.close(r));
    }
  });

  it("reconocer: causa inválida o nota larga dan 400 y no cambian nada", async () => {
    const e = evento(M(1), NOW - 5 * MIN);
    await db().collection("eventos").insertOne(e);
    for (const cuerpo of [{ causa: "magia" }, { causa: "otra", nota: "x".repeat(501) }, { nota: 5 }, { causa: "otra", zzz: 1 }]) {
      assert.equal((await pedir(`/eventos/${q(e._id)}/reconocer`, { metodo: "POST", cuerpo })).status, 400, JSON.stringify(cuerpo).slice(0, 40));
    }
    assert.equal((await db().collection("eventos").findOne({ _id: e._id })).estado, "abierto");
    assert.equal(await db().collection("alarmas").countDocuments({}), 0);
  });

  it("reconocer un evento ya reconocido igual clasifica; cerrado sigue en 409", async () => {
    const e = evento(M(1), NOW - 5 * MIN, { estado: "reconocido" });
    await db().collection("eventos").insertOne(e);
    assert.equal((await pedir(`/eventos/${q(e._id)}/reconocer`, { metodo: "POST", cuerpo: { causa: "clientes" } })).status, 200);
    assert.equal((await db().collection("alarmas").findOne({ _id: e._id })).clasificacion.causa, "clientes");
    await db().collection("eventos").updateOne({ _id: e._id }, { $set: { estado: "cerrado", finTs: NOW } });
    assert.equal((await pedir(`/eventos/${q(e._id)}/reconocer`, { metodo: "POST", cuerpo: { causa: "otra" } })).status, 409);
  });

  it("reconocer incidente con causa: la aplica a todas sus alarmas, creando las que faltan", async () => {
    const a = evento(M(1), NOW - 10 * MIN, { incidenteId: "torre|T1|1" });
    const b = evento(M(2), NOW - 9 * MIN, { incidenteId: "torre|T1|1" });
    const c = evento(M(3), NOW - 9 * MIN, { incidenteId: "torre|T1|1", estado: "cerrado", finTs: NOW - MIN });
    await db().collection("eventos").insertMany([a, b, c]);
    await db().collection("incidentes").insertOne({ _id: "torre|T1|1", alcance: "torre", clave: "T1", estado: "abierto", inicioTs: NOW - 10 * MIN, eventoIds: [a._id, b._id, c._id], repeticiones: 1, fecha: new Date() });
    await db().collection("alarmas").insertOne(alarma(M(1), NOW - 10 * MIN));
    const id = q("torre|T1|1");
    const r = await pedir(`/incidentes/${id}/reconocer`, { metodo: "POST", cuerpo: { causa: "corte_luz" } });
    assert.equal(r.status, 200);
    assert.deepEqual(await r.json(), { id: "torre|T1|1", estado: "reconocido" });
    const als = await db().collection("alarmas").find({}).sort({ _id: 1 }).toArray();
    assert.equal(als.length, 3);
    assert.ok(als.every((x) => x.clasificacion.causa === "corte_luz" && x.clasificacion.usuario === "ana"));
    const evs = await db().collection("eventos").find({}).sort({ _id: 1 }).toArray();
    assert.deepEqual(evs.map((x) => x.estado), ["reconocido", "reconocido", "cerrado"]);
    assert.deepEqual(evs.map((x) => x.reconocidoPor ?? null), ["ana", "ana", null]);
    const porMac = Object.fromEntries(als.map((x) => [x.mac, x]));
    assert.equal(porMac[M(1)].reconocidoPor, "ana");
    assert.equal(porMac[M(3)].reconocidoPor, null, "el cerrado no se reconoce");
    assert.equal((await pedir(`/incidentes/${id}/reconocer`, { metodo: "POST", cuerpo: { causa: "x" } })).status, 400);
    assert.equal((await pedir(`/incidentes/${id}/reconocer`, { metodo: "POST" })).status, 200, "sin cuerpo, como hoy");
  });
  it("clasificar una alarma refresca su vista; si el refresco falla la respuesta sigue siendo 200", async () => {
    const e = evento(M(1), NOW - 5 * MIN);
    await db().collection("eventos").insertOne(e);
    const r = await pedir(`/alarmas/${q(e._id)}/clasificacion`, { metodo: "PUT", cuerpo: { causa: "corte_luz" } });
    assert.equal(r.status, 200);
    assert.deepEqual(refrescos.at(-1), { ids: [e._id], clientesPorMac: null });
    assert.equal((await db().collection("alarmas_vista").findOne({ _id: e._id })).gravedad, "info");
    fallaRefresco = true;
    assert.equal((await pedir(`/alarmas/${q(e._id)}/clasificacion`, { metodo: "PUT", cuerpo: { causa: "enlace" } })).status, 200);
  });

  it("reconocer y cerrar un evento refrescan su vista", async () => {
    const e = evento(M(1), NOW - 5 * MIN);
    await db().collection("eventos").insertOne(e);
    assert.equal((await pedir(`/eventos/${q(e._id)}/reconocer`, { metodo: "POST" })).status, 200);
    assert.deepEqual(refrescos.at(-1), { ids: [e._id], clientesPorMac: null });
    assert.equal((await db().collection("alarmas_vista").findOne({ _id: e._id })).estado, "reconocido");
    refrescos.length = 0;
    assert.equal((await pedir(`/eventos/${q(e._id)}/cerrar`, { metodo: "POST" })).status, 200);
    assert.deepEqual(refrescos.at(-1), { ids: [e._id], clientesPorMac: null });
    assert.equal((await db().collection("alarmas_vista").findOne({ _id: e._id })).estado, "cerrado");
  });

  describe("PUT /incidentes/:id/clasificacion", () => {
    const INC = "torre|T1|1";
    async function sembrarIncidente() {
      const a = evento(M(1), NOW - 10 * MIN, { incidenteId: INC });
      const b = evento(M(2), NOW - 9 * MIN, { incidenteId: INC });
      await db().collection("eventos").insertMany([a, b]);
      await db().collection("incidentes").insertOne({
        _id: INC, alcance: "torre", clave: "T1", estado: "abierto", inicioTs: NOW - 10 * MIN, eventoIds: [a._id, b._id, `${M(3)}|1`], repeticiones: 1, fecha: new Date(),
      });
      return [a, b];
    }

    it("clasifica la alarma de cada evento que existe y la vista queda en info", async () => {
      const [a, b] = await sembrarIncidente();
      const r = await pedir(`/incidentes/${q(INC)}/clasificacion`, { metodo: "PUT", cuerpo: { causa: "corte_luz", nota: "sin luz" } });
      assert.equal(r.status, 200);
      assert.deepEqual(await r.json(), { id: INC, causa: "corte_luz", nota: "sin luz" });
      for (const e of [a, b]) {
        const al = await db().collection("alarmas").findOne({ _id: e._id });
        assert.equal(al.clasificacion.causa, "corte_luz");
        assert.equal(al.clasificacion.usuario, "ana");
      }
      assert.equal(await db().collection("alarmas").countDocuments({ _id: `${M(3)}|1` }), 0, "el evento inexistente se omite");
      assert.deepEqual(refrescos.at(-1), { ids: [INC], clientesPorMac: null });
      assert.equal((await db().collection("alarmas_vista").findOne({ _id: INC })).gravedad, "info");
    });

    it("sin la clave nota la respuesta trae la nota guardada (la común, o null si las alarmas difieren)", async () => {
      const [a, b] = await sembrarIncidente();
      const ruta = `/incidentes/${q(INC)}/clasificacion`;
      await pedir(ruta, { metodo: "PUT", cuerpo: { causa: "corte_luz", nota: "sin luz" } });
      assert.deepEqual(await (await pedir(ruta, { metodo: "PUT", cuerpo: { causa: "enlace" } })).json(), { id: INC, causa: "enlace", nota: "sin luz" });
      await db().collection("alarmas").updateOne({ _id: b._id }, { $set: { "clasificacion.nota": "otra" } });
      assert.deepEqual(await (await pedir(ruta, { metodo: "PUT", cuerpo: { causa: "enlace" } })).json(), { id: INC, causa: "enlace", nota: null });
      assert.deepEqual(await (await pedir(ruta, { metodo: "PUT", cuerpo: { causa: "enlace", nota: "" } })).json(), { id: INC, causa: "enlace", nota: null });
      assert.equal((await db().collection("alarmas").findOne({ _id: a._id })).clasificacion.nota, null);
    });

    it("404 si no existe, 400 con causa inválida, 401 sin sesión", async () => {
      const nf = await pedir(`/incidentes/${q("torre|X|1")}/clasificacion`, { metodo: "PUT", cuerpo: { causa: "corte_luz" } });
      assert.equal(nf.status, 404);
      assert.deepEqual(await nf.json(), { error: "incidente_no_encontrado" });
      await sembrarIncidente();
      assert.equal((await pedir(`/incidentes/${q(INC)}/clasificacion`, { metodo: "PUT", cuerpo: { causa: "nada" } })).status, 400);
      assert.equal((await pedir(`/incidentes/${q(INC)}/clasificacion`, { metodo: "PUT", cuerpo: { causa: "otra" }, cookie: "" })).status, 401);
    });
  });
});
