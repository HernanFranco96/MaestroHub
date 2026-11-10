import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { io as clienteIo } from "socket.io-client";
import { crearSockets } from "../src/sockets.js";

const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
const conectar = (url) => new Promise((resolve, reject) => {
  const s = clienteIo(url, { transports: ["websocket"], reconnection: false });
  s.once("connect", () => resolve(s));
  s.once("connect_error", reject);
});
const recibir = (socket, evento) => new Promise((r) => socket.once(evento, r));

describe("sockets", () => {
  let server, url, sockets;
  const clientes = [];
  const nuevoCliente = async () => { const s = await conectar(url); clientes.push(s); return s; };

  before(async () => {
    server = http.createServer((_req, res) => res.end("ok"));
    sockets = crearSockets(server);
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

  it("cerrar desconecta a los clientes", async () => {
    const otro = http.createServer();
    const so = crearSockets(otro);
    await new Promise((r) => otro.listen(0, "127.0.0.1", r));
    const s = await conectar(`http://127.0.0.1:${otro.address().port}`);
    const cerro = new Promise((r) => s.once("disconnect", r));
    await so.cerrar();
    await cerro;
    assert.equal(otro.listening, false);
  });
});
