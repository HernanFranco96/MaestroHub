import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { conectarMongoPrueba } from "./conectarMongo.js";
import { crearRetencionAlarmas } from "../src/alarmas/retencion.js";

const DIA = 86400000;
const AHORA = 1_800_000_000_000;

// Retención de alarmas: a los 90 días de iniciadas, las cerradas pierden las series y el detalle por cliente (~600 KB
// cada una) y queda el resumen. Las abiertas y las recientes no se tocan.
const motivoSalto = await conectarMongoPrueba();
const R = motivoSalto ? null : await import("../src/repos/alarmas.js");

describe("repos/alarmas: compactarAlarmasViejas", { skip: motivoSalto }, () => {
  const pesada = (id, inicioTs, cerrada) => ({
    _id: id, mac: "AA", torre: "T1", nombre: "AP-1", inicioTs, cerrada, finTs: inicioTs + 3600000,
    resumen: { clientesAntes: 30, clientesMin: 2 }, clasificacion: { causa: "corte_luz" }, reconocidoPor: "hernan",
    ap: { ts: [1, 2] }, metricas: { ts: [1] }, clientes: [{ mac: "BB", cambios: [] }], transiciones: [{ ts: 1 }],
    evento: { estado: "cerrado", episodios: [{ inicioTs }], referencia: 30 },
  });
  before(async () => {
    await mongoose.connection.db.dropDatabase();
    await R.asegurarIndicesAlarmas();
    await mongoose.connection.db.collection("alarmas").insertMany([
      pesada("vieja-cerrada", AHORA - 91 * DIA, true),
      pesada("vieja-abierta", AHORA - 91 * DIA, false),
      pesada("reciente-cerrada", AHORA - 89 * DIA, true),
    ]);
  });
  after(async () => { await mongoose.disconnect(); });

  it("borra series y clientes de la cerrada de más de 90 días y deja el resumen", async () => {
    assert.equal(await R.compactarAlarmasViejas({ ahora: AHORA }), 1);
    const a = await R.leerAlarma("vieja-cerrada");
    for (const k of ["ap", "metricas", "clientes", "transiciones"]) assert.equal(k in a, false, k);
    assert.equal("episodios" in a.evento, false);
    assert.equal(a.compactada, true);
    assert.equal(a.compactadaTs, AHORA);
    assert.deepEqual(a.resumen, { clientesAntes: 30, clientesMin: 2 });
    assert.equal(a.clasificacion.causa, "corte_luz");
    assert.equal(a.reconocidoPor, "hernan");
    assert.equal(a.evento.estado, "cerrado");
    assert.equal(a.finTs, AHORA - 91 * DIA + 3600000);
  });

  it("no toca la abierta ni la reciente; una segunda pasada no cambia nada", async () => {
    for (const id of ["vieja-abierta", "reciente-cerrada"]) {
      const a = await R.leerAlarma(id);
      assert.equal(a.clientes.length, 1, id);
      assert.equal(a.compactada, undefined, id);
    }
    assert.equal(await R.compactarAlarmasViejas({ ahora: AHORA }), 0);
  });
});

describe("alarmas/retencion: temporizador", () => {
  it("corre al rato de iniciar y después cada 6 h; un error se registra y no corta; detener cancela", async () => {
    const llamadas = [], timers = [], errores = [];
    let falla = false;
    const repos = { compactarAlarmasViejas: async ({ ahora }) => { llamadas.push(ahora); if (falla) throw new Error("x"); return 3; } };
    const logger = { info: () => {}, error: (o, m) => errores.push(m) };
    const programar = (fn, ms) => { const t = { fn, ms, activo: true }; timers.push(t); return t; };
    const cancelar = (t) => { if (t) t.activo = false; };
    const r = crearRetencionAlarmas({ repos, logger, reloj: () => 42, programar, cancelar });
    r.iniciar();
    assert.equal(timers[0].ms, 60000);
    await timers[0].fn();
    assert.deepEqual(llamadas, [42]);
    assert.equal(timers[1].ms, 6 * 3600000);
    falla = true;
    await timers[1].fn();
    assert.equal(errores.length, 1);
    assert.equal(timers[2].ms, 6 * 3600000);
    r.detener();
    assert.equal(timers[2].activo, false);
  });
});
