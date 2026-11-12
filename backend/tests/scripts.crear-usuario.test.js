import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import mongoose from "mongoose";
import { conectarMongoPrueba } from "./conectarMongo.js";

const motivoSalto = await conectarMongoPrueba();
const { crearOResetearUsuario } = await import("../src/auth/altaUsuario.js");

const SCRIPT = new URL("../scripts/crear-usuario.js", import.meta.url).pathname;
const correr = (args, env = {}) =>
  spawnSync(process.execPath, [SCRIPT, ...args], { input: "claveLarga123\nclaveLarga123\n", encoding: "utf8", env: { PATH: process.env.PATH, ...env }, timeout: 10000 });

describe("scripts/crear-usuario", () => {
  it("sin terminal interactiva sale con 1 y explica (sin necesitar Mongo)", () => {
    const r = correr(["ana", "admin", "Ana"], { MONGO_URI: "mongodb://127.0.0.1:1/x" });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /terminal interactiva/);
  });

  it("argumentos inválidos salen con 2 antes de pedir nada", () => {
    const r = correr(["A!", "jefe", ""]);
    assert.equal(r.status, 2);
    assert.match(r.stderr, /Uso:/);
  });
});

describe("crearOResetearUsuario", { skip: motivoSalto }, () => {
  before(async () => { await mongoose.connection.db.collection("usuarios").deleteMany({}); await mongoose.connection.db.collection("sesiones").deleteMany({}); });
  after(async () => { await mongoose.disconnect(); });

  it("al resetear un usuario existente cierra sus sesiones y deja las de otros", async () => {
    const usuarios = mongoose.connection.db.collection("usuarios"), sesiones = mongoose.connection.db.collection("sesiones");
    assert.equal(await crearOResetearUsuario({ usuario: "ana", nombre: "Ana", rol: "admin", hash: "h1" }), "creado");
    await sesiones.insertMany([{ _id: "s1", usuario: "ana" }, { _id: "s2", usuario: "ana" }, { _id: "s3", usuario: "beto" }]);
    assert.equal(await crearOResetearUsuario({ usuario: "ana", nombre: "Ana P", rol: "operador", hash: "h2" }), "actualizado");
    const u = await usuarios.findOne({ _id: "ana" });
    assert.equal(u.hash, "h2");
    assert.equal(u.rol, "operador");
    assert.deepEqual((await sesiones.find({}).toArray()).map((x) => x._id), ["s3"]);
  });

  it("al crear uno nuevo no toca sesiones", async () => {
    const sesiones = mongoose.connection.db.collection("sesiones");
    await sesiones.insertOne({ _id: "s9", usuario: "nuevo" });
    assert.equal(await crearOResetearUsuario({ usuario: "nuevo", nombre: "N", rol: "operador", hash: "h" }), "creado");
    assert.ok(await sesiones.findOne({ _id: "s9" }));
  });
});
