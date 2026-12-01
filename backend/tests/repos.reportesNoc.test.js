// Resumen del período para el NOC: agrega `alarmas_vista` en Node. Mongo de prueba.
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { conectarMongoPrueba } from "./conectarMongo.js";

const motivoSalto = await conectarMongoPrueba();
const R = motivoSalto ? null : await import("../src/repos/reportesNoc.js");

const H = 3600000;
const DIA = 86400000;
// 2026-11-10 00:00 en Buenos Aires (UTC−3) = 03:00 UTC.
const BASE = Date.UTC(2026, 10, 10, 3, 0, 0);
const DESDE = BASE;
const HASTA = BASE + 7 * DIA;
const col = () => mongoose.connection.db.collection("alarmas_vista");
const mac = (n) => `AA:00:00:00:00:${String(n).padStart(2, "0")}`;
const ap = (n, antes, ahora, min) => ({ eventoId: `${mac(n)}|1`, mac: mac(n), nombre: `AP${n}`, antes, ahora, min });
const vista = (id, o = {}) => ({
  _id: id, alcance: "torre", torre: "T1", red: "R1", nombre: id, macs: [], estado: "cerrado", inicioTs: BASE + H, finTs: BASE + 2 * H,
  clientesPerdidos: null, prolongado: false, tipo: "caida_clientes", gravedad: "media", motivo: { clave: "sin_motivo", texto: "Sin motivo visible" },
  causa: null, aps: [], fecha: new Date(BASE), ...o,
});
const nueve = Array.from({ length: 9 }, (_, i) => ap(i + 1, 10, 4, 2));

