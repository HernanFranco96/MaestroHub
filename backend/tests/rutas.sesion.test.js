// Acceso por HTTP: sesión con cookie, roles, espera tras fallos y administración de usuarios. Mongo de prueba.
// La app se arma en el mismo orden que app.js: /api y /api/salud libres, rutaSesion, exigirSesion, el resto.
import { describe, it, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import express, { Router } from "express";
import mongoose from "mongoose";
import { conectarMongoPrueba } from "./conectarMongo.js";

const motivoSalto = await conectarMongoPrueba();
const U = motivoSalto ? null : await import("../src/repos/usuarios.js");
const RS = motivoSalto ? null : await import("../src/repos/sesiones.js");
const C = motivoSalto ? null : await import("../src/repos/config.js");
const { hashClave, verificarClave } = await import("../src/auth/claves.js");
const { crearSesiones, exigirMismoOrigen } = await import("../src/auth/sesiones.js");
const { crearRutaSesion, crearLimitador } = await import("../src/rutas/sesion.js");
const { crearRutaUsuarios } = await import("../src/rutas/usuarios.js");
const { crearRutaConfig } = await import("../src/rutas/config.js");
const { crearServicioConfig } = await import("../src/config/servicioConfig.js");

const db = () => mongoose.connection.db;
const mudo = { info() {}, warn() {}, error() {}, debug() {} };
const CLAVE = "clave-de-prueba-1";

let servidor, base, reloj, sesiones, lim;
// Un limitador nuevo por prueba: los fallos de una no dejan en espera a la siguiente.
const limitador = Object.fromEntries(["espera", "reservar", "liberar", "fallo", "exito"].map((f) => [f, (...a) => lim[f](...a)]));

function armarApp() {
  const app = express();
  app.set("trust proxy", 1);
  app.use("/api", exigirMismoOrigen);
  sesiones = crearSesiones({ ahora: () => reloj });
  app.get("/api", (_req, res) => res.json({ status: "ok" }));
  const salud = Router();
  salud.get("/salud", (_req, res) => res.json({ ok: true }));
  app.use("/api", salud);
  app.use("/api", crearRutaSesion({ sesiones, ahora: () => reloj, limitador, logger: mudo }));
  app.use("/api", sesiones.exigirSesion);
  const ahora = Router();
  ahora.get("/ahora", (req, res) => res.json({ quien: req.usuario }));
  app.use("/api", ahora);
  const servicio = crearServicioConfig({ repos: C, logger: mudo, ahora: () => reloj });
  app.use("/api", crearRutaConfig({ repos: C, servicio, ahora: () => reloj, logger: mudo }));
  app.use("/api", crearRutaUsuarios({ sesiones, logger: mudo }));
  return app;
}

const cookieDe = (r) => r.headers.get("set-cookie")?.split(";")[0];
// origen: por defecto el del servidor (como el navegador en una página de la app); null, sin Origin.
const pedir = (ruta, { metodo = "GET", cookie, cuerpo, ip, origen = new URL(base).origin, extra = {} } = {}) => fetch(base + ruta, {
  method: metodo,
  headers: {
    ...extra,
    ...(origen ? { origin: origen } : {}),
    ...(cookie ? { cookie } : {}),
    ...(cuerpo !== undefined ? { "content-type": "application/json" } : {}),
    ...(ip ? { "x-forwarded-for": ip } : {}),
  },
  body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
});
const entrar = (usuario, clave = CLAVE, ip) => pedir("/sesion", { metodo: "POST", cuerpo: { usuario, clave }, ip });
async function cookieOk(usuario, clave = CLAVE) {
  const r = await entrar(usuario, clave);
  assert.equal(r.status, 200, `entrar como ${usuario}`);
  return cookieDe(r);
}

describe("acceso", { skip: motivoSalto }, () => {
  let hash;
  before(async () => {
    await db().dropDatabase();
    await U.asegurarIndicesUsuarios();
    await RS.asegurarIndicesSesiones();
    await C.asegurarIndicesConfig();
    hash = await hashClave(CLAVE);
    reloj = Date.now();
    servidor = await new Promise((r) => { const x = armarApp().listen(0, "127.0.0.1", () => r(x)); });
    base = `http://127.0.0.1:${servidor.address().port}/api`;
  });
  beforeEach(async () => {
    for (const c of ["usuarios", "sesiones", "config", "config_historial"]) await db().collection(c).deleteMany({});
    await U.crearUsuario({ usuario: "ana", nombre: "Ana Pérez", rol: "admin", hash });
    await U.crearUsuario({ usuario: "beto", nombre: "Beto", rol: "operador", hash });
    reloj = Date.now();
    lim = crearLimitador({ ahora: () => reloj });
  });
  after(async () => {
    await new Promise((r) => servidor.close(r));
    await mongoose.disconnect();
  });

  it("sin cookie: la API da 401 sin_sesion; /api y /api/salud quedan libres", async () => {
    const r = await pedir("/ahora");
    assert.equal(r.status, 401);
    assert.deepEqual(await r.json(), { error: "sin_sesion" });
    assert.equal((await pedir("/ahora", { cookie: "vigia_sesion=inventada" })).status, 401);
    assert.equal((await pedir("/no-existe")).status, 401, "ni siquiera se revela qué rutas existen");
    assert.equal((await pedir("/config", { metodo: "PUT", cuerpo: {} })).status, 401);
    assert.equal((await fetch(base)).status, 200);
    assert.equal((await pedir("/salud")).status, 200);
  });

  it("entrar: cookie HttpOnly, SameSite=Strict, Path=/, Max-Age=43200 y con ella la API responde", async () => {
    const r = await entrar("Ana", CLAVE);
    assert.equal(r.status, 200);
    assert.deepEqual(await r.json(), { usuario: "ana", nombre: "Ana Pérez", rol: "admin" });
    const sc = r.headers.get("set-cookie");
    assert.match(sc, /^vigia_sesion=[A-Za-z0-9_-]{43}; HttpOnly; SameSite=Strict; Path=\/; Max-Age=43200$/);
    const cookie = cookieDe(r);
    const a = await pedir("/ahora", { cookie });
    assert.equal(a.status, 200);
    assert.deepEqual(await a.json(), { quien: { usuario: "ana", rol: "admin", nombre: "Ana Pérez" } });
    const g = await pedir("/sesion", { cookie });
    assert.equal(g.status, 200);
    assert.deepEqual(await g.json(), { usuario: "ana", nombre: "Ana Pérez", rol: "admin" });
    assert.equal((await pedir("/sesion")).status, 401);
  });

  it("credenciales malas: 401 credenciales, sin cookie", async () => {
    for (const [u, c] of [["ana", "otra-clave-x"], ["nadie", CLAVE], ["ana", ""], ["", CLAVE]]) {
      const r = await entrar(u, c, `10.0.0.${u.length}`);
      assert.equal(r.status, 401, `${u}/${c}`);
      assert.deepEqual(await r.json(), { error: "credenciales" });
      assert.equal(r.headers.get("set-cookie"), null);
    }
    assert.equal((await pedir("/sesion", { metodo: "POST", cuerpo: { usuario: 1, clave: [] } })).status, 400);
    assert.equal((await pedir("/sesion", { metodo: "POST", cuerpo: { usuario: "ana", clave: "x".repeat(2000) } })).status, 400);
  });

  it("usuario desactivado: no entra y su sesión abierta da 401 en el siguiente pedido", async () => {
    const cookie = await cookieOk("beto");
    assert.equal((await pedir("/ahora", { cookie })).status, 200);
    await U.actualizarUsuario("beto", { activo: false });
    assert.equal((await pedir("/ahora", { cookie })).status, 401);
    assert.equal((await entrar("beto")).status, 401);
  });

  it("sesión con vence pasado: 401", async () => {
    const cookie = await cookieOk("ana");
    reloj += 12 * 3600000;
    assert.equal((await pedir("/ahora", { cookie })).status, 401);
  });

  it("salir: 204, borra la cookie y la sesión ya no sirve", async () => {
    const cookie = await cookieOk("ana");
    const r = await pedir("/sesion", { metodo: "DELETE", cookie });
    assert.equal(r.status, 204);
    assert.match(r.headers.get("set-cookie"), /^vigia_sesion=; .*Max-Age=0/);
    assert.equal((await pedir("/ahora", { cookie })).status, 401);
    assert.equal((await pedir("/sesion", { metodo: "DELETE" })).status, 204, "sin sesión también");
  });

  it("6.º intento fallido seguido: 429 con los segundos de espera, aun con la clave correcta", async () => {
    for (let i = 0; i < 5; i++) assert.equal((await entrar("ana", "mala-mala-1", "10.1.1.1")).status, 401);
    const r = await entrar("ana", CLAVE, "10.2.2.2");
    assert.equal(r.status, 429);
    assert.deepEqual(await r.json(), { error: "espera", segundos: 30 });
    assert.equal(r.headers.get("set-cookie"), null);
    assert.equal((await entrar("beto", CLAVE, "10.2.2.2")).status, 200, "otro usuario desde otra IP sigue entrando");
    reloj += 30000;
    assert.equal((await entrar("ana", CLAVE, "10.2.2.2")).status, 200, "pasada la espera entra");
  });

  it("5 fallos desde una IP con usuarios distintos: 429 para esa IP", async () => {
    for (let i = 0; i < 5; i++) assert.equal((await entrar(`nadie${i}`, "x-x-x-x-x", "10.3.3.3")).status, 401);
    assert.equal((await entrar("ana", CLAVE, "10.3.3.3")).status, 429);
    assert.equal((await entrar("ana", CLAVE, "10.4.4.4")).status, 200);
  });

  it("cambiar la propia clave: exige la actual y al menos 10 caracteres; cierra las otras sesiones", async () => {
    const c1 = await cookieOk("beto"), c2 = await cookieOk("beto");
    const put = (cuerpo, cookie = c1) => pedir("/sesion/clave", { metodo: "PUT", cookie, cuerpo });
    assert.equal((await put({ actual: CLAVE, nueva: "corta" })).status, 400);
    const mal = await put({ actual: "no-es-la-actual", nueva: "nueva-clave-larga" });
    assert.equal(mal.status, 400);
    assert.deepEqual(await mal.json(), { error: "clave_actual" });
    assert.equal((await put({ actual: CLAVE, nueva: "nueva-clave-larga" }, null)).status, 401, "sin sesión");
    const r = await put({ actual: CLAVE, nueva: "nueva-clave-larga" });
    assert.equal(r.status, 204);
    const nueva = cookieDe(r);
    assert.ok(nueva, "la sesión actual se renueva");
    assert.equal((await pedir("/ahora", { cookie: c2 })).status, 401, "la otra sesión se cerró");
    assert.equal((await pedir("/ahora", { cookie: nueva })).status, 200);
    assert.ok(await verificarClave("nueva-clave-larga", (await U.leerUsuario("beto")).hash));
  });

  it("escrituras desde otro origen: 403 origen, aun con la cookie", async () => {
    const cookie = await cookieOk("ana");
    const otroPuerto = `http://127.0.0.1:${Number(new URL(base).port) + 1}`;
    for (const [ruta, metodo, cuerpo] of [
      ["/sesion", "POST", { usuario: "ana", clave: CLAVE }], ["/config", "PUT", { umbrales: { caidaPct: 40 } }],
      ["/sesion", "DELETE", undefined], ["/usuarios", "POST", { usuario: "zzz", nombre: "Z", rol: "admin", clave: CLAVE }],
    ]) {
      for (const [origen, extra] of [[otroPuerto, {}], ["null", {}], [null, {}], [null, { "sec-fetch-site": "same-site" }]]) {
        const r = await pedir(ruta, { metodo, cookie, cuerpo, origen, extra });
        assert.equal(r.status, 403, `${metodo} ${ruta} origen=${origen} ${JSON.stringify(extra)}`);
        assert.deepEqual(await r.json(), { error: "origen" });
      }
    }
    assert.equal(await db().collection("config_historial").countDocuments(), 0);
    assert.equal(await U.leerUsuario("zzz"), null);
    assert.equal((await pedir("/ahora", { cookie })).status, 200, "la sesión sigue: el DELETE no se aplicó");
    assert.equal((await pedir("/ahora", { cookie, origen: otroPuerto })).status, 200, "las lecturas no se controlan");
    const r = await pedir("/sesion", { metodo: "POST", cuerpo: { usuario: "ana", clave: CLAVE }, origen: null, extra: { "sec-fetch-site": "same-origin" } });
    assert.equal(r.status, 200, "sin Origin vale Sec-Fetch-Site: same-origin");
  });

  it("cookie repetida (plantada desde otro puerto): sin sesión", async () => {
    const cookie = await cookieOk("ana");
    assert.equal((await pedir("/ahora", { cookie: `vigia_sesion=${"a".repeat(43)}; ${cookie}` })).status, 401);
    assert.equal((await pedir("/ahora", { cookie: `${cookie}; ${cookie}` })).status, 401);
    assert.equal((await pedir("/ahora", { cookie: `otra=1; ${cookie}` })).status, 200);
  });

  it("10 ingresos fallidos en paralelo: a lo sumo 5 se prueban, el resto 429", async () => {
    const rs = await Promise.all(Array.from({ length: 10 }, () => entrar("ana", "mala-mala-1", "10.5.5.5")));
    const estados = rs.map((r) => r.status);
    const probados = estados.filter((e) => e === 401).length;
    assert.ok(probados >= 1 && probados <= 5, `estados ${estados}`);
    assert.equal(estados.filter((e) => e === 429).length, 10 - probados, `estados ${estados}`);
    assert.equal((await entrar("ana", CLAVE, "10.6.6.6")).status, 429, "el usuario quedó en espera");
  });

  it("10 cambios de clave con la actual mala en paralelo: a lo sumo 5 se prueban, el resto 429", async () => {
    const cookie = await cookieOk("beto");
    const rs = await Promise.all(Array.from({ length: 10 }, () =>
      pedir("/sesion/clave", { metodo: "PUT", cookie, cuerpo: { actual: "no-es-la-actual", nueva: "nueva-clave-larga" }, ip: "10.7.7.7" })));
    const estados = rs.map((r) => r.status);
    const probados = estados.filter((e) => e === 400).length;
    assert.ok(probados >= 1 && probados <= 5, `estados ${estados}`);
    assert.equal(estados.filter((e) => e === 429).length, 10 - probados, `estados ${estados}`);
    const r = await pedir("/sesion/clave", { metodo: "PUT", cookie, cuerpo: { actual: CLAVE, nueva: "nueva-clave-larga" }, ip: "10.8.8.8" });
    assert.equal(r.status, 429, "ni con la actual correcta mientras espera");
  });

  it("entrar bien corta la racha del usuario pero no la de la IP", async () => {
    for (let i = 0; i < 4; i++) assert.equal((await entrar(`otro${i}`, "x-x-x-x-x", "10.9.9.9")).status, 401);
    assert.equal((await entrar("ana", CLAVE, "10.9.9.9")).status, 200);
    assert.equal((await entrar("otro9", "x-x-x-x-x", "10.9.9.9")).status, 401, "5.º fallo de la IP");
    assert.equal((await entrar("ana", CLAVE, "10.9.9.9")).status, 429);
  });

  it("operador: PUT /api/config da 403 solo_admin y /api/usuarios también", async () => {
    const cookie = await cookieOk("beto");
    const r = await pedir("/config", { metodo: "PUT", cookie, cuerpo: { umbrales: { caidaPct: 40 } } });
    assert.equal(r.status, 403);
    assert.deepEqual(await r.json(), { error: "solo_admin" });
    assert.equal(await db().collection("config_historial").countDocuments(), 0);
    assert.equal((await pedir("/config", { cookie })).status, 200, "leer la configuración sí puede");
    assert.equal((await pedir("/usuarios", { cookie })).status, 403);
    assert.equal((await pedir("/usuarios", { metodo: "POST", cookie, cuerpo: { usuario: "zz", nombre: "Z", rol: "admin", clave: CLAVE } })).status, 403);
    assert.equal((await pedir("/usuarios/beto", { metodo: "PUT", cookie, cuerpo: { rol: "admin" } })).status, 403);
    assert.equal((await U.leerUsuario("beto")).rol, "operador");
  });

  it("admin: PUT /api/config guarda el usuario de la sesión en el historial", async () => {
    const cookie = await cookieOk("ana");
    const r = await pedir("/config", { metodo: "PUT", cookie, cuerpo: { umbrales: { caidaPct: 40 } } });
    assert.equal(r.status, 200);
    const h = await db().collection("config_historial").findOne({});
    assert.equal(h.usuario, "ana");
  });

  it("admin: lista, crea y edita usuarios sin exponer el hash", async () => {
    const cookie = await cookieOk("ana");
    const l = await (await pedir("/usuarios", { cookie })).json();
    assert.deepEqual(l.usuarios.map((u) => [u.usuario, u.rol, u.activo]), [["ana", "admin", true], ["beto", "operador", true]]);
    assert.equal(JSON.stringify(l).includes("scrypt"), false);
    const nuevo = { usuario: "Carla.M", nombre: "Carla", rol: "operador", clave: "clave-de-carla" };
    const c = await pedir("/usuarios", { metodo: "POST", cookie, cuerpo: nuevo });
    assert.equal(c.status, 201);
    assert.deepEqual(await c.json(), { usuario: "carla.m", nombre: "Carla", rol: "operador", activo: true });
    assert.equal((await pedir("/usuarios", { metodo: "POST", cookie, cuerpo: nuevo })).status, 409);
    for (const malo of [
      { ...nuevo, usuario: "x" }, { ...nuevo, usuario: "con espacio" }, { ...nuevo, rol: "jefe" }, { ...nuevo, clave: "corta" },
      { ...nuevo, nombre: "" }, { ...nuevo, extra: 1 }, { usuario: "zzz", nombre: "Z", rol: "admin" },
    ]) assert.equal((await pedir("/usuarios", { metodo: "POST", cookie, cuerpo: malo })).status, 400, JSON.stringify(malo));
    assert.equal((await cookieOk("carla.m", "clave-de-carla")) !== undefined, true);
    const e = await pedir("/usuarios/beto", { metodo: "PUT", cookie, cuerpo: { nombre: "Beto B", rol: "admin" } });
    assert.equal(e.status, 200);
    assert.deepEqual(await e.json(), { usuario: "beto", nombre: "Beto B", rol: "admin", activo: true });
    assert.equal((await pedir("/usuarios/nadie", { metodo: "PUT", cookie, cuerpo: { nombre: "x" } })).status, 404);
    assert.equal((await pedir("/usuarios/beto", { metodo: "PUT", cookie, cuerpo: { activo: "no" } })).status, 400);
    assert.equal((await pedir("/usuarios/beto", { metodo: "PUT", cookie, cuerpo: { hash: "x" } })).status, 400);
    assert.equal((await pedir("/usuarios/beto", { metodo: "PUT", cookie, cuerpo: { clave: "corta" } })).status, 400);
  });

  it("desactivar o cambiar la clave de un usuario cierra sus sesiones", async () => {
    const admin = await cookieOk("ana");
    let beto = await cookieOk("beto");
    assert.equal((await pedir("/usuarios/beto", { metodo: "PUT", cookie: admin, cuerpo: { clave: "otra-clave-larga" } })).status, 200);
    assert.equal((await pedir("/ahora", { cookie: beto })).status, 401);
    beto = await cookieOk("beto", "otra-clave-larga");
    assert.equal((await pedir("/usuarios/beto", { metodo: "PUT", cookie: admin, cuerpo: { activo: false } })).status, 200);
    assert.equal(await db().collection("sesiones").countDocuments({ usuario: "beto" }), 0);
    assert.equal((await pedir("/ahora", { cookie: beto })).status, 401);
  });

  it("no se puede dejar 0 administradores activos: 409 ultimo_admin", async () => {
    const cookie = await cookieOk("ana");
    for (const cuerpo of [{ activo: false }, { rol: "operador" }]) {
      const r = await pedir("/usuarios/ana", { metodo: "PUT", cookie, cuerpo });
      assert.equal(r.status, 409, JSON.stringify(cuerpo));
      assert.deepEqual(await r.json(), { error: "ultimo_admin" });
    }
    const u = await U.leerUsuario("ana");
    assert.equal(u.activo, true);
    assert.equal(u.rol, "admin");
    // Con otro admin activo sí se puede, y dos pedidos a la vez no dejan la base sin admin.
    await U.actualizarUsuario("beto", { rol: "admin" });
    const [a, b] = await Promise.all([
      pedir("/usuarios/ana", { metodo: "PUT", cookie, cuerpo: { rol: "operador" } }),
      pedir("/usuarios/beto", { metodo: "PUT", cookie, cuerpo: { activo: false } }),
    ]);
    // El que pierde da 409, o 403 si ana ya había dejado de ser admin al leerse su sesión.
    const estados = [a.status, b.status].sort();
    assert.equal(estados[0], 200);
    assert.ok([403, 409].includes(estados[1]), `estados ${estados}`);
    assert.equal(await U.contarAdminsActivos(), 1);
  });
});
