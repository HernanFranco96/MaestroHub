// Sesiones: token, vencimiento, usuario desactivado, cookie y espera tras intentos fallidos. Mongo de prueba.
import { describe, it, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import mongoose from "mongoose";
import { conectarMongoPrueba } from "./conectarMongo.js";
import { leerCookie, cookieSesion, cookieBorrada, exigirAdmin, mismoOrigen, HORAS_SESION } from "../src/auth/sesiones.js";
import { crearLimitador } from "../src/rutas/sesion.js";

const motivoSalto = await conectarMongoPrueba();
const U = motivoSalto ? null : await import("../src/repos/usuarios.js");
const RS = motivoSalto ? null : await import("../src/repos/sesiones.js");
const { crearSesiones } = await import("../src/auth/sesiones.js");

const db = () => mongoose.connection.db;
const H = 3600000;

describe("cookies y roles", () => {
  it("leerCookie toma la cookie pedida entre varias y tolera basura", () => {
    assert.equal(leerCookie("a=1; vigia_sesion=abc_-9; b=2", "vigia_sesion"), "abc_-9");
    assert.equal(leerCookie("vigia_sesion=x", "otra"), null);
    assert.equal(leerCookie(undefined, "vigia_sesion"), null);
    assert.equal(leerCookie("", "vigia_sesion"), null);
    assert.equal(leerCookie("sin_igual; vigia_sesion = t ", "vigia_sesion"), "t");
    assert.equal(leerCookie("vigia_sesion=plantada; a=1; vigia_sesion=buena", "vigia_sesion"), null, "repetida: ninguna");
  });

  it("mismoOrigen: Origin con el mismo host:puerto, o sin Origin solo Sec-Fetch-Site same-origin", () => {
    const h = "10.10.131.114:8081";
    assert.equal(mismoOrigen({ host: h, origin: "http://10.10.131.114:8081" }), true);
    assert.equal(mismoOrigen({ host: "Vigia.Local", origin: "https://vigia.local" }), true);
    assert.equal(mismoOrigen({ host: h, origin: "http://10.10.131.114:8080" }), false, "otro puerto del mismo host");
    assert.equal(mismoOrigen({ host: h, origin: "http://10.10.131.114" }), false);
    assert.equal(mismoOrigen({ host: h, origin: "null" }), false);
    assert.equal(mismoOrigen({ host: h, origin: "no es url" }), false);
    assert.equal(mismoOrigen({ host: h, origin: "file://10.10.131.114:8081" }), false);
    assert.equal(mismoOrigen({ origin: "http://10.10.131.114:8081" }), false, "sin Host");
    assert.equal(mismoOrigen({ host: h }), false, "sin Origin ni Sec-Fetch-Site");
    assert.equal(mismoOrigen({ host: h, "sec-fetch-site": "same-site" }), false);
    assert.equal(mismoOrigen({ host: h, "sec-fetch-site": "same-origin" }), true);
  });

  it("la cookie de sesión dura 12 h y no la lee JavaScript", () => {
    assert.equal(HORAS_SESION, 12);
    assert.equal(cookieSesion("tok"), "vigia_sesion=tok; HttpOnly; SameSite=Strict; Path=/; Max-Age=43200");
    assert.equal(cookieBorrada(), "vigia_sesion=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0");
  });

  it("exigirAdmin deja pasar solo al administrador", () => {
    const correr = (usuario) => {
      let estado = null, cuerpo = null, paso = false;
      const res = { status(s) { estado = s; return this; }, json(b) { cuerpo = b; } };
      exigirAdmin({ usuario }, res, () => { paso = true; });
      return { estado, cuerpo, paso };
    };
    assert.deepEqual(correr({ usuario: "a", rol: "admin", nombre: "A" }), { estado: null, cuerpo: null, paso: true });
    assert.deepEqual(correr({ usuario: "o", rol: "operador", nombre: "O" }), { estado: 403, cuerpo: { error: "solo_admin" }, paso: false });
    assert.deepEqual(correr(undefined), { estado: 403, cuerpo: { error: "solo_admin" }, paso: false });
  });
});

describe("limitador de intentos", () => {
  it("5 fallos seguidos por usuario: espera 30 s, luego se duplica hasta 15 min", () => {
    let t = 0;
    const l = crearLimitador({ ahora: () => t });
    for (let i = 0; i < 5; i++) {
      assert.equal(l.espera("ana", "1.1.1.1"), 0);
      l.fallo("ana", `9.9.9.${i}`);
    }
    assert.equal(l.espera("ana", "2.2.2.2"), 30, "bloquea al usuario aunque cambie la IP");
    t += 29000;
    assert.equal(l.espera("ana", "2.2.2.2"), 1);
    t += 1000;
    assert.equal(l.espera("ana", "2.2.2.2"), 0);
    l.fallo("ana", "2.2.2.2");
    assert.equal(l.espera("ana", "2.2.2.2"), 60, "otro fallo seguido duplica la espera");
    for (let i = 0; i < 10; i++) { t += 3600000; l.fallo("ana", "2.2.2.2"); }
    assert.equal(l.espera("ana", "2.2.2.2"), 900, "tope de 15 min");
    l.exito("ana");
    assert.equal(l.espera("ana", "5.5.5.5"), 0, "un ingreso correcto corta la racha del usuario");
    assert.equal(l.espera("beto", "2.2.2.2"), 900, "pero no la de la IP");
    for (let i = 0; i < 4; i++) l.fallo("ana", "5.5.5.5");
    assert.equal(l.espera("ana", "5.5.5.5"), 0, "tras el éxito vuelve a contar desde cero");
  });

  it("los intentos en curso cuentan: en paralelo no se pasa del cupo", () => {
    let t = 0;
    const l = crearLimitador({ ahora: () => t });
    for (let i = 0; i < 5; i++) assert.equal(l.reservar("ana", "1.1.1.1"), 0, `intento ${i + 1}`);
    assert.equal(l.reservar("ana", "6.6.6.6"), 1, "el 6.º en curso del mismo usuario espera");
    assert.equal(l.reservar("beto", "1.1.1.1"), 1, "y el 6.º en curso desde la misma IP también");
    l.liberar("ana", "1.1.1.1");
    assert.equal(l.reservar("ana", "1.1.1.1"), 0, "al terminar uno sin fallo se libera su lugar");
    for (let i = 0; i < 5; i++) { l.fallo("ana", "1.1.1.1"); l.liberar("ana", "1.1.1.1"); }
    assert.equal(l.reservar("ana", "1.1.1.1"), 30);
    t += 30000;
    assert.equal(l.reservar("ana", "7.7.7.7"), 0, "pasada la espera, un intento");
    assert.equal(l.reservar("ana", "8.8.8.8"), 1, "solo uno a la vez después de una espera");
    l.liberar("ana", "7.7.7.7");
    l.exito("ana");
    assert.equal(l.reservar("ana", "8.8.8.8"), 0);
  });

  it("5 fallos seguidos desde una IP con usuarios distintos bloquean la IP", () => {
    let t = 0;
    const l = crearLimitador({ ahora: () => t });
    for (let i = 0; i < 5; i++) l.fallo(`u${i}`, "3.3.3.3");
    assert.equal(l.espera("otro", "3.3.3.3"), 30);
    assert.equal(l.espera("otro", "4.4.4.4"), 0);
  });

  it("no crece sin límite en memoria", () => {
    let t = 0;
    const l = crearLimitador({ ahora: () => t, maxEntradas: 100 });
    for (let i = 0; i < 1000; i++) { t += 1; l.fallo(`u${i}`, `ip${i}`); }
    assert.ok(l.tamano() <= 100, `tamaño ${l.tamano()}`);
  });
});

describe("sesiones", { skip: motivoSalto }, () => {
  let reloj, s;
  before(async () => {
    await db().dropDatabase();
    await U.asegurarIndicesUsuarios();
    await RS.asegurarIndicesSesiones();
    await U.crearUsuario({ usuario: "ana", nombre: "Ana", rol: "admin", hash: "x" });
    await U.crearUsuario({ usuario: "beto", nombre: "Beto", rol: "operador", hash: "x" });
  });
  beforeEach(async () => {
    await db().collection("sesiones").deleteMany({});
    await U.actualizarUsuario("beto", { activo: true });
    reloj = Date.now();
    s = crearSesiones({ ahora: () => reloj });
  });
  after(async () => { await mongoose.disconnect(); });

  it("crear y leer: token aleatorio, en la base solo su sha256", async () => {
    const { token, vence } = await s.crearSesion("ana");
    assert.match(token, /^[A-Za-z0-9_-]{43}$/);
    assert.equal(vence, reloj + 12 * H);
    const doc = await db().collection("sesiones").findOne({});
    assert.equal(doc._id, createHash("sha256").update(token).digest("hex"));
    assert.equal(doc.usuario, "ana");
    assert.ok(doc.vence instanceof Date);
    assert.equal(JSON.stringify(doc).includes(token), false, "el token no se guarda");
    assert.deepEqual(await s.leerSesion(token), { usuario: "ana", rol: "admin", nombre: "Ana" });
    const otra = await s.crearSesion("ana");
    assert.notEqual(otra.token, token);
  });

  it("índice TTL sobre vence", async () => {
    const ttl = (await db().collection("sesiones").indexes()).find((i) => i.key.vence === 1);
    assert.equal(ttl?.expireAfterSeconds, 0);
  });

  it("vencida, inexistente o mal formada: null", async () => {
    const { token } = await s.crearSesion("ana");
    reloj += 12 * H - 1;
    assert.ok(await s.leerSesion(token));
    reloj += 1;
    assert.equal(await s.leerSesion(token), null, "a las 12 h exactas ya venció, aunque el TTL no la haya borrado");
    for (const t of [null, undefined, "", "x", "a".repeat(43), "a".repeat(5000), 7]) assert.equal(await s.leerSesion(t), null);
  });

  it("usuario desactivado o borrado: null", async () => {
    const { token } = await s.crearSesion("beto");
    assert.equal((await s.leerSesion(token)).rol, "operador");
    await U.actualizarUsuario("beto", { activo: false });
    assert.equal(await s.leerSesion(token), null);
    const fantasma = await s.crearSesion("nadie");
    assert.equal(await s.leerSesion(fantasma.token), null);
  });

  it("el rol se lee del usuario en cada pedido", async () => {
    const { token } = await s.crearSesion("beto");
    await U.actualizarUsuario("beto", { rol: "admin" });
    assert.equal((await s.leerSesion(token)).rol, "admin");
    await U.actualizarUsuario("beto", { rol: "operador" });
  });

  it("borrarSesion y borrarSesionesDe", async () => {
    const a1 = await s.crearSesion("ana"), a2 = await s.crearSesion("ana"), b = await s.crearSesion("beto");
    await s.borrarSesion(a1.token);
    assert.equal(await s.leerSesion(a1.token), null);
    assert.ok(await s.leerSesion(a2.token));
    await s.borrarSesion("basura");
    await s.borrarSesionesDe("ana");
    assert.equal(await s.leerSesion(a2.token), null);
    assert.ok(await s.leerSesion(b.token));
  });
});
