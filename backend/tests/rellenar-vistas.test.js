import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { conectarMongoPrueba } from "./conectarMongo.js";

const motivoSalto = await conectarMongoPrueba();
const V = motivoSalto ? null : await import("../src/repos/vistas.js");
const { rellenarVistas } = motivoSalto ? {} : await import("../scripts/rellenar-vistas.js");

const col = (n) => mongoose.connection.db.collection(n);
const evento = (mac, inicioTs, extra = {}) => ({
  _id: `${mac}|${inicioTs}`, mac, torre: "T1", red: "R", nombreAp: mac, clase: "caida_clientes", estado: "cerrado", finTs: inicioTs + 1000, inicioTs, referencia: 10, ...extra,
});

describe("scripts/rellenar-vistas", { skip: motivoSalto }, () => {
  before(async () => {
    await mongoose.connection.db.dropDatabase();
    await V.asegurarIndicesVistas();
    const m = (n) => `AA:00:00:00:00:0${n}`;
    await col("aps").insertMany([1, 2, 3, 4, 5].map((n) => ({ _id: m(n), torre: "T1", nombre: `A${n}` })));
    await col("eventos").insertMany([
      evento(m(1), 5000, { incidenteId: "torre|T1|5000" }), evento(m(2), 5100, { incidenteId: "torre|T1|5000" }),
      evento(m(3), 9000, { incidenteId: "torre|T1|9000" }), evento(m(4), 9100, { incidenteId: "torre|T1|9000" }),
      evento(m(5), 7000),
    ]);
    await col("incidentes").insertMany([
      { _id: "torre|T1|5000", alcance: "torre", clave: "T1", estado: "cerrado", inicioTs: 5000, eventoIds: [`${m(1)}|5000`, `${m(2)}|5100`] },
      { _id: "torre|T1|9000", alcance: "torre", clave: "T1", estado: "cerrado", inicioTs: 9000, eventoIds: [`${m(3)}|9000`, `${m(4)}|9100`] },
    ]);
  });
  after(async () => { await mongoose.disconnect(); });

  it("desde 0: una vista por incidente y por evento suelto", async () => {
    const r = await rellenarVistas({ desde: 0 });
    assert.equal(r.procesadas, 3);
    assert.equal(await col("alarmas_vista").countDocuments({}), 3);
    assert.ok(Number.isFinite(r.ms));
  });

  it("con desde, solo lo posterior", async () => {
    await col("alarmas_vista").deleteMany({});
    const r = await rellenarVistas({ desde: 8000 });
    assert.equal(r.procesadas, 1);
    assert.deepEqual((await col("alarmas_vista").find({}).toArray()).map((v) => v._id), ["torre|T1|9000"]);
  });

  it("procesa en tandas de 200", async () => {
    const lotes = [];
    const ids = Array.from({ length: 450 }, (_, i) => `x${i}`);
    const r = await rellenarVistas({ desde: 0, leerIds: async () => ids, refrescar: async ({ ids: l }) => { lotes.push(l.length); } });
    assert.deepEqual(lotes, [200, 200, 50]);
    assert.equal(r.procesadas, 450);
  });
});
