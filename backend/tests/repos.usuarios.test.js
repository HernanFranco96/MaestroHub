import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { conectarMongoPrueba } from "./conectarMongo.js";

const motivoSalto = await conectarMongoPrueba();
const R = motivoSalto ? null : await import("../src/repos/usuarios.js");

describe("repos/usuarios", { skip: motivoSalto }, () => {
  before(async () => {
    await mongoose.connection.db.dropDatabase();
    await R.asegurarIndicesUsuarios();
  });
  after(async () => { await mongoose.disconnect(); });

  it("crear dos veces el mismo usuario: la segunda da false", async () => {
    assert.equal(await R.crearUsuario({ usuario: "ana", nombre: "Ana", rol: "admin", hash: "h1" }), true);
    assert.equal(await R.crearUsuario({ usuario: "ana", nombre: "Otra", rol: "operador", hash: "h2" }), false);
    const u = await R.leerUsuario("ana");
    assert.equal(u._id, "ana");
    assert.equal(u.nombre, "Ana");
    assert.equal(u.activo, true);
    assert.ok(u.creado instanceof Date && u.actualizado instanceof Date);
    assert.equal(await R.leerUsuario("nadie"), null);
  });

  it("listarUsuarios no trae el hash", async () => {
    const l = await R.listarUsuarios();
    assert.ok(l.length >= 1);
    for (const u of l) assert.equal("hash" in u, false);
  });

  it("actualizarUsuario cambia campos permitidos; false si no existe", async () => {
    assert.equal(await R.actualizarUsuario("ana", { nombre: "Ana P", hash: "h3" }), true);
    const u = await R.leerUsuario("ana");
    assert.equal(u.nombre, "Ana P");
    assert.equal(u.hash, "h3");
    assert.equal(await R.actualizarUsuario("nadie", { nombre: "x" }), false);
  });

  it("contarAdminsActivos cuenta solo admin activos", async () => {
    await R.crearUsuario({ usuario: "beto", nombre: "Beto", rol: "operador", hash: "h" });
    await R.crearUsuario({ usuario: "carla", nombre: "Carla", rol: "admin", hash: "h" });
    assert.equal(await R.contarAdminsActivos(), 2);
    await R.actualizarUsuario("carla", { activo: false });
    assert.equal(await R.contarAdminsActivos(), 1);
  });
});
