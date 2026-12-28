import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { conectarMongoPrueba } from "./conectarMongo.js";

const motivoSalto = await conectarMongoPrueba();
const R = motivoSalto ? null : await import("../src/repos/vistas.js");
const { ROTULO_DUDA } = motivoSalto ? {} : await import("../src/motor/motor.js");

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
      _id: INC, alcance: "torre", clave: "T1", rotulo: ROTULO_DUDA, estado: "abierto", inicioTs: 1000,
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
    assert.equal(v.clasificadoPor, "ana");
    assert.equal(v.fecha.getTime(), 1000);
    // El rótulo es una advertencia, no el nombre de la torre.
    assert.equal(v.nombre, "T1");
    assert.equal(v.rotulo, "Posible falla de cnMaestro o de su enlace");
  });

  it("no trae de la base los clientes ni las series de la evidencia (un incidente grande frenaba la ronda)", async () => {
    const mac = "EE:00:00:00:00:01";
    const _id = `${mac}|1000`;
    const evidencia = {
      cambiosDiscretos: [{ campo: "rfFreq", antes: 5180, despues: 5200, ts: 900 }],
      valores: [{ campo: "cpu", ultimo: 5, estado: "normal", serie: Array.from({ length: 2000 }, (_, i) => ({ ts: i, valor: i })) }],
      clientes: Array.from({ length: 2000 }, (_, i) => ({ mac: `S${i}`, ultimas: [{ ts: i }] })),
    };
    await col("eventos").insertOne({ ...evento(mac), _id, incidenteId: null, episodios: [{ inicioTs: 1000, finTs: null, evidencia }] });
    const db = mongoose.connection.db;
    await db.command({ profile: 2 });
    try {
      await R.refrescarVistas({ ids: [_id], clientesPorMac: new Map(), ahora: AHORA });
    } finally {
      await db.command({ profile: 0 });
    }
    const lecturas = await col("system.profile").find({ ns: `${db.databaseName}.eventos`, op: "query" }).toArray();
    assert.ok(lecturas.length > 0);
    const mayor = Math.max(...lecturas.map((l) => l.responseLength));
    assert.ok(mayor < 5000, `una lectura de eventos trajo ${mayor} bytes`);
    const [v] = await R.leerVistas([_id]);
    assert.equal(v.motivo.clave, "canal");
    await col("eventos").deleteOne({ _id });
    await col("alarmas_vista").deleteOne({ _id });
  });

  it("lista negra sin distinguir mayúsculas: el AP excluido no cuenta en la torre ni en la vista", async () => {
    const n = await R.refrescarVistas({ ids: [INC], clientesPorMac: new Map(), excluidos: new Set([macX.toLowerCase(), macC.toLowerCase()]), ahora: AHORA });
    assert.equal(n, 1);
    const [v] = await R.leerVistas([INC]);
    assert.equal(v.apTorre, 2);
    assert.deepEqual(v.macs.sort(), [macA, macB]);
    // Se vuelve a dejar como estaba para las pruebas siguientes.
    await R.refrescarVistas({ ids: [INC], clientesPorMac: new Map([[macA, 0], [macB, 1], [macC, 2]]), excluidos: new Set([macX]), ahora: AHORA });
  });

  it("incidente de red: sin torre ni total de AP de una torre", async () => {
    const RED = "red|red|1000";
    const evs = [evento("DD:00:00:00:00:01", { torre: "T1", incidenteId: RED }), evento("DD:00:00:00:00:02", { torre: "T2", incidenteId: RED })];
    await col("eventos").insertMany(evs);
    await col("incidentes").insertOne({ _id: RED, alcance: "red", clave: "red", rotulo: ROTULO_DUDA, estado: "abierto", inicioTs: 1000, eventoIds: evs.map((e) => e._id) });
    assert.equal(await R.refrescarVistas({ ids: [RED], clientesPorMac: new Map(), excluidos: new Set(), ahora: AHORA }), 1);
    const [v] = await R.leerVistas([RED]);
    assert.equal(v.torre, null);
    assert.equal(v.apTorre, null);
    assert.equal(v.nombre, "Toda la red");
    assert.equal(v.apAfectados, 2);
    await col("alarmas_vista").deleteOne({ _id: RED });
    await col("incidentes").deleteOne({ _id: RED });
    await col("eventos").deleteMany({ _id: { $in: evs.map((e) => e._id) } });
  });

  it("unidades: los ids que ya son unidades se rearman sin resolverlos de nuevo", async () => {
    const n = await R.refrescarVistas({ ids: [], unidades: [INC], clientesPorMac: null, excluidos: new Set([macX]), ahora: AHORA + 3 });
    assert.equal(n, 1);
    assert.equal((await R.leerVistas([INC]))[0].actualizada, AHORA + 3);
  });

  it("unidades: una vista activa de un evento que ya entró en un incidente se borra y se rearma la del incidente", async () => {
    const ev = evento("EE:00:00:00:00:01", { incidenteId: undefined });
    await col("eventos").insertOne(ev);
    await R.refrescarVistas({ ids: [ev._id], clientesPorMac: null, ahora: AHORA });
    assert.equal((await R.leerVistas([ev._id])).length, 1);
    await col("eventos").updateOne({ _id: ev._id }, { $set: { incidenteId: INC } });
    await col("incidentes").updateOne({ _id: INC }, { $push: { eventoIds: ev._id } });
    await R.refrescarVistas({ ids: [], unidades: [ev._id], clientesPorMac: null, excluidos: new Set([macX]), ahora: AHORA + 4 });
    assert.deepEqual(await R.leerVistas([ev._id]), []);
    const [v] = await R.leerVistas([INC]);
    assert.equal(v.actualizada, AHORA + 4);
    assert.ok(v.eventoIds.includes(ev._id));
    await col("incidentes").updateOne({ _id: INC }, { $pull: { eventoIds: ev._id } });
    await col("eventos").deleteOne({ _id: ev._id });
    await R.refrescarVistas({ ids: [], unidades: [INC], clientesPorMac: null, excluidos: new Set([macX]), ahora: AHORA + 4 });
  });

  it("huérfana: si la unidad se borró, la vista activa se cierra (por unidades o por ids) y la cerrada no se toca", async () => {
    const base = { alcance: "evento", macs: [macX], eventoIds: [], inicioTs: 500, fecha: new Date(500), prolongado: false };
    await col("alarmas_vista").insertMany([
      { _id: "ORF|1", estado: "abierto", ...base }, { _id: "ORF|2", estado: "reconocido", ...base },
      { _id: "ORF|3", estado: "cerrado", finTs: 700, cierre: "recuperado", ...base },
    ]);
    const n = await R.refrescarVistas({ ids: ["ORF|2"], unidades: ["ORF|1", "ORF|3"], clientesPorMac: null, ahora: AHORA + 9 });
    assert.equal(n, 0, "no escribe vistas nuevas");
    const [a, b, c] = await R.leerVistas(["ORF|1", "ORF|2", "ORF|3"]);
    for (const v of [a, b]) {
      assert.equal(v.estado, "cerrado");
      assert.equal(v.finTs, AHORA + 9);
      assert.equal(v.cierre, "unidad_borrada");
    }
    assert.equal(c.cierre, "recuperado");
    assert.equal(c.finTs, 700);
    assert.deepEqual(await R.idsActivos().then((ids) => ids.filter((i) => i.startsWith("ORF"))), []);
  });

  it("unidad sin inicioTs: la vista se guarda con una fecha válida (no new Date(undefined))", async () => {
    const ev = evento("FF:00:00:00:00:01", { incidenteId: undefined, inicioTs: undefined });
    delete ev.inicioTs;
    await col("eventos").insertOne(ev);
    await R.refrescarVistas({ ids: [ev._id], clientesPorMac: null, ahora: AHORA + 10 });
    const [v] = await R.leerVistas([ev._id]);
    assert.ok(v.fecha instanceof Date && !Number.isNaN(v.fecha.getTime()), "fecha válida");
    assert.equal(v.inicioTs, AHORA + 10, "sin inicio propio, el de la actualización");
    await col("alarmas_vista").deleteOne({ _id: ev._id });
    await col("eventos").deleteOne({ _id: ev._id });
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

  it("cerrada: lee resumen.clientesMin de su alarma y lo guarda en la vista", async () => {
    const id = "FF:00:00:00:00:01|1000";
    await col("eventos").insertOne({
      _id: id, mac: "FF:00:00:00:00:01", torre: "T1", nombreAp: "AP cerrado", clase: "caida_clientes", estado: "cerrado",
      inicioTs: 1000, finTs: 5000, referencia: 371, clientesAlCierre: 371, cierre: "recuperado",
    });
    await col("alarmas").insertOne({ _id: id, ap: { pesado: "x" }, resumen: { clientesAntes: 371, clientesMin: 0 } });
    await R.refrescarVistas({ ids: [id], clientesPorMac: null, ahora: AHORA });
    const [v] = await R.leerVistas([id]);
    assert.equal(v.clientesMin, 0);
    assert.equal(v.aps[0].min, 0);
    assert.equal(v.clientesPerdidos, 371);
    assert.equal(v.clientesAhora, 371);
    assert.equal(v.gravedad, "critica");
    await col("alarmas_vista").deleteOne({ _id: id });
    await col("eventos").deleteOne({ _id: id });
    await col("alarmas").deleteOne({ _id: id });
  });
});
