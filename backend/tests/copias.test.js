import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import express from "express";
import { VIEJA_MS, armarCopias, crearRutaCopias } from "../src/rutas/copias.js";

const AHORA = 1_798_000_000_000;
const seg = (ms) => Math.round(ms / 1000);
const buena = (hace, extra = {}) => ({ ts: seg(AHORA - hace), tipo: "diaria", archivo: "/home/x/copia.gz", bytes: 801, ...extra });
const doc = (o) => JSON.stringify({ resultado: "ok", tipo: "diaria", detalle: "801 MB", ts: seg(AHORA - 1000), ultimaBuena: buena(1000), ...o });

describe("armarCopias", () => {
  it("al día, sin mostrar rutas del servidor", () => {
    const r = armarCopias(doc(), AHORA);
    assert.equal(r.estado, "ok");
    assert.equal(r.ultimaBuena.bytes, 801);
    assert.doesNotMatch(JSON.stringify(r), /home/);
  });
  it("vieja a partir de las 26 h, y error aunque haya una buena reciente", () => {
    assert.equal(armarCopias(doc({ ultimaBuena: buena(VIEJA_MS) }), AHORA).estado, "ok");
    assert.equal(armarCopias(doc({ ultimaBuena: buena(VIEJA_MS + 1000) }), AHORA).estado, "vieja");
    const r = armarCopias(doc({ resultado: "error", detalle: "sin lugar" }), AHORA);
    assert.equal(r.estado, "error");
    assert.equal(r.intento.detalle, "sin lugar");
    assert.ok(r.ultimaBuena);
  });
  it("sin archivo, ilegible o con otra forma: sin datos, y nunca lanza", () => {
    for (const t of [null, "", "{", "[]", "null", "3", '{"resultado":"ok"}', '{"resultado":"otro","ts":1}']) assert.equal(armarCopias(t, AHORA).estado, "sin_datos", String(t));
  });
});

describe("GET /api/copias", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "copias-"));
  let server, rol = "admin";
  const pedir = async (ruta) => { const r = await fetch(`http://127.0.0.1:${server.address().port}${ruta}/copias`); return { status: r.status, json: await r.json() }; };
  before(async () => {
    fs.writeFileSync(path.join(dir, "estado.json"), doc());
    const app = express();
    app.use((req, _res, next) => { req.usuario = { rol }; next(); });
    app.use("/con", crearRutaCopias({ archivo: path.join(dir, "estado.json"), ahora: () => AHORA }));
    app.use("/falta", crearRutaCopias({ archivo: path.join(dir, "no.json"), ahora: () => AHORA }));
    app.use("/sin", crearRutaCopias({ archivo: "" }));
    server = http.createServer(app);
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
  });
  after(() => { server.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  it("lee el archivo; si falta, sin datos; sin variable, sin configurar", async () => {
    assert.equal((await pedir("/con")).json.estado, "ok");
    assert.equal((await pedir("/falta")).json.estado, "sin_datos");
    assert.equal((await pedir("/sin")).json.estado, "sin_configurar");
  });
  it("el operador no la ve", async () => {
    rol = "operador";
    assert.equal((await pedir("/con")).status, 403);
  });
});
