import { describe, it, before, after, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { spawnSync } from "node:child_process";
import mongoose from "mongoose";
import { conectarMongoPrueba } from "./conectarMongo.js";

const motivoSalto = await conectarMongoPrueba();

const R = motivoSalto ? null : await import("../src/repos/muestras.js");
const E = motivoSalto ? null : await import("../src/repos/eventos.js");
const L = motivoSalto ? null : await import("../src/repos/lecturas.js");
const A = motivoSalto ? null : await import("../src/repos/alarmas.js");
const { rellenarAlarmas, leerArgs } = await import("../src/alarmas/relleno.js");

const db = () => mongoose.connection.db;
const S = 30000, H = 3600000;
const T = 1793883600000;
const mudo = { info() {}, warn() {}, error() {}, debug() {} };
const repos = () => ({ ...E, ...L, ...A });

let dir;
const poner = (ts) => fs.writeFileSync(path.join(dir, `ronda-${ts}.json.gz`), zlib.gzipSync(JSON.stringify({ ts, equipos: [] })));
async function evento(mac, inicioTs) {
  const _id = `${mac}|${inicioTs}`;
  await E.crearEvento({
    _id, mac, torre: "T1", nombreAp: `AP ${mac}`, clase: "caida_brusca", estado: "abierto", inicioTs, referencia: 20, repeticiones: 1,
    episodios: [{ inicioTs, finTs: null, clase: "caida_brusca" }], fecha: new Date(inicioTs),
  });
  return _id;
}
const correr = (extra = {}) => rellenarAlarmas({
  repos: repos(), dirRondas: dir, desdeTs: T - 3 * H, reloj: () => T + 10 * 60000, logger: mudo, leerConfig: async () => ({ excluidos: [] }), ...extra,
});

describe("relleno de alarmas", { skip: motivoSalto }, () => {
  before(async () => {
    await db().dropDatabase();
    await R.asegurarIndices();
    await E.asegurarIndicesEventos();
    await A.asegurarIndicesAlarmas();
  });
  after(async () => { await mongoose.disconnect(); });
  beforeEach(async () => {
    for (const c of ["eventos", "alarmas", "estado_ap", "metricas_ap", "transiciones_sm", "aps"]) await db().collection(c).deleteMany({});
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "relleno-"));
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  it("leerResumenAlarmas trae solo los campos del resumen, sin series (memoria acotada del relleno)", async () => {
    await db().collection("alarmas").insertOne({
      _id: "AP9|1", mac: "AP9", nombre: "AP 9", inicioTs: 1, cerrada: false, rondasHasta: 5, huecosRondas: 0, completo: { ap: true, clientes: false },
      ap: { filas: [1, 2, 3] }, metricas: { filas: [1] }, clientes: [{ mac: "c" }], transiciones: [{ x: 1 }], evento: { episodios: [{}] },
    });
    const r = await A.leerResumenAlarmas(["AP9|1", "no-existe"]);
    assert.equal(r.length, 1);
    assert.deepEqual(Object.keys(r[0]).sort(), ["_id", "cerrada", "completo", "huecosRondas", "inicioTs", "mac", "nombre", "rondasHasta"]);
    assert.deepEqual(await A.leerResumenAlarmas([]), []);
  });

  it("dos eventos, rondas solo para uno: ambos con alarma, clientes completo solo en uno; repetirlo no duplica", async () => {
    const a = await evento("AP1", T - 2 * H); // ventana desde T-8h: hay rondas en su borde
    const b = await evento("AP2", T);          // ventana desde T-6h: las rondas empiezan después
    for (let ts = T - 8 * H; ts <= T - 8 * H + 3 * S; ts += S) poner(ts);
    const r1 = await correr();
    const alA = await A.leerAlarma(a), alB = await A.leerAlarma(b);
    assert.ok(alA && alB);
    assert.equal(alA.completo.clientes, true);
    assert.equal(alB.completo.clientes, false);
    assert.equal(alB.rondasDesde, null);
    assert.deepEqual(r1.map((x) => x.id).sort(), [a, b].sort());
    await correr();
    assert.equal(await db().collection("alarmas").countDocuments(), 2);
    const despues = await A.leerAlarma(a);
    assert.equal(despues.rondasHasta, alA.rondasHasta);
    assert.equal(despues.huecosRondas, alA.huecosRondas);
  });

  it("sin directorio de rondas: arma la parte del AP y deja clientes en false", async () => {
    const a = await evento("AP1", T);
    const r = await correr({ dirRondas: path.join(dir, "no-existe") });
    assert.equal(r.length, 1);
    assert.equal((await A.leerAlarma(a)).completo.clientes, false);
  });

  it("respeta los AP excluidos de la configuración", async () => {
    await evento("AP1", T);
    await evento("AP2", T);
    const r = await correr({ leerConfig: async () => ({ excluidos: ["ap1"] }) });
    assert.deepEqual(r.map((x) => x.mac), ["AP2"]);
  });

  it("con más rondas que el tope por tick sigue hasta distribuirlas todas", async () => {
    const a = await evento("AP1", T);
    for (let i = 0; i < 7; i++) poner(T - 6 * H + i * S);
    await correr({ maxRondasPorTick: 3 });
    assert.equal((await A.leerAlarma(a)).rondasHasta, T - 6 * H + 6 * S);
  });

  it("argumentos", () => {
    assert.deepEqual(leerArgs(["--desde", "2026-11-10T21:58:00Z"]), { desdeTs: Date.parse("2026-11-10T21:58:00Z"), dirRondas: "/rondas" });
    assert.equal(leerArgs(["--desde", "2026-11-10T21:58:00Z", "--rondas", "/x"]).dirRondas, "/x");
    assert.throws(() => leerArgs([]), /--desde/);
    assert.throws(() => leerArgs(["--desde", "no-es-fecha"]), /--desde/);
    assert.throws(() => leerArgs(["--desde", "2026-11-10T21:58:00Z", "--otro", "1"]), /--otro/);
  });

  it("CLI: sin MONGO_URI o con argumentos malos sale con 1 antes de conectar", () => {
    const env = { ...process.env };
    delete env.MONGO_URI;
    for (const args of [["--desde", "2026-11-10T21:58:00Z"], []]) {
      const r = spawnSync(process.execPath, ["scripts/rellenar-alarmas.js", ...args], { env, encoding: "utf8" });
      assert.equal(r.status, 1);
      assert.ok(r.stderr.length > 0);
    }
  });
});
