import { describe, it, before, after, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import mongoose from "mongoose";
import { conectarMongoPrueba } from "./conectarMongo.js";

const motivoSalto = await conectarMongoPrueba();

const R = motivoSalto ? null : await import("../src/repos/muestras.js");
const E = motivoSalto ? null : await import("../src/repos/eventos.js");
const L = motivoSalto ? null : await import("../src/repos/lecturas.js");
const A = motivoSalto ? null : await import("../src/repos/alarmas.js");
const { crearArmadorAlarmas } = motivoSalto ? {} : await import("../src/alarmas/armador.js");
const rondasReales = await import("../src/colector/rondas.js");

const db = () => mongoose.connection.db;
const S = 30000, MIN = 60000, H = 3600000;
const T = 1793883600000; // múltiplo de 30 s
const mudo = { info() {}, warn() {}, error() {}, debug() {} };
const repos = () => ({ ...E, ...L, ...A });

const apCrudo = (mac, clientes = 3) => ({
  mac, mode: "ap", eType: "ePMP", online: clientes, offline: 0, tid: "T1", nid: "R", lstUpd: T, sys: { online: true, nosta: clientes }, radio: {},
});
const smCrudo = (mac, pmac, { online = true, lstUpd = T - 10 * MIN, snr = 30, motivo = null, upTime = T - 30 * H } = {}) => ({
  mac, pmac, mode: "sm", eType: "ePMP", lstUpd,
  sys: { online, upTime, ...(motivo ? { lastCls: [{ code: motivo }] } : {}) },
  radio: { dlSNR: snr, ulSNR: snr - 1, dlRSSI: -60, ulRSSI: -61 },
});

let dir;
const poner = (ts, equipos) => fs.writeFileSync(path.join(dir, `ronda-${ts}.json.gz`), zlib.gzipSync(JSON.stringify({ ts, equipos })));
const ponerTruncada = (ts, equipos) => {
  const bueno = zlib.gzipSync(JSON.stringify({ ts, equipos }));
  fs.writeFileSync(path.join(dir, `ronda-${ts}.json.gz`), bueno.subarray(0, bueno.length - 10));
};

async function evento(mac, inicioTs, extra = {}) {
  const _id = `${mac}|${inicioTs}`;
  await E.crearEvento({
    _id, mac, torre: "T1", nombreAp: `AP ${mac}`, clase: "caida_brusca", estado: "abierto", inicioTs, referencia: 20, repeticiones: 1,
    episodios: [{ inicioTs, finTs: null, clase: "caida_brusca" }], fecha: new Date(inicioTs), ...extra,
  });
  return _id;
}

function armador({ ahora, excluidos = [], rondas, logger = mudo, leerConfig, over = {}, ...resto } = {}) {
  const reloj = { t: ahora };
  const a = crearArmadorAlarmas({
    repos: { ...repos(), ...over }, dirRondas: dir, reloj: () => reloj.t, logger, leerConfig: leerConfig ?? (async () => ({ excluidos })),
    ...(rondas ? { rondas } : {}), ...resto,
  });
  return { a, reloj };
}

describe("armador de alarmas", { skip: motivoSalto }, () => {
  before(async () => {
    await db().dropDatabase();
    await R.asegurarIndices();
    await E.asegurarIndicesEventos();
    await A.asegurarIndicesAlarmas();
  });
  after(async () => { await mongoose.disconnect(); });
  beforeEach(async () => {
    for (const c of ["eventos", "alarmas", "estado_ap", "metricas_ap", "transiciones_sm", "aps"]) await db().collection(c).deleteMany({});
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "alarmas-"));
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  it("índices de la colección alarmas, sin TTL", async () => {
    const indices = await db().collection("alarmas").indexes();
    const claves = indices.map((i) => JSON.stringify(i.key));
    for (const k of [{ mac: 1, inicioTs: -1 }, { torre: 1, inicioTs: -1 }, { "clasificacion.causa": 1, inicioTs: -1 }, { inicioTs: -1 }, { cerrada: 1 }]) {
      assert.ok(claves.includes(JSON.stringify(k)), `falta el índice ${JSON.stringify(k)}`);
    }
    assert.ok(indices.every((i) => i.expireAfterSeconds === undefined), "sin TTL");
  });

  it("evento nuevo: crea la alarma con su ventana, identidad y la parte del AP", async () => {
    await db().collection("aps").insertOne({ _id: "AP1", nombre: "Torre 1 Sector A", ip: "10.0.0.1", modelo: "F300", firmware: "4.7", torre: "T1", red: "R" });
    for (let i = -4; i <= 4; i++) await R.guardarEstados(T + i * S, [{ mac: "AP1", clientesOnline: i < 0 ? 20 : 5, clientesOffline: i < 0 ? 0 : 15, nosta: 20, enLinea: true }]);
    await R.guardarTransiciones([{ ts: T, smMac: "SM1", apMac: "AP1", de: true, a: false, motivo: "DEV_PING_TIMEOUT", dnTime: T }]);
    await db().collection("metricas_ap").insertMany([
      { mac: "AP1", lstUpd: T - 5 * MIN, ts: T - 5 * MIN, fecha: new Date(T), metricas: { cpu: 10, dlTPut: 500 } },
      { mac: "AP1", lstUpd: T, ts: T, fecha: new Date(T), metricas: { cpu: 90, dlTPut: 50 } },
    ]);
    const id = await evento("AP1", T);
    const { a } = armador({ ahora: T + 10 * MIN });
    await a.tick();
    const al = await A.leerAlarma(id);
    assert.ok(al, "alarma creada");
    assert.equal(al.mac, "AP1");
    assert.equal(al.nombre, "Torre 1 Sector A");
    assert.equal(al.torre, "T1");
    assert.equal(al.red, "R");
    assert.equal(al.identidad.firmware, "4.7");
    assert.equal(al.clase, "caida_brusca");
    assert.equal(al.inicioTs, T);
    assert.equal(al.desde, T - 6 * H);
    assert.equal(al.hasta, T + 24 * H);
    assert.equal(al.cerrada, false);
    assert.equal(al.clasificacion, null);
    assert.deepEqual(al.historialClasificacion, []);
    assert.equal(al.huecosRondas, 0);
    assert.equal(al.evento.estado, "abierto");
    assert.equal(al.evento.referencia, 20);
    assert.equal(al.evento.episodios.length, 1);
    assert.equal(al.ap.ts.length, 9);
    assert.deepEqual(al.ap.clientes, [20, 20, 20, 20, 5, 5, 5, 5, 5]);
    assert.equal(al.ap.offline[8], 15);
    assert.deepEqual(al.metricas.ts, [T - 5 * MIN, T]);
    assert.deepEqual(al.metricas.cpu, [10, 90]);
    assert.equal(al.metricas.rebCnt.length, 2);
    assert.deepEqual(al.resumen, { clientesAntes: 20, clientesMin: 5 });
    assert.equal(al.transiciones.length, 1);
  });

  it("tras un tick con rondas, clientes[i].cambios refleja online→offline y radio solo agrega cuando cambia", async () => {
    const id = await evento("AP1", T);
    poner(T - 2 * S, [apCrudo("AP1"), smCrudo("SM1", "AP1"), smCrudo("SM9", "OTRO")]);
    poner(T - S, [apCrudo("AP1"), smCrudo("SM1", "AP1")]);
    poner(T, [apCrudo("AP1"), smCrudo("SM1", "AP1", { online: false, motivo: "DEV_PING_TIMEOUT" })]);
    poner(T + S, [apCrudo("AP1"), smCrudo("SM1", "AP1", { online: false, motivo: "DEV_PING_TIMEOUT", lstUpd: T, snr: 12 })]);
    const { a, reloj } = armador({ ahora: T + 2 * MIN });
    await a.tick();
    let al = await A.leerAlarma(id);
    assert.equal(al.clientes.length, 1, "solo los SM de este AP");
    let c = al.clientes[0];
    assert.equal(c.mac, "SM1");
    assert.deepEqual(c.cambios, [[T - 2 * S, true, null], [T, false, "DEV_PING_TIMEOUT"]]);
    assert.deepEqual(c.radio.ts, [T - 2 * S, T + S]);
    assert.deepEqual(c.radio.dlSNR, [30, 12]);
    assert.equal(c.upTime.length, 2);
    assert.equal(al.rondasDesde, T - 2 * S);
    assert.equal(al.rondasHasta, T + S);

    // Otro tick sin rondas nuevas no duplica; una ronda nueva se agrega.
    await a.tick();
    poner(T + 2 * S, [apCrudo("AP1"), smCrudo("SM1", "AP1", { online: true, lstUpd: T, snr: 12 })]);
    reloj.t = T + 3 * MIN;
    await a.tick();
    al = await A.leerAlarma(id);
    c = al.clientes[0];
    assert.deepEqual(c.cambios, [[T - 2 * S, true, null], [T, false, "DEV_PING_TIMEOUT"], [T + 2 * S, true, null]]);
    assert.deepEqual(c.radio.ts, [T - 2 * S, T + S]);
    assert.equal(al.rondasHasta, T + 2 * S);

    // Un armador nuevo (reinicio del backend) sigue desde lo guardado sin duplicar.
    poner(T + 3 * S, [apCrudo("AP1"), smCrudo("SM1", "AP1", { online: true, lstUpd: T, snr: 12 }), smCrudo("SM2", "AP1")]);
    const otro = armador({ ahora: T + 4 * MIN });
    await otro.a.tick();
    al = await A.leerAlarma(id);
    assert.equal(al.clientes.length, 2);
    assert.equal(al.clientes[0].cambios.length, 3);
    assert.deepEqual(al.clientes[0].radio.ts, [T - 2 * S, T + S]);
    assert.deepEqual(al.clientes[1].cambios, [[T + 3 * S, true, null]]);
  });

  it("ronda gzip truncada en medio: cuenta un hueco y arma el resto", async () => {
    const id = await evento("AP1", T);
    poner(T, [apCrudo("AP1"), smCrudo("SM1", "AP1")]);
    ponerTruncada(T + S, [apCrudo("AP1"), smCrudo("SM1", "AP1", { online: false })]);
    poner(T + 2 * S, [apCrudo("AP1"), smCrudo("SM1", "AP1", { online: false, motivo: "DEV_SW_REBOOT" })]);
    const errores = [];
    const { a, reloj } = armador({ ahora: T + 5 * MIN, logger: { ...mudo, error: (...x) => errores.push(x) } });
    await a.tick();
    let al = await A.leerAlarma(id);
    assert.equal(al.huecosRondas, 1);
    assert.equal(al.rondasHasta, T + 2 * S);
    assert.deepEqual(al.clientes[0].cambios, [[T, true, null], [T + 2 * S, false, "DEV_SW_REBOOT"]]);
    assert.deepEqual(errores, []);
    reloj.t += 5 * MIN;
    await a.tick();
    al = await A.leerAlarma(id);
    assert.equal(al.huecosRondas, 1, "el hueco no se cuenta dos veces");
  });

  it("evento reabierto con finTs mayor después de quedar cerrada: se abre de nuevo con el hasta nuevo", async () => {
    const id = await evento("AP1", T);
    await E.cerrarEvento(id, { cierre: "recuperado", finTs: T + 10 * MIN });
    poner(T, [apCrudo("AP1"), smCrudo("SM1", "AP1")]);
    poner(T + 70 * MIN, [apCrudo("AP1"), smCrudo("SM1", "AP1")]);
    const { a, reloj } = armador({ ahora: T + 2 * H });
    await a.tick();
    let al = await A.leerAlarma(id);
    assert.equal(al.hasta, T + 70 * MIN);
    assert.equal(al.cerrada, true);
    assert.equal(al.completo.clientes, false, "las rondas no cubren desde el comienzo de la ventana");

    await E.reabrirEvento(id, { clase: "caida_brusca", referencia: 20, episodio: { inicioTs: T + 3 * H, finTs: null, clase: "caida_brusca" } });
    await E.cerrarEvento(id, { cierre: "recuperado", finTs: T + 4 * H });
    poner(T + 3 * H, [apCrudo("AP1"), smCrudo("SM1", "AP1", { online: false })]);
    reloj.t = T + 3.5 * H;
    await a.tick();
    al = await A.leerAlarma(id);
    assert.equal(al.cerrada, false);
    assert.equal(al.hasta, T + 5 * H);
    assert.equal(al.finTs, T + 4 * H);
    assert.equal(al.evento.episodios.length, 2);
    assert.deepEqual(al.clientes[0].cambios.at(-1), [T + 3 * H, false, null]);
  });

  it("13 eventos abiertos a la vez y 60 rondas: cada ronda se lee una sola vez", async () => {
    const aps = Array.from({ length: 13 }, (_, i) => `AP${String(i).padStart(2, "0")}`);
    for (const mac of aps) await evento(mac, T);
    for (let k = 0; k < 60; k++) {
      const ts = T - 20 * S + k * S;
      const equipos = [];
      for (const mac of aps) {
        equipos.push(apCrudo(mac));
        for (let j = 0; j < 4; j++) equipos.push(smCrudo(`${mac}-SM${j}`, mac, { online: ts < T }));
      }
      poner(ts, equipos);
    }
    let lecturas = 0;
    const rondas = { listarRondas: rondasReales.listarRondas, leerRonda: (d, ts) => { lecturas++; return rondasReales.leerRonda(d, ts); } };
    const { a } = armador({ ahora: T + 45 * S, rondas });
    await a.tick();
    assert.equal(lecturas, 60);
    for (const mac of aps) {
      const al = await A.leerAlarma(`${mac}|${T}`);
      assert.equal(al.rondasHasta, T + 39 * S);
      assert.equal(al.clientes.length, 4);
      assert.deepEqual(al.clientes[0].cambios, [[T - 20 * S, true, null], [T, false, null]]);
    }
  });

  it("con el índice grabado no lee ninguna ronda entera y arma lo mismo", async () => {
    const aps = ["APX0", "APX1"];
    for (const mac of aps) await evento(mac, T);
    for (let k = 0; k < 30; k++) {
      const ts = T - 20 * S + k * S;
      const equipos = [];
      for (const mac of aps) {
        equipos.push(apCrudo(mac));
        for (let j = 0; j < 3; j++) equipos.push(smCrudo(`${mac}-SM${j}`, mac, { online: ts < T }));
      }
      poner(ts, equipos);
      await rondasReales.escribirIndice(dir, ts, equipos);
    }
    let enteras = 0;
    const rondas = { ...rondasReales, leerRonda: (d, ts) => { enteras++; return rondasReales.leerRonda(d, ts); } };
    const { a } = armador({ ahora: T + 45 * S, rondas });
    await a.tick();
    assert.equal(enteras, 0);
    for (const mac of aps) {
      const al = await A.leerAlarma(`${mac}|${T}`);
      assert.equal(al.clientes.length, 3);
      assert.deepEqual(al.clientes[0].cambios, [[T - 20 * S, true, null], [T, false, null]]);
    }
  });

  it("una alarma con 52 SM durante 31 h queda bajo 16 MB", async () => {
    const inicio = T;
    const id = await evento("AP1", inicio);
    const desde = inicio - 6 * H, hasta = inicio + 25 * H;
    // Parte AP: estado cada 30 s y métricas cada 5 min durante toda la ventana.
    const horas = [];
    for (let h = desde; h <= hasta; h += H) {
      const m = [];
      for (let ts = h; ts < h + H && ts <= hasta; ts += S) m.push({ ts, clientes: 52, offline: 0, nosta: 52, enLinea: true, lstUpd: ts, hueco: false });
      horas.push({ _id: `AP1|${new Date(h).toISOString()}`, mac: "AP1", hora: new Date(h), fecha: new Date(h), m });
    }
    await db().collection("estado_ap").insertMany(horas);
    const metricas = [];
    for (let ts = desde; ts <= hasta; ts += 5 * MIN) {
      metricas.push({ mac: "AP1", lstUpd: ts, ts, fecha: new Date(ts), metricas: { cpu: 12.5, dlTPut: 51234.5, ulTPut: 1234.5, frameDl: 55.5, retransDl: 3.25, dropCount: 0, rfFreq: 5180, chWidth: 40, txPower: 22, dfsSts: 1, gpsSync: 2, gpsSats: 9, rebCnt: 14 } });
    }
    await db().collection("metricas_ap").insertMany(metricas);
    // Rondas en memoria: cada SM cambia lstUpd y todos sus valores de radio cada 5 min, y cae y vuelve cada 2 h.
    const lista = [];
    for (let ts = desde; ts <= hasta; ts += S) lista.push(ts);
    const sms = Array.from({ length: 52 }, (_, j) => `SM-${String(j).padStart(2, "0")}`);
    const rondas = {
      listarRondas: async (_d, d, h) => lista.filter((ts) => ts >= d && ts <= h),
      leerRonda: async (_d, ts) => {
        const k = Math.floor((ts - desde) / (5 * MIN));
        const equipos = [apCrudo("AP1", 52)];
        sms.forEach((mac, j) => {
          const v = k * 7 + j;
          equipos.push({
            mac, pmac: "AP1", mode: "sm", eType: "ePMP", lstUpd: desde + k * 5 * MIN + j,
            sys: { online: Math.floor((ts - desde) / (2 * H)) % 2 === 0, upTime: desde - H + (k % 100), lastCls: [{ code: "DEV_PING_TIMEOUT" }] },
            radio: {
              dlRSSI: -50 - (v % 30), ulRSSI: -51 - (v % 29), dlSNR: 20 + (v % 17) + 0.5, ulSNR: 19 + (v % 13) + 0.25, dlMCS: v % 10, ulMCS: (v + 3) % 10,
              dlRetransPktsPer: (v % 11) / 3, ulRetransPktsPer: (v % 7) / 3, txcap: 50 + (v % 50), txqul: 40 + (v % 60), dlTPut: 1000 + v * 1.5, ulTPut: 100 + v * 0.75,
            },
          });
        });
        return { ts, equipos };
      },
    };
    // Se crea al abrirse el evento; el evento se recupera a las 24 h y la alarma se completa al pasar su ventana.
    const { a, reloj } = armador({ ahora: inicio + 10 * MIN, rondas, maxRondasPorTick: Infinity });
    await a.tick();
    await E.cerrarEvento(id, { cierre: "recuperado", finTs: inicio + 24 * H });
    reloj.t = hasta + 10 * MIN;
    await a.tick();
    const al = await A.leerAlarma(id);
    const tam = mongoose.mongo.BSON.calculateObjectSize(al);
    console.log(`alarma de 52 SM durante 31 h: ${(tam / 1048576).toFixed(2)} MB`);
    assert.ok(tam < 16 * 1024 * 1024, `documento de ${tam} bytes`);
    assert.equal(al.clientes.length, 52);
    assert.equal(al.rondasHasta, hasta);
    assert.equal(al.cerrada, true);
    assert.equal(al.completo.clientes, true);
    assert.equal(al.completo.ap, true);
    assert.equal(al.ap.ts.length, lista.length);
  });

  it("MAC en excluidos: sin alarma", async () => {
    await evento("AA:BB:CC:DD:EE:01", T);
    const id2 = await evento("AA:BB:CC:DD:EE:02", T);
    const { a } = armador({ ahora: T + 10 * MIN, excluidos: ["AA:BB:CC:DD:EE:01"] });
    await a.tick();
    assert.equal(await A.leerAlarma(`AA:BB:CC:DD:EE:01|${T}`), null);
    assert.ok(await A.leerAlarma(id2));
  });

  it("eventos con inicio anterior a la búsqueda no crean alarma; con desdeTs sí", async () => {
    const id = await evento("AP1", T - 30 * H);
    await E.cerrarEvento(id, { cierre: "recuperado", finTs: T - 29 * H });
    const { a } = armador({ ahora: T });
    await a.tick();
    assert.equal(await A.leerAlarma(id), null);
    await a.tick({ desdeTs: T - 31 * H });
    const al = await A.leerAlarma(id);
    assert.ok(al);
    assert.equal(al.cerrada, true);
    assert.equal(al.completo.clientes, false);
  });

  it("un error en el armado se registra y tick no lanza; no corren dos ticks a la vez", async () => {
    const errores = [];
    let llamadas = 0;
    let soltar;
    const espera = new Promise((r) => { soltar = r; });
    const a = crearArmadorAlarmas({
      repos: { ...repos(), leerEventosParaAlarmas: async () => { llamadas++; await espera; throw new Error("base caída"); } },
      dirRondas: dir, reloj: () => T, logger: { ...mudo, error: (...x) => errores.push(x) }, leerConfig: async () => ({ excluidos: [] }),
    });
    const p1 = a.tick();
    const p2 = a.tick();
    soltar();
    await Promise.all([p1, p2]);
    assert.equal(llamadas, 1);
    assert.equal(errores.length, 1);
  });

  it("si no se pueden listar las rondas, igual guarda la parte del AP y no cierra", async () => {
    const id = await evento("AP1", T - 30 * H);
    await E.cerrarEvento(id, { cierre: "recuperado", finTs: T - 29 * H });
    await R.guardarEstados(T - 30 * H, [{ mac: "AP1", clientesOnline: 4, enLinea: true }]);
    const errores = [];
    const rondas = { listarRondas: async () => { throw new Error("EACCES"); }, leerRonda: rondasReales.leerRonda };
    const { a } = armador({ ahora: T, rondas, logger: { ...mudo, error: (...x) => errores.push(x) } });
    await a.tick({ desdeTs: T - 31 * H });
    const al = await A.leerAlarma(id);
    assert.deepEqual(al.ap.clientes, [4]);
    assert.equal(al.cerrada, false);
    assert.equal(errores.length, 1);
  });

  it("dos armadores a la vez sobre la misma alarma no duplican clientes ni cambios", async () => {
    const id = await evento("AP1", T);
    const base = armador({ ahora: T - 7 * H });
    await base.a.tick({ desdeTs: T - 8 * H }); // crea la alarma sin rondas todavía
    for (let k = 0; k < 6; k++) poner(T + k * S, [apCrudo("AP1"), smCrudo("SM1", "AP1", { online: k < 3 }), smCrudo("SM2", "AP1")]);
    const x = armador({ ahora: T + 5 * MIN });
    const y = armador({ ahora: T + 5 * MIN });
    await Promise.all([x.a.tick(), y.a.tick()]);
    const al = await A.leerAlarma(id);
    assert.deepEqual(al.clientes.map((c) => c.mac).sort(), ["SM1", "SM2"]);
    const sm1 = al.clientes.find((c) => c.mac === "SM1");
    assert.deepEqual(sm1.cambios, [[T, true, null], [T + 3 * S, false, null]]);
  });

  it("control optimista: un armador con una foto vieja no agrega nada sobre una alarma ya avanzada", async () => {
    const id = await evento("AP1", T);
    const primero = armador({ ahora: T + 10 * MIN });
    await primero.a.tick();
    const foto = await A.leerAlarmasAbiertas(); // antes de que haya rondas: rondasHasta null
    for (let k = 0; k < 4; k++) poner(T + k * S, [apCrudo("AP1"), smCrudo("SM1", "AP1", { online: k < 2 })]);
    await primero.a.tick();
    const antes = await A.leerAlarma(id);
    assert.equal(antes.rondasHasta, T + 3 * S);
    const errores = [];
    const viejo = armador({ ahora: T + 10 * MIN, over: { leerAlarmasAbiertas: async () => foto }, logger: { ...mudo, error: (...x) => errores.push(x) } });
    await viejo.a.tick();
    const despues = await A.leerAlarma(id);
    assert.deepEqual(despues.clientes, antes.clientes);
    assert.equal(despues.rondasHasta, antes.rondasHasta);
    assert.ok(errores.length >= 1);
    assert.equal(await A.agregarRondaClientes(id, T, [{ mac: "SM9", nuevo: true, cambios: [[T, true, null]], filas: [] }]), false);
    assert.equal((await A.leerAlarma(id)).clientes.length, 1);
  });

  it("al cerrar la alarma refresca la vista de su unidad; si falla, el tick sigue", async () => {
    const id = await evento("AP1", T);
    await E.cerrarEvento(id, { cierre: "recuperado", finTs: T + 10 * MIN });
    const pedidos = [];
    const { a } = armador({ ahora: T + 3 * H, refrescarVistas: async (args) => { pedidos.push(args); } });
    await a.tick();
    assert.equal((await A.leerAlarma(id)).cerrada, true);
    assert.deepEqual(pedidos, [{ ids: [id], clientesPorMac: null }]);
    // Si refrescar falla, el tick no se rompe y se avisa en el log.
    const id2 = await evento("AP2", T);
    await E.cerrarEvento(id2, { cierre: "recuperado", finTs: T + 10 * MIN });
    const avisos = [];
    const { a: b } = armador({
      ahora: T + 3 * H, logger: { ...mudo, error: (o, m) => avisos.push(m), warn: (o, m) => avisos.push(m) },
      refrescarVistas: async () => { throw new Error("vista caída"); },
    });
    await b.tick();
    assert.equal((await A.leerAlarma(id2)).cerrada, true);
    assert.ok(avisos.includes("Alarmas: no se pudo refrescar la vista"));
  });

  it("evento que sigue reabriéndose: hasta no pasa de inicio + 48 h y queda recortada", async () => {
    const id = await evento("AP1", T);
    await E.cerrarEvento(id, { cierre: "recuperado", finTs: T + 10 * MIN });
    const { a, reloj } = armador({ ahora: T + 3 * H });
    await a.tick();
    let al = await A.leerAlarma(id);
    assert.equal(al.recortada, false);
    assert.equal(al.cerrada, true);
    await E.reabrirEvento(id, { clase: "caida_brusca", referencia: 20, episodio: { inicioTs: T + 20 * H, finTs: null, clase: "caida_brusca" } });
    await E.cerrarEvento(id, { cierre: "recuperado", finTs: T + 60 * H });
    reloj.t = T + 21 * H;
    await a.tick();
    al = await A.leerAlarma(id);
    assert.equal(al.hasta, T + 48 * H);
    assert.equal(al.recortada, true);
    assert.equal(al.cerrada, false);
  });

  it("lee como mucho maxRondasPorTick rondas por tick y sigue en el próximo, sin releer", async () => {
    const id = await evento("AP1", T);
    for (let k = 0; k < 5; k++) poner(T + k * S, [apCrudo("AP1"), smCrudo("SM1", "AP1", { online: k % 2 === 0 })]);
    const leidas = [];
    const rondas = { listarRondas: rondasReales.listarRondas, leerRonda: (d, ts) => { leidas.push(ts); return rondasReales.leerRonda(d, ts); } };
    const { a } = armador({ ahora: T + 10 * MIN, rondas, maxRondasPorTick: 3 });
    await a.tick();
    assert.equal(leidas.length, 3);
    assert.equal((await A.leerAlarma(id)).rondasHasta, T + 2 * S);
    await a.tick();
    assert.deepEqual(leidas, [0, 1, 2, 3, 4].map((k) => T + k * S));
    const al = await A.leerAlarma(id);
    assert.equal(al.rondasHasta, T + 4 * S);
    assert.deepEqual(al.clientes[0].cambios.map((c) => c[1]), [true, false, true, false, true]);
  });

  it("con rondas pendientes por el tope no cierra aunque haya pasado la espera", async () => {
    const id = await evento("AP1", T - 30 * H);
    await E.cerrarEvento(id, { cierre: "recuperado", finTs: T - 29 * H });
    for (let k = 0; k < 3; k++) poner(T - 30 * H + k * S, [apCrudo("AP1"), smCrudo("SM1", "AP1")]);
    const { a } = armador({ ahora: T, maxRondasPorTick: 2 });
    await a.tick({ desdeTs: T - 31 * H });
    assert.equal((await A.leerAlarma(id)).cerrada, false);
    await a.tick();
    assert.equal((await A.leerAlarma(id)).cerrada, true);
  });

  it("si leerConfig falla, no crea alarmas nuevas pero sigue armando las que existen", async () => {
    const id = await evento("AP1", T);
    const base = armador({ ahora: T + MIN });
    await base.a.tick();
    await evento("AP2", T);
    poner(T + S, [apCrudo("AP1"), smCrudo("SM1", "AP1")]);
    await R.guardarEstados(T + S, [{ mac: "AP1", clientesOnline: 7, enLinea: true }]);
    const errores = [];
    const { a } = armador({ ahora: T + 5 * MIN, leerConfig: async () => { throw new Error("config"); }, logger: { ...mudo, error: (...x) => errores.push(x) } });
    await a.tick();
    assert.equal(await A.leerAlarma(`AP2|${T}`), null);
    const al = await A.leerAlarma(id);
    assert.equal(al.clientes.length, 1);
    assert.deepEqual(al.ap.clientes, [7]);
    assert.equal(errores.length, 1);
  });

  it("iniciar y detener", async () => {
    let ticks = 0;
    const a = crearArmadorAlarmas({
      repos: { ...repos(), leerEventosParaAlarmas: async () => { ticks++; return []; } },
      dirRondas: dir, reloj: () => T, logger: mudo, leerConfig: async () => ({ excluidos: [] }), cadaMs: 20,
    });
    a.iniciar();
    await new Promise((r) => setTimeout(r, 90));
    await a.detener();
    const vistos = ticks;
    assert.ok(vistos >= 2, `ticks: ${vistos}`);
    await new Promise((r) => setTimeout(r, 60));
    assert.equal(ticks, vistos, "detenido no vuelve a correr");
  });
});
