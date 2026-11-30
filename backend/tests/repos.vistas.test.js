import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { conectarMongoPrueba } from "./conectarMongo.js";

const motivoSalto = await conectarMongoPrueba();
const R = motivoSalto ? null : await import("../src/repos/vistas.js");

const AHORA = 2_000_000;
const [macA, macB, macC, macX] = ["AA:00:00:00:00:01", "AA:00:00:00:00:02", "AA:00:00:00:00:03", "AA:00:00:00:00:99"];
const INC = "torre|T1|1000";
const col = (n) => mongoose.connection.db.collection(n);
const evento = (mac, extra = {}) => ({
  _id: `${mac}|1000`, mac, torre: "T1", red: "R1", nombreAp: `AP ${mac.slice(-2)}`, clase: "caida_clientes",
  estado: "abierto", inicioTs: 1000, referencia: 10, incidenteId: INC, ...extra,
});

describe("repos/vistas", { skip: motivoSalto }, () => {
  before(async () => {
    await mongoose.connection.db.dropDatabase();
    await R.asegurarIndicesVistas();
    await col("aps").insertMany([
      { _id: macA, torre: "T1", nombre: "A" }, { _id: macB, torre: "T1", nombre: "B" },
      { _id: macC, torre: "T1", nombre: "C" }, { _id: macX, torre: "T1", nombre: "X" },
      { _id: "BB:00:00:00:00:01", torre: "T2", nombre: "otra" },
    ]);
    await col("eventos").insertMany([macA, macB, macC].map((m) => evento(m)));
    await col("incidentes").insertOne({
      _id: INC, alcance: "torre", clave: "T1", rotulo: "Torre T1", estado: "abierto", inicioTs: 1000,
      eventoIds: [macA, macB, macC].map((m) => `${m}|1000`),
    });
    await col("alarmas").insertOne({ _id: `${macA}|1000`, ap: { pesado: "x" }, clasificacion: { causa: "radio_ap", usuario: "ana" }, reconocidoPor: "ana" });
  });
  after(async () => { await mongoose.disconnect(); });

  it("índices: TTL de 365 días sobre fecha", async () => {
    const idx = await col("alarmas_vista").indexes();
    const ttl = idx.find((i) => i.key.fecha === 1);
    assert.equal(ttl.expireAfterSeconds, 365 * 86400);
    assert.ok(idx.some((i) => i.key.eventoIds === 1));
  });

  it("incidente: el AP excluido no cuenta en la torre (RF 3)", async () => {
    const n = await R.refrescarVistas({
      ids: [INC], clientesPorMac: new Map([[macA, 0], [macB, 1], [macC, 2]]), excluidos: new Set([macX]), ahora: AHORA,
    });
    assert.equal(n, 1);
    const [v] = await R.leerVistas([INC]);
    assert.equal(v.apTorre, 3);
    assert.equal(v.todaLaTorre, true);
    assert.equal(v.gravedad, "critica");
    assert.equal(v.causa, "radio_ap");
    assert.equal(v.reconocidoPor, "ana");
    assert.equal(v.fecha.getTime(), 1000);
  });

  it("clientesPorMac sin una MAC activa conserva el ahora anterior de esa MAC", async () => {
    await R.refrescarVistas({ ids: [INC], clientesPorMac: new Map([[macA, 4]]), excluidos: new Set(), ahora: AHORA + 1 });
    const [v] = await R.leerVistas([INC]);
    const ahoraDe = (m) => v.aps.find((a) => a.mac === m).ahora;
    assert.equal(ahoraDe(macA), 4);
    assert.equal(ahoraDe(macB), 1);
    assert.equal(ahoraDe(macC), 2);
    assert.equal(v.clientesAhora, 7);
  });

  it("clientesPorMac null conserva el clientesAhora guardado", async () => {
    await R.refrescarVistas({ ids: [INC], clientesPorMac: null, excluidos: new Set(), ahora: AHORA + 2 });
    const [v] = await R.leerVistas([INC]);
    assert.equal(v.clientesAhora, 7);
    assert.equal(v.actualizada, AHORA + 2);
  });

  it("evento suelto que recibe incidenteId: queda solo la vista del incidente (RF 2)", async () => {
    const suelto = evento("CC:00:00:00:00:01", { incidenteId: undefined, torre: "T9" });
    await col("eventos").insertOne(suelto);
    await R.refrescarVistas({ ids: [suelto._id], clientesPorMac: new Map(), excluidos: new Set(), ahora: AHORA });
    assert.equal((await R.leerVistas([suelto._id])).length, 1);
    assert.equal(await R.unidadDe(suelto._id), suelto._id);

    await col("eventos").updateOne({ _id: suelto._id }, { $set: { incidenteId: INC } });
    await col("incidentes").updateOne({ _id: INC }, { $push: { eventoIds: suelto._id } });
    assert.equal(await R.unidadDe(suelto._id), INC);
    await R.refrescarVistas({ ids: [suelto._id], clientesPorMac: new Map(), excluidos: new Set(), ahora: AHORA });
    assert.deepEqual(await R.leerVistas([suelto._id]), []);
    assert.equal((await R.leerVistas([INC])).length, 1);
    assert.equal(await R.unidadDe("no existe"), null);
  });

  it("listar, contar e idsActivos; al cerrar el incidente deja de estar activo", async () => {
    const filtro = { gravedad: { $in: ["critica"] } };
    const l = await R.listarVistas(filtro, { skip: 0, limit: 10 });
    assert.deepEqual(l.map((v) => v._id), [INC]);
    assert.equal(await R.contarVistas(filtro), 1);
    assert.ok((await R.idsActivos()).includes(INC));

    await col("incidentes").updateOne({ _id: INC }, { $set: { estado: "cerrado", finTs: 5000 } });
    await col("eventos").updateMany({ incidenteId: INC }, { $set: { estado: "cerrado", finTs: 5000 } });
    await R.refrescarVistas({ ids: [INC], clientesPorMac: new Map(), excluidos: new Set(), ahora: AHORA });
    assert.ok(!(await R.idsActivos()).includes(INC));
    assert.equal((await R.leerVistas([INC]))[0].estado, "cerrado");
  });

  it("saltea eventos de AP excluido", async () => {
    const ev = evento(macX, { _id: `${macX}|7`, incidenteId: undefined });
    await col("eventos").insertOne(ev);
    const n = await R.refrescarVistas({ ids: [ev._id], clientesPorMac: new Map(), excluidos: new Set([macX]), ahora: AHORA });
    assert.equal(n, 0);
    assert.deepEqual(await R.leerVistas([ev._id]), []);
  });
});
