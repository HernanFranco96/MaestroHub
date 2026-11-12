// Ajustes de punta a punta: ruta HTTP, historial, y efecto en el motor y en /api/ahora. Mongo de prueba.
import { describe, it, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import mongoose from "mongoose";
import { conectarMongoPrueba } from "./conectarMongo.js";

const motivoSalto = await conectarMongoPrueba();

const R = motivoSalto ? null : await import("../src/repos/muestras.js");
const E = motivoSalto ? null : await import("../src/repos/eventos.js");
const L = motivoSalto ? null : await import("../src/repos/lecturas.js");
const C = motivoSalto ? null : await import("../src/repos/config.js");
const { crearRutaConfig } = motivoSalto ? {} : await import("../src/rutas/config.js");
const { crearRutaAhora } = motivoSalto ? {} : await import("../src/rutas/ahora.js");
const { crearServicioConfig } = motivoSalto ? {} : await import("../src/config/servicioConfig.js");
const { crearMotor } = motivoSalto ? {} : await import("../src/motor/motor.js");
const { crearAnilloSm } = await import("../src/colector/anilloSm.js");
const U = motivoSalto ? null : await import("../src/repos/usuarios.js");
const RS = motivoSalto ? null : await import("../src/repos/sesiones.js");
const { hashClave } = await import("../src/auth/claves.js");
const { crearSesiones, exigirMismoOrigen } = await import("../src/auth/sesiones.js");
const { crearRutaSesion } = await import("../src/rutas/sesion.js");

const db = () => mongoose.connection.db;
const S = 30000, DIA = 86400000;
const T0 = Math.floor((Date.now() - 2 * DIA) / S) * S;
const mudo = { info() {}, warn() {}, error() {}, debug() {} };
const MAC = "AA:00:00:00:00:01", MAC2 = "AA:00:00:00:00:02";

const apM = (mac, clientes, o = {}) => ({
  mac, torre: "T1", red: "R", enLinea: true, clientesOnline: clientes, clientesOffline: 0, nosta: clientes, lstUpd: T0 - 600000, metricas: {}, ...o,
});

let servidor, base, reposConfig, alCambiarN, servicio, motor, pub, reloj;
const cookies = {}; // usuario de prueba -> cookie de su sesión

async function levantar() {
  const app = express();
  // Como en app.js: entrar sin sesión, y la configuración detrás de exigirSesion.
  const sesiones = crearSesiones({ logger: mudo });
  app.use("/api", exigirMismoOrigen);
  app.use("/api", crearRutaSesion({ sesiones, logger: mudo }));
  app.use("/api", sesiones.exigirSesion);
  app.use("/api", crearRutaConfig({ repos: reposConfig, servicio, alCambiar: () => { alCambiarN++; }, ahora: () => reloj, logger: mudo }));
  const s = await new Promise((r) => { const x = app.listen(0, "127.0.0.1", () => r(x)); });
  return { s, base: `http://127.0.0.1:${s.address().port}/api` };
}
async function entrar(usuario, rol) {
  await U.crearUsuario({ usuario, nombre: usuario.toUpperCase(), rol, hash: await hashClave("clave-de-prueba") });
  const r = await fetch(`${base}/sesion`, {
    method: "POST", headers: { "content-type": "application/json", origin: new URL(base).origin }, body: JSON.stringify({ usuario, clave: "clave-de-prueba" }),
  });
  assert.equal(r.status, 200);
  cookies[usuario] = r.headers.get("set-cookie").split(";")[0];
}
const get = () => fetch(`${base}/config`, { headers: { cookie: cookies.ana } });
// usuario: quién guarda (con la cookie de su sesión); otro texto va como token inventado; null, sin cookie.
const put = (cuerpo, usuario = "ana", extra = {}) =>
  fetch(`${base}/config`, {
    method: "PUT", body: typeof cuerpo === "string" ? cuerpo : JSON.stringify(cuerpo),
    headers: { "content-type": "application/json", origin: new URL(base).origin, ...(usuario === null ? {} : { cookie: cookies[usuario] ?? `vigia_sesion=${usuario}` }), ...extra },
  });

function nuevoMotor() {
  pub = [];
  motor = crearMotor({
    repos: { ...R, ...E }, anillo: crearAnilloSm(10), logger: mudo, esperaReintentoMs: 1,
    leerConfig: servicio.obtener, publicar: (ev, d) => { pub.push([ev, d]); },
  });
}
async function ronda(ts, aps) {
  await R.guardarEstados(ts, aps);
  await motor.procesarRonda({ ts, hueco: false, error: null, aps, sms: [], transiciones: [] });
}
async function estable(mac, desde, n = 6, c = 20, o = {}) {
  for (let i = 0; i < n; i++) await ronda(desde + i * S, [apM(mac, c, o)]);
  return desde + n * S;
}
const eventos = () => db().collection("eventos").find({}).toArray();

describe("ajustes", { skip: motivoSalto }, () => {
  before(async () => {
    await db().dropDatabase();
    await R.asegurarIndices();
    await E.asegurarIndicesEventos();
    await C.asegurarIndicesConfig();
    reposConfig = { ...C };
    reloj = T0;
    servicio = crearServicioConfig({ repos: reposConfig, logger: mudo, ahora: () => reloj });
    ({ s: servidor, base } = await levantar());
    await U.asegurarIndicesUsuarios();
    await RS.asegurarIndicesSesiones();
    await entrar("ana", "admin");
    await entrar("beto", "admin");
    await entrar("oper", "operador");
  });
  beforeEach(async () => {
    for (const c of ["config", "config_historial", "eventos", "incidentes", "estado_ap", "estado_motor", "aps"]) await db().collection(c).deleteMany({});
    Object.assign(reposConfig, C);
    alCambiarN = 0;
    reloj = T0;
    await servicio.refrescar();
    nuevoMotor();
  });
  after(async () => {
    await new Promise((r) => servidor.close(r));
    await mongoose.disconnect();
  });

  it("get_devuelve_los_valores_iniciales_sin_el_umbral_interno", async () => {
    const b = await (await get()).json();
    assert.equal(b.umbrales.caidaPct, 30);
    assert.equal("incidenteVentanaMs" in b.umbrales, false);
    assert.deepEqual(b.porModelo, {});
    assert.deepEqual(b.excluidos, []);
    assert.deepEqual(b.historial, []);
  });

  it("sin_sesion_401_y_operador_403", async () => {
    // Sin cookie, con un token inventado, o con X-Remote-User (ya no cuenta): 401.
    for (const u of [null, "", "x".repeat(43), "<script>alert(1)</script>"]) {
      const r = await put({ umbrales: { caidaPct: 40 } }, u, { "x-remote-user": "ana" });
      assert.equal(r.status, 401, `usuario=${JSON.stringify(u)}`);
      assert.deepEqual(await r.json(), { error: "sin_sesion" });
    }
    const r = await put({ umbrales: { caidaPct: 40 } }, "oper");
    assert.equal(r.status, 403);
    assert.deepEqual(await r.json(), { error: "solo_admin" });
    assert.equal((await (await get()).json()).umbrales.caidaPct, 30, "nada se guardó");
    assert.equal(await db().collection("config_historial").countDocuments(), 0);
    assert.equal((await put({ umbrales: { caidaPct: 40 } }, "ana")).status, 200);
  });

  it("historial_guarda_usuario_y_valores", async () => {
    reloj = T0 + 1000;
    const r = await put({ umbrales: { caidaPct: 40 } }, "ana");
    assert.equal(r.status, 200);
    reloj = T0 + 2000;
    await put({ umbrales: { redPct: 30 }, excluidos: ["aa:bb:cc:dd:ee:ff"] }, "beto");
    const b = await (await get()).json();
    assert.equal(b.historial.length, 2);
    assert.deepEqual(b.historial.map((h) => h.usuario), ["beto", "ana"], "el usuario de la sesión, el más reciente primero");
    assert.deepEqual(b.historial[1].antes, { umbrales: { caidaPct: 30 } });
    assert.deepEqual(b.historial[1].despues, { umbrales: { caidaPct: 40 } });
    assert.equal(b.historial[1].ts, T0 + 1000);
    assert.deepEqual(b.historial[0].antes, { umbrales: { redPct: 25 }, excluidos: [] });
    assert.deepEqual(b.historial[0].despues, { umbrales: { redPct: 30 }, excluidos: ["AA:BB:CC:DD:EE:FF"] });
    const doc = await db().collection("config").findOne({ _id: "actual" });
    assert.equal(doc.umbrales.caidaPct, 40);
    const ttl = (await db().collection("config_historial").indexes()).find((i) => i.key.fecha === 1);
    assert.equal(ttl?.expireAfterSeconds, 365 * 86400);
  });

  it("un_put_sin_cambios_no_ensucia_el_historial", async () => {
    await put({ umbrales: { caidaPct: 40 } });
    const r = await put({ umbrales: { caidaPct: 40 } });
    assert.equal(r.status, 200);
    assert.equal(await db().collection("config_historial").countDocuments(), 1);
  });

  it("el_historial_lista_solo_los_ultimos_50", async () => {
    const docs = Array.from({ length: 60 }, (_, i) => ({ ts: T0 + i, usuario: "u", antes: {}, despues: {}, fecha: new Date() }));
    await db().collection("config_historial").insertMany(docs);
    const b = await (await get()).json();
    assert.equal(b.historial.length, 50);
    assert.equal(b.historial[0].ts, T0 + 59);
  });

  it("merge_profundo_por_http", async () => {
    await put({ umbrales: { caidaPct: 40 } });
    const b = await (await put({ umbrales: { redPct: 30 } })).json();
    assert.equal(b.umbrales.caidaPct, 40);
    assert.equal(b.umbrales.redPct, 30);
    assert.equal(b.umbrales.ventana, 10);
    assert.equal(alCambiarN, 2);
  });

  it("rechaza_y_conserva_lo_anterior", async () => {
    await put({ umbrales: { caidaPct: 40 } });
    const r = await put({ umbrales: { caidaPct: 0, ventana: 99, inventado: 1 }, excluidos: ["no"] });
    assert.equal(r.status, 400);
    const b = await r.json();
    assert.equal(b.error, "config_invalida");
    assert.deepEqual(b.errores.map((e) => e.campo).sort(), ["excluidos[0]", "umbrales.caidaPct", "umbrales.inventado", "umbrales.ventana"]);
    assert.ok(b.errores.every((e) => e.mensaje));
    assert.equal((await (await get()).json()).umbrales.caidaPct, 40);
    assert.equal(await db().collection("config_historial").countDocuments(), 1);
    assert.equal((await put({ umbrales: { recuperaPct: 60 } })).status, 400, "recuperaPct 60 <= 100 - 30");
    assert.equal(alCambiarN, 1);
  });

  it("rechaza_cuerpos_rotos_o_enormes", async () => {
    assert.equal((await put("{no es json")).status, 400);
    assert.equal((await put(JSON.stringify({ excluidos: ["A".repeat(200000)] }))).status, 413);
    assert.equal((await put("[1,2]")).status, 400);
    assert.equal((await fetch(`${base}/config`, { method: "PUT", headers: { cookie: cookies.ana, origin: new URL(base).origin } })).status, 400, "sin cuerpo");
  });

  it("un_fallo_de_escritura_da_error_y_conserva_la_config_anterior", async () => {
    await put({ umbrales: { caidaPct: 40 } });
    reposConfig.guardarDocConfig = async () => { throw new Error("disco lleno"); };
    const r = await put({ umbrales: { caidaPct: 50 } });
    assert.equal(r.status, 500);
    assert.deepEqual(await r.json(), { error: "error_interno" });
    Object.assign(reposConfig, C);
    assert.equal((await (await get()).json()).umbrales.caidaPct, 40);
    assert.equal(await db().collection("config_historial").countDocuments(), 1, "el aviso del cambio fallido se deshizo");
  });

  it("aplica_sin_reinicio", async () => {
    // Dos AP estables en 20. Una caída a 15 (25 %) no es evento con caidaPct 30.
    let ts = T0;
    for (let i = 0; i < 6; i++, ts += S) await ronda(ts, [apM(MAC, 20), apM(MAC2, 20)]);
    await ronda(ts, [apM(MAC, 15), apM(MAC2, 20)]);
    assert.equal((await eventos()).length, 0);
    // Se baja el umbral. La misma instancia del motor, sin reiniciar, lo usa en la ronda siguiente.
    assert.equal((await put({ umbrales: { caidaPct: 20 } })).status, 200);
    ts += S;
    await ronda(ts, [apM(MAC, 20), apM(MAC2, 15)]);
    const evs = await eventos();
    assert.equal(evs.length, 1);
    assert.equal(evs[0].mac, MAC2);
  });

  it("un_valor_guardado_malo_no_detiene_el_motor", async () => {
    await db().collection("config").insertOne({ _id: "actual", umbrales: { caidaPct: "x", ventana: 9999 }, porModelo: 7, excluidos: [1] });
    await servicio.refrescar();
    const ts = await estable(MAC, T0);
    await ronda(ts, [apM(MAC, 5)]);
    assert.equal((await eventos()).length, 1, "usa los valores iniciales y detecta");
  });

  it("si_la_base_de_config_falla_el_motor_sigue_con_lo_ultimo", async () => {
    await put({ umbrales: { caidaPct: 20 } });
    reloj += 61000; // vence la caché
    reposConfig.leerDocConfig = async () => { throw new Error("sin conexión"); };
    let ts = await estable(MAC, T0);
    await ronda(ts, [apM(MAC, 15)]);
    assert.equal((await eventos()).length, 1, "siguió con caidaPct 20");
    ts += S;
    await ronda(ts, [apM(MAC, 15)]);
  });

  it("excluido_con_evento_abierto_cierra", async () => {
    let ts = await estable(MAC, T0);
    await ronda(ts, [apM(MAC, 5)]);
    let [ev] = await eventos();
    assert.equal(ev.estado, "abierto");
    await put({ excluidos: [MAC.toLowerCase()] });
    ts += S;
    await ronda(ts, [apM(MAC, 5)]);
    [ev] = await eventos();
    assert.equal(ev.estado, "cerrado");
    assert.equal(ev.cierre, "excluido");
    assert.equal(ev.finTs, ts);
    assert.ok(pub.some(([e, d]) => e === "alarma" && d.estado === "cerrado"), "la alarma se cierra");
    // Sigue sin generar eventos nuevos, aunque caiga o quede sin contacto.
    for (let i = 1; i <= 8; i++) await ronda(ts + i * S, [apM(MAC, i % 2 ? 0 : 20, i > 5 ? { enLinea: false, clientesOnline: 0 } : {})]);
    assert.equal((await eventos()).length, 1);
    // Sus muestras se siguen guardando.
    const docs = await db().collection("estado_ap").find({ mac: MAC }).toArray();
    assert.ok(docs.flatMap((d) => d.m).some((m) => m.ts === ts + 8 * S));
  });

  it("un_ap_excluido_no_abre_eventos_y_se_marca_en_la_grilla_de_ronda", async () => {
    await put({ excluidos: [MAC] });
    const ts = await estable(MAC, T0);
    await ronda(ts, [apM(MAC, 5)]);
    assert.equal((await eventos()).length, 0);
    const delta = pub.filter(([e]) => e === "ronda").at(-1)[1].deltaGrilla;
    // M3: el mismo estado que en /api/ahora (según la muestra) más la marca de excluido.
    assert.deepEqual(delta.find((d) => d.mac === MAC), { mac: MAC, valor: 5, estado: "normal", excluido: true });
  });

  it("al_sacarlo_de_excluidos_vuelve_a_evaluarse_desde_cero", async () => {
    await put({ excluidos: [MAC] });
    let ts = await estable(MAC, T0, 6, 20);
    await put({ excluidos: [] });
    await ronda(ts, [apM(MAC, 20)]);
    const d = pub.filter(([e]) => e === "ronda").at(-1)[1].deltaGrilla.find((x) => x.mac === MAC);
    assert.deepEqual(d, { mac: MAC, valor: 20, estado: "normal" }, "M3: al sacarlo, el delta lo dice aunque el valor no cambie");
    ts = await estable(MAC, ts + S, 6, 20);
    await ronda(ts, [apM(MAC, 5)]);
    assert.equal((await eventos()).length, 1);
  });

  it("porModelo_se_aplica_por_ap", async () => {
    await put({ porModelo: { F300: { caidaPct: 50 } } });
    const aps = (c) => [apM(MAC, c, { modelo: "F300" }), apM(MAC2, c, { modelo: "Force 300" })];
    let ts = T0;
    for (let i = 0; i < 6; i++, ts += S) await ronda(ts, aps(20));
    await ronda(ts, aps(12)); // caída de 40 %
    const evs = await eventos();
    assert.deepEqual(evs.map((e) => e.mac), [MAC2], "F300 exige 50 %; el otro modelo usa el 30 % general");
  });

  it("ahora_marca_excluido_con_gravedad_cero", async () => {
    const identidad = (mac) => ({ _id: mac, nombre: mac, modelo: "F300", torre: "T1", red: "R", actualizado: new Date() });
    await db().collection("aps").insertMany([identidad(MAC), identidad(MAC2)]);
    const fin = Math.floor(Date.now() / S) * S;
    for (const mac of [MAC, MAC2]) {
      await db().collection("estado_ap").insertOne({
        _id: `${mac}|x`, mac, hora: new Date(fin), fecha: new Date(fin),
        m: [{ ts: fin, clientes: 5, offline: 0, nosta: 5, enLinea: true, lstUpd: fin, hueco: false }],
      });
      await db().collection("eventos").insertOne({
        _id: `${mac}|${fin - 60000}`, mac, torre: "T1", clase: "clientes_en_linea", estado: "abierto", inicioTs: fin - 60000,
        referencia: 20, repeticiones: 1, sinContactoProlongado: false, fecha: new Date(fin), episodios: [],
      });
    }
    await put({ excluidos: [MAC] });
    const colector = { estado: () => ({ ultimaRondaTs: fin, ultimaExitosaTs: fin, ultimoError: null, rondasHoy: 1, huecosHoy: 0, apsEnLinea: 0 }) };
    const app = express();
    app.use("/api", crearRutaAhora({ repos: { ...R, ...E, ...L }, colector, leerConfig: servicio.obtener, logger: mudo }));
    const s = await new Promise((r) => { const x = app.listen(0, "127.0.0.1", () => r(x)); });
    try {
      const b = await (await fetch(`http://127.0.0.1:${s.address().port}/api/ahora`)).json();
      const f = (mac) => b.grilla.filas.find((x) => x.mac === mac);
      assert.equal(f(MAC).excluido, true);
      assert.equal(f(MAC).gravedad, 0);
      assert.equal(f(MAC2).excluido, undefined);
      assert.equal(f(MAC2).gravedad, 2);
      assert.equal(f(MAC).valores.at(-1), 5, "la muestra se sigue mostrando");
    } finally {
      await new Promise((r) => s.close(r));
    }
  });

  it("bajar_ventana_hace_efecto_en_la_ronda_siguiente", async () => {
    let ts = T0;
    for (let i = 0; i < 7; i++, ts += S) await ronda(ts, [apM(MAC, 10)]);
    for (let i = 0; i < 3; i++, ts += S) await ronda(ts, [apM(MAC, 40)]);
    assert.equal((await put({ umbrales: { ventana: 3, minMuestras: 3 } })).status, 200);
    await ronda(ts, [apM(MAC, 40)]);
    ts += S;
    await ronda(ts, [apM(MAC, 20)]); // 50 % respecto de 40: con el buffer sin recortar la referencia sería 10
    assert.equal((await eventos()).length, 1);
  });

  it("excluidos_compara_sin_distinguir_mayusculas", async () => {
    await put({ excluidos: [MAC] });
    const minus = MAC.toLowerCase();
    let ts = T0;
    for (let i = 0; i < 6; i++, ts += S) await ronda(ts, [apM(minus, 20)]);
    await ronda(ts, [apM(minus, 5)]);
    assert.equal((await eventos()).length, 0);
    // y un evento abierto de una MAC guardada en minúsculas también se cierra al excluirla
    await put({ excluidos: [] });
    ts += S;
    for (let i = 0; i < 6; i++, ts += S) await ronda(ts, [apM(minus, 20)]);
    await ronda(ts, [apM(minus, 5)]);
    assert.equal((await eventos())[0].estado, "abierto");
    await put({ excluidos: [MAC] });
    ts += S;
    await ronda(ts, [apM(minus, 5)]);
    assert.equal((await eventos())[0].cierre, "excluido");
  });

  it("modelo_null_con_porModelo_definido_usa_los_umbrales_generales", async () => {
    await put({ porModelo: { F300: { caidaPct: 90 }, constructor: { caidaPct: 90 } } });
    let ts = T0;
    for (let i = 0; i < 6; i++, ts += S) await ronda(ts, [apM(MAC, 20, { modelo: null }), apM(MAC2, 20, { modelo: "constructor" }), apM("AA:00:00:00:00:03", 20)]);
    await ronda(ts, [apM(MAC, 10, { modelo: null }), apM(MAC2, 10, { modelo: "constructor" }), apM("AA:00:00:00:00:03", 10)]);
    assert.deepEqual((await eventos()).map((e) => e.mac).sort(), [MAC, "AA:00:00:00:00:03"], "null y sin modelo usan el 30 %; el otro modelo exige 90 %");
  });

  it("excluido_dentro_de_un_incidente_abierto_cierra_su_evento_y_el_incidente_sigue", async () => {
    const macs = [MAC, MAC2, "AA:00:00:00:00:03"];
    let ts = T0;
    for (let i = 0; i < 6; i++, ts += S) await ronda(ts, macs.map((m) => apM(m, 20)));
    await ronda(ts, macs.map((m) => apM(m, 5)));
    assert.equal(await db().collection("incidentes").countDocuments({ estado: "abierto" }), 1);
    await put({ excluidos: [MAC] });
    ts += S;
    await ronda(ts, macs.map((m) => apM(m, 5)));
    const evs = await eventos();
    const e1 = evs.find((e) => e.mac === MAC);
    assert.equal(e1.cierre, "excluido");
    assert.ok(evs.filter((e) => e.mac !== MAC).every((e) => e.estado === "abierto"));
    assert.equal(await db().collection("incidentes").countDocuments({ estado: "abierto" }), 1, "el incidente sigue con los otros dos");
  });

  it("bajar_muestrasSinContacto_a_mitad_de_una_racha_hace_efecto", async () => {
    let ts = await estable(MAC, T0);
    await put({ umbrales: { muestrasSinContacto: 5 } });
    for (let i = 0; i < 2; i++, ts += S) await ronda(ts, [apM(MAC, 0, { enLinea: false })]);
    assert.equal((await eventos()).length, 0);
    await put({ umbrales: { muestrasSinContacto: 2 } });
    await ronda(ts, [apM(MAC, 0, { enLinea: false })]);
    const evs = await eventos();
    assert.equal(evs.length, 1);
    assert.equal(evs[0].clase, "ap_sin_contacto");
  });
});