describe("repos/reportesNoc resumenPeriodo", { skip: motivoSalto }, () => {
  before(async () => {
    await mongoose.connection.db.dropDatabase();
    await col().insertMany([
      // T1: alarma de 9 AP, inicio 02:30 hora local (05:30 UTC)
      vista("a1", { torre: "T1", inicioTs: BASE + 2.5 * H, clientesPerdidos: 54, macs: nueve.map((a) => a.mac), aps: nueve, causa: "radio_ap",
        motivo: { clave: "canal", texto: "Canal" } }),
      // T1: alarma de un AP (mac 1), 15:00 local
      vista("a2", { torre: "T1", alcance: "evento", inicioTs: BASE + 15 * H, clientesPerdidos: 6, macs: [mac(1)], aps: [ap(1, 20, 5, 2)],
        causa: null, motivo: { clave: "sin_respuesta", texto: "AP sin respuesta" }, tipo: "ap_sin_contacto" }),
      // T2: una alarma con un AP excluido y otro normal, 23:30 local
      vista("a3", { torre: "T2", red: "R2", inicioTs: BASE + 23.5 * H, clientesPerdidos: 10, macs: [mac(20), mac(21)],
        aps: [ap(20, 8, 1, null), ap(21, 5, 4, null)], causa: "radio_ap", motivo: { clave: "canal", texto: "Canal" } }),
      // Solo de un AP excluido: no cuenta
      vista("a4", { torre: "T3", alcance: "evento", clientesPerdidos: 30, macs: [mac(20)], aps: [ap(20, 40, 10, 10)] }),
      // Prolongada: no cuenta
      vista("a5", { torre: "T1", prolongado: true, clientesPerdidos: 99, macs: [mac(1)], aps: [ap(1, 100, 1, 1)] }),
      // Fuera del período
      vista("a6", { torre: "T1", inicioTs: HASTA + H, clientesPerdidos: 7, macs: [mac(1)], aps: [ap(1, 7, 0, 0)] }),
      // Sin torre (de red), con causa
      vista("a7", { torre: null, alcance: "red", red: "R2", inicioTs: BASE + 5 * H, clientesPerdidos: null, macs: [mac(2)], aps: [ap(2, 5, 5, null)],
        causa: "red_ajena", tipo: "caida_clientes", motivo: { clave: "reinicio", texto: "Reinicio" } }),
      vista("a8", { torre: "T2", red: "R2", inicioTs: BASE + 6 * H, clientesPerdidos: 4, macs: [mac(21)], aps: [ap(21, 5, 1, 1)],
        motivo: { clave: "sin_respuesta", texto: "AP sin respuesta" }, causa: null }),
    ]);
  });
  after(async () => { await mongoose.disconnect(); });

  const pedir = (o = {}) => R.resumenPeriodo({ desde: DESDE, hasta: HASTA, excluidos: new Set([mac(20).toLowerCase()]), ...o });

  it("totales exactos: sin prolongadas ni alarmas solo de AP excluidos (RF 1)", async () => {
    const r = await pedir();
    // a1, a2, a3, a7, a8
    assert.deepEqual(r.totales, { alarmas: 5, clientesAfectados: 54 + 6 + 10 + 4, torres: 2, aps: 10, sinClasificar: 2 });
    assert.equal(r.desde, DESDE);
    assert.equal(r.hasta, HASTA);
  });

  it("torres: la alarma de 9 AP cuenta 1; motivo por moda, empate por precedencia; sin torre fuera", async () => {
    const r = await pedir();
    assert.deepEqual(r.torres.map((t) => t.torre), ["T1", "T2"]);
    const t1 = r.torres.find((t) => t.torre === "T1");
    assert.equal(t1.alarmas, 2);
    assert.equal(t1.clientesAfectados, 60);
    assert.equal(t1.aps, 9);
    // canal (1) y sin_respuesta (1) empatan: gana sin_respuesta
    assert.equal(t1.motivo.clave, "sin_respuesta");
    assert.equal(t1.ultimaTs, BASE + 15 * H);
    const t2 = r.torres.find((t) => t.torre === "T2");
    assert.equal(t2.alarmas, 2);
    assert.equal(t2.aps, 1, "el AP excluido no cuenta");
  });

  it("aps: cada AP de la alarma de 9 cuenta 1 (RF 2); clientes = antes − (min ?? ahora); excluido fuera", async () => {
    const r = await pedir();
    assert.ok(!r.aps.some((a) => a.mac.toUpperCase() === mac(20)), "AP excluido");
    const a1 = r.aps.find((a) => a.mac === mac(1));
    assert.equal(a1.alarmas, 2);
    assert.equal(a1.clientesAfectados, (10 - 2) + (20 - 2));
    assert.equal(a1.nombre, "AP1");
    assert.equal(a1.torre, "T1");
    assert.equal(a1.ultimaTs, BASE + 15 * H);
    for (let n = 3; n <= 9; n++) assert.equal(r.aps.find((a) => a.mac === mac(n)).alarmas, 1, `AP${n}`);
    assert.equal(r.aps.find((a) => a.mac === mac(2)).alarmas, 2);
    // orden: alarmas desc, luego clientes desc
    assert.equal(r.aps[0].mac, mac(1));
    const a21 = r.aps.find((a) => a.mac === mac(21));
    assert.equal(a21.alarmas, 2);
    assert.equal(a21.clientesAfectados, (5 - 4) + (5 - 1));
    assert.equal(a21.motivo.clave, "sin_respuesta");
    // AP2: en a1 pierde 8; en a7 antes 5, ahora 5 → 0
    assert.equal(r.aps.find((a) => a.mac === mac(2)).clientesAfectados, 8);
  });

  it("causas, tipos y horas locales (UTC−3)", async () => {
    const r = await pedir();
    assert.deepEqual(r.causas, [{ causa: "radio_ap", n: 2 }, { causa: "red_ajena", n: 1 }]);
    assert.deepEqual(r.tipos, [{ tipo: "caida_clientes", n: 4 }, { tipo: "ap_sin_contacto", n: 1 }]);
    assert.equal(r.horas.length, 24);
    for (const h of [2, 5, 6, 15, 23]) assert.equal(r.horas[h], 1, `hora ${h}`);
    assert.equal(r.horas[1], 0);
    assert.equal(r.horas.reduce((a, b) => a + b, 0), 5);
  });

  it("filtra por red", async () => {
    const r = await pedir({ red: "R2" });
    assert.equal(r.totales.alarmas, 3);
    assert.deepEqual(r.torres.map((t) => t.torre), ["T2"]);
  });

  it("desempate estable en los rankings: alarmas, clientes y después nombre/torre asc", async () => {
    // Misma cantidad y mismos clientes; se insertan en orden inverso al alfabético.
    const nombres = ["TZ", "TM", "TB"];
    await col().insertMany(nombres.map((t, i) => vista(`e${i}`, { torre: t, red: "RE", inicioTs: BASE + (i + 1) * H, clientesPerdidos: 5,
      macs: [mac(40 + i)], aps: [{ ...ap(40 + i, 9, 4, null), nombre: `N-${t}` }] })));
    const r = await pedir({ red: "RE" });
    assert.deepEqual(r.torres.map((t) => t.torre), ["TB", "TM", "TZ"]);
    assert.deepEqual(r.aps.map((a) => a.nombre), ["N-TB", "N-TM", "N-TZ"]);
  });

  it("los rankings se cortan en 100", async () => {
    const docs = Array.from({ length: 120 }, (_, i) => vista(`r${i}`, { torre: `TR${String(i).padStart(3, "0")}`, red: "RT", inicioTs: BASE + H + i * 1000,
      clientesPerdidos: 1, macs: [`BB:00:00:00:01:${String(i).padStart(2, "0")}`], aps: [{ ...ap(0, 5, 4, null), mac: `BB:00:00:00:01:${String(i).padStart(2, "0")}`, nombre: `RA${i}` }] }));
    await col().insertMany(docs);
    const r = await pedir({ red: "RT" });
    assert.equal(r.totales.torres, 120, "el total cuenta todas");
    assert.equal(r.torres.length, 100);
    assert.equal(r.aps.length, 100);
    assert.equal(r.totales.aps, 120);
  });

  it("truncado: false si la lectura entra en el tope, true si lo supera", async () => {
    assert.equal((await pedir()).truncado, false);
    const justo = await pedir({ red: "RE", maxAlarmas: 3 });
    assert.equal(justo.truncado, false, "exactamente el tope no es truncado");
    assert.equal(justo.totales.alarmas, 3);
    const recortado = await pedir({ red: "RE", maxAlarmas: 2 });
    assert.equal(recortado.truncado, true);
    assert.equal(recortado.totales.alarmas, 2);
  });

  it("período vacío: ceros y arrays vacíos (RF 5)", async () => {
    const r = await R.resumenPeriodo({ desde: HASTA + 30 * DIA, hasta: HASTA + 31 * DIA, excluidos: new Set() });
    assert.deepEqual(r.totales, { alarmas: 0, clientesAfectados: 0, torres: 0, aps: 0, sinClasificar: 0 });
    assert.deepEqual([r.torres, r.aps, r.causas, r.tipos], [[], [], [], []]);
    assert.deepEqual(r.horas, new Array(24).fill(0));
  });
});
