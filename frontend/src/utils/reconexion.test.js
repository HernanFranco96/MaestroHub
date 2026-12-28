import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { vigilarConexion } from "./reconexion.js";

function armar() {
  const socket = Object.assign(new EventEmitter(), { active: false, conexiones: 0, cortes: 0, connect() { this.conexiones++; }, disconnect() { this.cortes++; } });
  const esperas = [];
  const llamadas = { sinSesion: 0, caer: 0 };
  const parar = vigilarConexion(socket, {
    alSinSesion: () => llamadas.sinSesion++, alCaer: () => llamadas.caer++,
    poner: (f, ms) => { esperas.push({ f, ms, viva: true }); return esperas.length - 1; }, quitar: (i) => { if (esperas[i]) esperas[i].viva = false; },
  });
  const vencer = () => { const e = esperas.at(-1); if (e.viva) { e.viva = false; e.f(); } };
  return { socket, esperas, llamadas, parar, vencer };
}

test("rechazo del servidor que no es de sesión: reconecta con espera creciente hasta 30 s", () => {
  const { socket, esperas, llamadas, vencer } = armar();
  for (let i = 0; i < 7; i++) { socket.emit("connect_error", new Error("error_interno")); vencer(); }
  assert.equal(socket.conexiones, 7);
  assert.deepEqual(esperas.map((e) => e.ms), [1000, 2000, 4000, 8000, 16000, 30000, 30000]);
  assert.equal(llamadas.sinSesion, 0);
  socket.emit("connect");
  socket.emit("connect_error", new Error("error_interno"));
  assert.equal(esperas.at(-1).ms, 1000);
});

test("corte de red: socket.io reintenta solo, no se duplica", () => {
  const { socket, esperas, llamadas } = armar();
  socket.active = true;
  socket.emit("connect_error", new Error("websocket error"));
  socket.emit("disconnect", "transport close");
  assert.equal(esperas.length, 0);
  assert.equal(llamadas.caer, 2);
});

test("corte pedido por el servidor: reconecta", () => {
  const { socket, vencer } = armar();
  socket.emit("disconnect", "io server disconnect");
  vencer();
  assert.equal(socket.conexiones, 1);
});

test("sin sesión: avisa una vez, corta y no reconecta", () => {
  for (const evento of [["connect_error", new Error("sin_sesion")], ["sesion_vencida"]]) {
    const { socket, esperas, llamadas } = armar();
    socket.emit(...evento);
    socket.emit("disconnect", "io server disconnect");
    assert.equal(llamadas.sinSesion, 1);
    assert.equal(socket.cortes, 1);
    assert.equal(esperas.length, 0);
  }
});

test("al parar cancela la reconexión pendiente", () => {
  const { socket, parar, vencer } = armar();
  socket.emit("connect_error", new Error("error_interno"));
  parar();
  vencer();
  assert.equal(socket.conexiones, 0);
});
