import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { conectarMongoPrueba } from "./conectarMongo.js";
import EstadoAp from "../src/modelos/estadoAp.js";
import { guardarEstadoAvisos, leerEstadoAvisos, leerEstadoMotor, leerSeriesAp } from "../src/repos/eventos.js";

const saltar = await conectarMongoPrueba();
const H = Date.UTC(2026, 11, 29, 15);
const doc = (mac, hora, ...ts) => ({ _id: `${mac}|${new Date(hora).toISOString()}`, mac, hora: new Date(hora), m: ts.map((t) => ({ ts: t, clientes: 1, enLinea: true, offline: 2 })) });

describe("repos de avisos", { skip: saltar }, () => {
  before(() => mongoose.connection.dropDatabase());
  after(async () => { await mongoose.connection.dropDatabase(); await mongoose.disconnect(); });
  it("leerSeriesAp junta las horas en orden y corta en los límites", async () => {
    await EstadoAp.collection.insertMany([doc("A", H, H, H + 30000), doc("A", H - 3600000, H - 60000, H - 30000), doc("B", H, H), doc("C", H, H)]);
    const s = await leerSeriesAp(["A", "B"], H - 30000, H);
    assert.deepEqual([...s.keys()].sort(), ["A", "B"]);
    assert.deepEqual(s.get("A"), [{ ts: H - 30000, clientes: 1, enLinea: true }, { ts: H, clientes: 1, enLinea: true }]);
    assert.equal((await leerSeriesAp([], H, H)).size, 0);
  });
  it("el estado de los avisos no pisa el del motor", async () => {
    await guardarEstadoAvisos({ ts: 1, aps: { A: { avisado: true } } });
    assert.equal((await leerEstadoAvisos()).aps.A.avisado, true);
    assert.equal(await leerEstadoMotor(), null);
  });
});
