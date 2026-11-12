import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { io as clienteIo } from "socket.io-client";
import { crearSockets } from "../src/sockets.js";

const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
// Sesiones de prueba: token -> usuario. leerSesion es lo único que sockets.js usa de auth.
const validas = new Map([["tok-ana", { usuario: "ana", rol: "admin", nombre: "Ana" }]]);
const leerSesion = async (token) => validas.get(token) ?? null;
// origen: por defecto el del servidor, como el navegador en una página de la app; null, sin Origin.
const conectar = (url, cookie = "vigia_sesion=tok-ana", origen = new URL(url).origin) => new Promise((resolve, reject) => {
  const extraHeaders = { ...(cookie ? { cookie } : {}), ...(origen ? { origin: origen } : {}) };
  const s = clienteIo(url, { transports: ["websocket"], reconnection: false, extraHeaders });
  s.once("connect", () => resolve(s));
  s.once("connect_error", (e) => { s.close(); reject(e); });
});
const recibir = (socket, evento) => new Promise((r) => socket.once(evento, r));

describe("sockets", () => {
  let server, url, sockets;
  const clientes = [];
  const nuevoCliente = async () => { const s = await conectar(url); clientes.push(s); return s; };

  before(async () => {
    server = http.createServer((_req, res) => res.end("ok"));
    sockets = crearSockets(server, { leerSesion });
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    url = `http://127.0.0.1:${server.address().port}`;
  });
  after(async () => {
    for (const c of clientes) c.close();
    await sockets.cerrar();
  });

  it("no_envia_snapshot_al_conectar", async () => {
    const s = await nuevoCliente();
    const recibidos = [];
    s.onAny((ev, d) => recibidos.push([ev, d]));
    await esperar(300);
    assert.deepEqual(recibidos, []);
  });

  it("sin_cors: no abre origenes ni sirve el cliente", async () => {
    const r = await fetch(`${url}/socket.io/?EIO=4&transport=polling`, { headers: { Origin: "http://otro.example" } });
    assert.equal(r.headers.get("access-control-allow-origin"), null);
    const js = await fetch(`${url}/socket.io/socket.io.js`);
    assert.notEqual(js.headers.get("content-type")?.includes("javascript"), true);
  });

  it("alarma_llega_a_conectados", async () => {
    const a = await nuevoCliente(), b = await nuevoCliente();
    const pa = recibir(a, "alarma"), pb = recibir(b, "alarma");
    const alarma = { id: "torre|T1|1", alcance: "torre", clave: "T1", estado: "abierto", inicioTs: 1, cantidadAps: 3, repeticiones: 1 };
    sockets.publicar("alarma", alarma);
    assert.deepEqual(await pa, alarma);
    assert.deepEqual(await pb, alarma);
  });

  it("solo publica ronda y alarma", async () => {
    const s = await nuevoCliente();
    const vistos = [];
    s.onAny((ev) => vistos.push(ev));
    sockets.publicar("otra_cosa", { x: 1 });
    const p = recibir(s, "ronda");
    sockets.publicar("ronda", { ts: 1, hueco: false, ceguera: false, resumen: {}, deltaGrilla: [] });
    await p;
    assert.deepEqual(vistos, ["ronda"]);
  });

  it("ronda_menor_a_30kb: 324 AP, todos con delta", async () => {
    const s = await nuevoCliente();
    const deltaGrilla = Array.from({ length: 324 }, (_, i) => ({
      mac: `AA:BB:CC:DD:${String(i >> 8).padStart(2, "0")}:${(i & 255).toString(16).padStart(2, "0").toUpperCase()}`,
      valor: 100 + (i % 50), estado: i % 3 === 0 ? "sin_contacto" : "normal",
    }));
    const ronda = { ts: 1790000000000, hueco: false, ceguera: false, resumen: { aps: 324, apsEnLinea: 300, apsSinContacto: 24, clientes: 9000 }, deltaGrilla };
    const p = recibir(s, "ronda");
    sockets.publicar("ronda", ronda);
    const llego = await p;
    assert.equal(llego.deltaGrilla.length, 324);
    const bytes = Buffer.byteLength(JSON.stringify(llego));
    assert.ok(bytes < 30 * 1024, `la ronda pesa ${bytes} bytes`);
  });

  it("I5: ronda_menor_a_30kb aunque los 324 AP falten (todos sin_datos)", async () => {
    const s = await nuevoCliente();
    const deltaGrilla = Array.from({ length: 324 }, (_, i) => ({
      mac: `AA:BB:CC:DD:${String(i >> 8).padStart(2, "0")}:${(i & 255).toString(16).padStart(2, "0").toUpperCase()}`,
      valor: null, estado: "sin_datos",
    }));
    const p = recibir(s, "ronda");
    sockets.publicar("ronda", { ts: 1790000000000, hueco: false, ceguera: false, resumen: { aps: 324, apsEnLinea: 0, apsSinContacto: 0, clientes: 0 }, deltaGrilla });
    const bytes = Buffer.byteLength(JSON.stringify(await p));
    assert.ok(bytes < 30 * 1024, `la ronda pesa ${bytes} bytes`);
  });

  it("sin cookie o con sesión inválida: connect_error sin_sesion", async () => {
    for (const cookie of [null, "otra=1", "vigia_sesion=inventada"]) {
      await assert.rejects(conectar(url, cookie), (e) => e.message === "sin_sesion", `cookie=${cookie}`);
    }
  });

  it("handshake desde otro origen o sin Origin: no conecta aunque traiga la cookie", async () => {
    const otroPuerto = `http://127.0.0.1:${Number(new URL(url).port) + 1}`;
    for (const origen of [otroPuerto, "null", null]) {
      await assert.rejects(conectar(url, "vigia_sesion=tok-ana", origen), `origen=${origen}`);
    }
    const r = await fetch(`${url}/socket.io/?EIO=4&transport=polling`, { headers: { cookie: "vigia_sesion=tok-ana", origin: otroPuerto } });
    assert.equal(r.status, 403);
    const ok = await fetch(`${url}/socket.io/?EIO=4&transport=polling`, { headers: { "sec-fetch-site": "same-origin" } });
    assert.equal(ok.status, 200, "polling del mismo origen sin Origin (Sec-Fetch-Site) sí abre el transporte");
  });

  // Despliegue por HTTP y por IP: el navegador no manda Sec-Fetch-Site (origen no confiable) y un GET del mismo origen no
  // trae Origin, así que el polling de Socket.IO se rechaza. Por eso el cliente (useTiempoReal) usa solo websocket,
  // cuyo handshake sí lleva Origin. El polling no se usa.
  it("websocket con Origin igual a Host y sin Sec-Fetch-Site: conecta (como el navegador en HTTP por IP)", async () => {
    const s = await new Promise((resolve, reject) => {
      const c = clienteIo(url, {
        transports: ["websocket"], reconnection: false, extraHeaders: { cookie: "vigia_sesion=tok-ana", origin: new URL(url).origin },
      });
      c.once("connect", () => resolve(c));
      c.once("connect_error", (e) => { c.close(); reject(e); });
    });
    clientes.push(s);
    assert.equal(s.connected, true);
  });

  it("polling sin Origin ni Sec-Fetch-Site: 403 (el cliente no lo usa; solo websocket)", async () => {
    const r = await fetch(`${url}/socket.io/?EIO=4&transport=polling`, { headers: { cookie: "vigia_sesion=tok-ana" } });
    assert.equal(r.status, 403);
  });

  it("cookie de sesión repetida: sin_sesion", async () => {
    await assert.rejects(conectar(url, "vigia_sesion=tok-ana; vigia_sesion=inventada"), (e) => e.message === "sin_sesion");
  });

  it("si leer la sesión falla, no conecta", async () => {
    const otro = http.createServer();
    const so = crearSockets(otro, { leerSesion: async () => { throw new Error("base caída"); }, logger: { warn() {}, error() {} } });
    await new Promise((r) => otro.listen(0, "127.0.0.1", r));
    try {
      await assert.rejects(conectar(`http://127.0.0.1:${otro.address().port}`), (e) => e.message === "error_interno");
    } finally {
      await so.cerrar();
    }
  });

  it("revalida cada 60 s y desconecta la sesión vencida avisando sesion_vencida", async () => {
    const timers = [];
    const otro = http.createServer();
    validas.set("tok-beto", { usuario: "beto", rol: "operador", nombre: "Beto" });
    const so = crearSockets(otro, {
      leerSesion,
      programar: (fn, ms) => { timers.push([fn, ms]); return { unref() {} }; },
      cancelar: () => {},
    });
    await new Promise((r) => otro.listen(0, "127.0.0.1", r));
    try {
      const u = `http://127.0.0.1:${otro.address().port}`;
      const ana = await conectar(u), beto = await conectar(u, "vigia_sesion=tok-beto");
      assert.equal(timers.length, 1);
      assert.equal(timers[0][1], 60000);
      validas.delete("tok-beto");
      const aviso = recibir(beto, "sesion_vencida");
      const corte = recibir(beto, "disconnect");
      await timers[0][0]();
      await aviso;
      await corte;
      assert.equal(ana.connected, true, "la sesión válida sigue");
      ana.close();
    } finally {
      await so.cerrar();
    }
  });

  it("cerrar desconecta a los clientes", async () => {
    const otro = http.createServer();
    const so = crearSockets(otro, { leerSesion });
    await new Promise((r) => otro.listen(0, "127.0.0.1", r));
    const s = await conectar(`http://127.0.0.1:${otro.address().port}`);
    const cerro = new Promise((r) => s.once("disconnect", r));
    await so.cerrar();
    await cerro;
    assert.equal(otro.listening, false);
  });
});
