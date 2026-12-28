import { describe, it, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { conectarMongoPrueba } from "./conectarMongo.js";

const motivoSalto = await conectarMongoPrueba();

const R = motivoSalto ? null : await import("../src/repos/muestras.js");
const E = motivoSalto ? null : await import("../src/repos/eventos.js");
const L = motivoSalto ? null : await import("../src/repos/lecturas.js");
const { crearMotor } = motivoSalto ? {} : await import("../src/motor/motor.js");
const { crearColector } = await import("../src/colector/colector.js");
const { crearAnilloSm } = await import("../src/colector/anilloSm.js");
const { umbrales } = await import("../src/config/umbrales.js");

const db = () => mongoose.connection.db;
const S = 30000, MIN = 60000, DIA = 86400000;
const T0 = Math.floor((Date.now() - 2 * DIA) / S) * S;
const mudo = { info() {}, warn() {}, error() {}, debug() {} };

const apM = (mac, clientes, o = {}) => ({
  mac, torre: "T1", red: "R", enLinea: true, clientesOnline: clientes, clientesOffline: 0,
  nosta: clientes, lstUpd: T0 - 10 * MIN, metricas: {}, ...o,
});
const identidad = (mac, torre = "T1") => ({ mac, nombre: `AP ${mac}`, ip: "10.0.0.1", modelo: "F300", firmware: "4.7", torre, red: "R", serie: "S" });

function nuevo({ over = {}, anillo = crearAnilloSm(10), logger = mudo, publicar, leerConfig, refrescarVistas, medirMs } = {}) {
  const pub = [];
  const motor = crearMotor({
    repos: { ...R, ...E, leerEvento: async () => { throw new Error("la ronda no debe leer el evento completo"); }, ...over },
    umbrales, anillo, logger, esperaReintentoMs: 1, leerConfig, ...(refrescarVistas ? { refrescarVistas } : {}), ...(medirMs ? { medirMs } : {}),
    publicar: publicar ?? ((ev, d) => { pub.push([ev, d]); }),
  });
  return {
    motor, pub, anillo,
    alarmas: () => pub.filter(([e]) => e === "alarma").map(([, d]) => d),
    rondas: () => pub.filter(([e]) => e === "ronda").map(([, d]) => d),
  };
}

// Como el colector: primero guarda las muestras y después avisa al motor.
async function ronda(ctx, ts, aps, extra = {}) {
  await R.guardarEstados(ts, aps);
  await ctx.motor.procesarRonda({ ts, hueco: false, error: null, aps, sms: [], transiciones: [], ...extra });
}
async function estable(ctx, mac, desde, n = 6, c = 20, o = {}) {
  for (let i = 0; i < n; i++) await ronda(ctx, desde + i * S, [apM(mac, c, o)]);
  return desde + n * S;
}
// 6 rondas estables y una caída de 20 a 5. Devuelve el ts de la caída.
async function caer(ctx, mac, desde = T0, o = {}) {
  const ts = await estable(ctx, mac, desde, 6, 20, o);
  await ronda(ctx, ts, [apM(mac, 5, o)]);
  return ts;
}
// 4 rondas a 20: la última cierra. Devuelve el ts del cierre.
async function recuperar(ctx, mac, desde, o = {}) {
  for (let i = 0; i < 4; i++) await ronda(ctx, desde + i * S, [apM(mac, 20, o)]);
  return desde + 3 * S;
}
const eventos = () => db().collection("eventos").find({}).toArray();
const incidentes = () => db().collection("incidentes").find({}).toArray();
const metrica = (mac, lstUpd, metricas = {}, nosta = 43) => ({ mac, lstUpd, ts: lstUpd, metricas: { cpu: 10, dropCount: 0, rebCnt: 1, ...metricas }, nosta, clientesOnline: nosta });

describe("motor", { skip: motivoSalto }, () => {
  before(async () => {
    await db().dropDatabase();
    await R.asegurarIndices();
    await E.asegurarIndicesEventos();
  });
  beforeEach(async () => {
    for (const c of ["eventos", "incidentes", "estado_motor", "estado_ap", "metricas_ap", "transiciones_sm", "aps"]) {
      await db().collection(c).deleteMany({});
    }
    await R.guardarIdentidades([identidad("A1")]);
  });
  after(async () => { await mongoose.disconnect(); });

  it("indices_de_eventos", async () => {
    const indices = await db().collection("eventos").indexes();
    const claves = indices.map((i) => JSON.stringify(i.key));
    for (const k of ['{"estado":1,"inicioTs":-1}', '{"mac":1,"inicioTs":-1}', '{"torre":1,"inicioTs":-1}', '{"inicioTs":-1}']) assert.ok(claves.includes(k), k);
    assert.equal(indices.find((i) => i.key.fecha).expireAfterSeconds, 365 * 86400);
    const inc = await db().collection("incidentes").indexes();
    assert.equal(inc.find((i) => i.key.fecha).expireAfterSeconds, 365 * 86400);
  });

  it("caida_crea_evento_con_evidencia", async () => {
    const ctx = nuevo();
    await R.guardarMetricasNuevas([metrica("A1", T0 - 5 * MIN, { cpu: 33 })], new Map());
    await R.guardarMetricasNuevas([metrica("A1", T0 + 60 * MIN, { cpu: 99 })], new Map()); // posterior: no entra
    ctx.anillo.agregar({ mac: "S1", apMac: "A1", ts: T0, enLinea: true, metricas: { dlRSSI: -60 } });
    ctx.anillo.agregar({ mac: "S1", apMac: "A1", ts: T0 + S, enLinea: false, metricas: { dlRSSI: -61 } });
    const tsCaida = T0 + 6 * S;
    await R.guardarTransiciones([{ ts: tsCaida, smMac: "S1", apMac: "A1", de: true, a: false, motivo: "DEV_PING_TIMEOUT", dnTime: null }]);
    await R.guardarTransiciones([{ ts: tsCaida, smMac: "S2", apMac: "OTRO", de: true, a: false, motivo: "x", dnTime: null }]);
    assert.equal(await caer(ctx, "A1"), tsCaida);
    const [ev, ...resto] = await eventos();
    assert.equal(resto.length, 0);
    assert.equal(ev._id, `A1|${tsCaida}`);
    assert.equal(ev.mac, "A1");
    assert.equal(ev.torre, "T1");
    assert.equal(ev.clase, "clientes_en_linea");
    assert.equal(ev.estado, "abierto");
    assert.equal(ev.referencia, 20);
    assert.equal(ev.repeticiones, 1);
    assert.equal(ev.sinContactoProlongado, false);
    assert.ok(ev.fecha instanceof Date);
    assert.equal(ev.episodios.length, 1);
    const evid = ev.episodios[0].evidencia;
    assert.equal(evid.valores.find((v) => v.campo === "cpu").ultimo, 33);
    assert.equal(evid.parcial, false);
    assert.deepEqual(evid.clientes.map((c) => c.mac), ["S1"]);
    assert.equal(evid.clientes[0].motivoCaida, "DEV_PING_TIMEOUT");
    assert.deepEqual(evid.clientes[0].ultimas.map((m) => m.ts), [T0, T0 + S]);
    await ctx.motor.esperarTareas();
  });

  it("bandas: 7 dias en la misma franja, sobre el episodio, sin bloquear la ronda", async () => {
    const ctx = nuevo();
    const inicio = T0 + 6 * S;
    const docs = [];
    for (let i = 0; i < 25; i++) docs.push(metrica("A1", inicio - DIA + (i - 12) * 2 * MIN, { cpu: 10 + (i % 3) }));
    docs.push(metrica("A1", inicio - DIA + 3 * 3600000, { cpu: 500 })); // otra franja
    docs.push(metrica("A1", inicio - 8 * DIA, { cpu: 500 })); // fuera de 7 días
    docs.push(metrica("A1", inicio - 60000, { cpu: 90 })); // la última: fuera de rango
    await R.guardarMetricasNuevas(docs, new Map());
    await caer(ctx, "A1");
    await ctx.motor.esperarTareas();
    const [ev] = await eventos();
    const cpu = ev.episodios[0].evidencia.valores.find((v) => v.campo === "cpu");
    assert.equal(cpu.banda.n, 25);
    assert.equal(cpu.banda.mediana, 11);
    assert.equal(cpu.estado, "fuera");
  });

  it("bandas_fallan: sin_referencia, error registrado y la ronda sigue", async () => {
    const errores = [];
    const logger = { ...mudo, warn: (o) => errores.push(o), error: (o) => errores.push(o) };
    const ctx = nuevo({ logger, over: { leerMetricasFranja: async () => { throw new Error("maxTimeMS"); } } });
    await R.guardarMetricasNuevas([metrica("A1", T0 - MIN)], new Map());
    await caer(ctx, "A1");
    await ctx.motor.esperarTareas();
    const [ev] = await eventos();
    const cpu = ev.episodios[0].evidencia.valores.find((v) => v.campo === "cpu");
    assert.equal(cpu.banda, null);
    assert.equal(cpu.estado, "sin_referencia");
    assert.ok(errores.length >= 1);
  });

  it("ceguera_no_crea_eventos: lista caida >50 % y error de consulta", async () => {
    const macs = ["A1", "A2", "A3", "A4", "A5", "A6"];
    await R.guardarIdentidades(macs.map((m) => identidad(m)));
    const ctx = nuevo();
    for (let i = 0; i < 6; i++) await ronda(ctx, T0 + i * S, macs.map((m) => apM(m, 20)));
    // Solo llegan 2 de 6 y con 0 clientes: no se evalúan.
    const tsC = T0 + 6 * S;
    await ronda(ctx, tsC, [apM("A1", 0), apM("A2", 0)]);
    assert.deepEqual(await eventos(), []);
    const r = ctx.rondas().at(-1);
    assert.equal(r.ts, tsC);
    assert.equal(r.ceguera, true);
    assert.equal(r.hueco, true);
    assert.deepEqual(r.deltaGrilla, []);
    assert.equal(r.resumen.aps, 6, "aps significa AP conocidos, igual que /api/ahora");
    assert.equal(r.error, null, "ceguera por lista caida: sin error de consulta");
    // Todos los AP quedan con muestra hueco, incluidos los que llegaron.
    const desde = await R.leerEstadosDesde(tsC);
    for (const m of macs) {
      const e = desde.get(m).find((x) => x.ts === tsC);
      assert.equal(e.hueco, true, m);
    }
    // Consulta fallida.
    const tsE = tsC + S;
    await ctx.motor.procesarRonda({ ts: tsE, hueco: true, error: "timeout: x", aps: [], sms: [], transiciones: [] });
    assert.equal(ctx.rondas().at(-1).ceguera, true);
    assert.deepEqual(ctx.rondas().at(-1).error, { tipo: "timeout" }, "la ronda ciega informa el tipo de error");
    assert.equal(ctx.rondas().at(-1).resumen.aps, 6);
    assert.deepEqual(await eventos(), []);
    assert.equal(ctx.alarmas().length, 0);
    // La ronda siguiente, normal, no ve caída.
    await ronda(ctx, tsE + S, macs.map((m) => apM(m, 20)));
    assert.deepEqual(await eventos(), []);
    assert.equal(ctx.rondas().at(-1).ceguera, false);
  });

  it("duda_sin_alarmas_por_ap: un incidente rotulado", async () => {
    const macs = ["A1", "A2", "A3", "A4", "B1", "B2", "B3", "B4"];
    const torre = (m) => (m[0] === "A" ? "T1" : "T2");
    await db().collection("aps").deleteMany({});
    await R.guardarIdentidades(macs.map((m) => identidad(m, torre(m))));
    const ctx = nuevo();
    const aps = (o) => macs.map((m) => apM(m, 20, { torre: torre(m), ...o }));
    for (let i = 0; i < 6; i++) await ronda(ctx, T0 + i * S, aps());
    await ronda(ctx, T0 + 6 * S, aps({ enLinea: false }));
    await ronda(ctx, T0 + 7 * S, aps({ enLinea: false })); // aquí abren: ya no son "nuevos"
    const evs = await eventos();
    assert.equal(evs.length, 8);
    const incs = await incidentes();
    assert.equal(incs.length, 1);
    assert.equal(incs[0].alcance, "red");
    assert.equal(incs[0].rotulo, "Posible falla de cnMaestro o de su enlace");
    assert.ok(evs.every((e) => e.incidenteId === incs[0]._id));
    const al = ctx.alarmas();
    assert.equal(al.length, 1);
    assert.equal(al[0].alcance, "red");
    assert.equal(al[0].cantidadAps, 8);
    assert.equal(al[0].rotulo, "Posible falla de cnMaestro o de su enlace");
    await ctx.motor.esperarTareas();
  });

  it("incidente de torre con punto en el nombre: alarma unica y estado guardado; cierre publica", async () => {
    const macs = ["A1", "A2", "A3"];
    const torre = "Av. Yrigoyen";
    await db().collection("aps").deleteMany({});
    // 16 AP conocidos: 3 no llegan al 25 % de la red.
    const otros = Array.from({ length: 13 }, (_, i) => `X${i}`);
    await R.guardarIdentidades([...macs, ...otros].map((m) => identidad(m, torre)));
    const ctx = nuevo();
    const lista = (c) => [...macs.map((m) => apM(m, c, { torre })), ...otros.map((m) => apM(m, 3, { torre }))];
    let t = T0;
    for (let i = 0; i < 6; i++, t += S) await ronda(ctx, t, lista(20));
    const tsCaida = t;
    await ronda(ctx, t, lista(5)); t += S;
    const [inc] = await incidentes();
    assert.equal(inc.alcance, "torre");
    assert.equal(inc.clave, torre);
    assert.equal(ctx.alarmas().length, 1);
    assert.equal(ctx.alarmas()[0].alcance, "torre");
    assert.equal(inc.inicioTs, tsCaida);
    assert.ok(await db().collection("estado_motor").findOne({}), "el estado con torre punteada se guarda");
    const ctx2 = nuevo();
    await ctx2.motor.reconstruir(); // lee de vuelta la torre punteada
    for (let i = 0; i < 4; i++, t += S) await ronda(ctx2, t, lista(20));
    assert.ok((await eventos()).every((e) => e.estado === "cerrado"));
    assert.equal(ctx2.alarmas().length, 0, "sin alarma por AP al cerrar");
    const finEv = t - S;
    for (let i = 0; i <= 30; i++, t += S) await ronda(ctx2, t, lista(20));
    const [cerrado] = await incidentes();
    assert.equal(cerrado.estado, "cerrado");
    assert.equal(cerrado.finTs, finEv);
    assert.equal(ctx2.alarmas().length, 1);
    assert.equal(ctx2.alarmas()[0].estado, "cerrado");
    await ctx.motor.esperarTareas();
    await ctx2.motor.esperarTareas();
  });

  it("alarma agrupada: al abrir el incidente se retiran las alarmas de AP ya publicadas y al sumar se actualiza", async () => {
    const macs = ["A1", "A2", "A3", "A4"];
    const otros = Array.from({ length: 12 }, (_, i) => `X${i}`);
    await db().collection("aps").deleteMany({});
    await R.guardarIdentidades([...macs, ...otros].map((m) => identidad(m)));
    const ctx = nuevo();
    const lista = (caidos) => [...macs.map((m) => apM(m, caidos.includes(m) ? 5 : 20)), ...otros.map((m) => apM(m, 3))];
    let t = T0;
    for (let i = 0; i < 6; i++, t += S) await ronda(ctx, t, lista([]));
    await ronda(ctx, t, lista(["A1"])); t += S;
    await ronda(ctx, t, lista(["A1", "A2"])); t += S;
    assert.deepEqual(ctx.alarmas().map((a) => [a.alcance, a.clave, a.estado]), [["ap", "A1", "abierto"], ["ap", "A2", "abierto"]]);
    await ronda(ctx, t, lista(["A1", "A2", "A3"])); t += S;
    const [inc] = await incidentes();
    assert.equal(inc.alcance, "torre");
    const tras = ctx.alarmas().slice(2);
    const retiradas = tras.filter((a) => a.retirada);
    assert.deepEqual(retiradas.map((a) => [a.alcance, a.clave, a.estado, a.retirada]).sort(), [["ap", "A1", "cerrado", true], ["ap", "A2", "cerrado", true]]);
    assert.ok(retiradas.every((a) => a.id.startsWith(a.clave + "|")), "la retirada lleva el id de la alarma de AP");
    const abierta = tras.filter((a) => a.alcance === "torre");
    assert.equal(abierta.length, 1);
    assert.equal(abierta[0].cantidadAps, 3);
    assert.equal(tras.length, 3, "A3 nunca tuvo alarma de AP");

    const n = ctx.alarmas().length;
    await ronda(ctx, t, lista(["A1", "A2", "A3", "A4"])); t += S;
    const nuevas = ctx.alarmas().slice(n);
    assert.equal(nuevas.length, 1, "solo la alarma del incidente; A4 no tiene alarma de AP");
    assert.equal(nuevas[0].id, inc._id);
    assert.equal(nuevas[0].cantidadAps, 4);
    assert.equal(nuevas[0].eventoIds.length, 4);
    assert.ok(!nuevas[0].retirada);
    await ctx.motor.esperarTareas();
  });

  it("transiciones_sm_se_guardan: colector real, anillo compartido y motor", async () => {
    let t = T0 - 100;
    const timers = [];
    const reloj = {
      ahora: () => t,
      setTimeout: (f, ms) => { const h = { f, at: t + ms }; timers.push(h); return h; },
      clearTimeout: (h) => { const i = timers.indexOf(h); if (i >= 0) timers.splice(i, 1); },
    };
    let n = 0;
    const crudoAp = { eType: "ePMP", mode: "ap", mac: "A1", tid: "T1", nid: "R", model: "F300", lstUpd: T0 - MIN, online: 20, offline: 0, sys: { online: true, nosta: 20 } };
    const crudoSm = (online) => ({ eType: "ePMP", mode: "sm", mac: "S1", pmac: "A1", lstUpd: T0 - MIN, sys: { online, dnTime: null, lastCls: [{ code: "DEV_PING_TIMEOUT" }] }, radio: { dlRSSI: -60 } });
    const cliente = { consultar: async (campos) => (campos.includes("sys.online") ? { equipos: [crudoAp, crudoSm(n++ < 1)], ms: 1, bytesRed: 1 } : { equipos: [] }) };
    const anillo = crearAnilloSm(10);
    const ctx = nuevo({ anillo });
    let aviso;
    const colector = crearColector({
      cliente, repos: R, reloj, anillo, logger: mudo,
      alRonda: async (p) => { await ctx.motor.procesarRonda(p); aviso(); },
    });
    colector.iniciar();
    for (let i = 0; i < 2; i++) {
      const hecho = new Promise((r) => { aviso = r; });
      timers.sort((a, b) => a.at - b.at);
      const h = timers.shift();
      t = h.at;
      h.f();
      await hecho;
      // El aviso sale desde adentro de la ronda: se deja terminar para que el turno siguiente no sea un salteo.
      await new Promise((r) => setTimeout(r, 20));
    }
    await colector.detener();
    const docs = await db().collection("transiciones_sm").find({}).toArray();
    assert.equal(docs.length, 1);
    assert.equal(docs[0].smMac, "S1");
    assert.equal(docs[0].a, false);
    assert.equal(anillo.ultimas("S1").length, 2);
    assert.equal(ctx.rondas().length, 2);
  });

  it("inicio_refinado_con_dntime: el id y el agrupador usan el valor sin refinar", async () => {
    const ctx = nuevo();
    const tsCaida = T0 + 6 * S;
    await R.guardarTransiciones([
      { ts: tsCaida, smMac: "S1", apMac: "A1", de: true, a: false, motivo: "x", dnTime: tsCaida - 90000 },
      { ts: tsCaida - S, smMac: "S2", apMac: "A1", de: true, a: false, motivo: "x", dnTime: tsCaida - 40000 },
      { ts: tsCaida - S, smMac: "S3", apMac: "A1", de: true, a: false, motivo: "x", dnTime: tsCaida - 6 * MIN }, // más de 5 min
      { ts: tsCaida - S, smMac: "S4", apMac: "A1", de: false, a: true, motivo: "x", dnTime: tsCaida - 200000 }, // vuelta
    ]);
    await caer(ctx, "A1");
    const [ev] = await eventos();
    assert.equal(ev._id, `A1|${tsCaida}`);
    assert.equal(ev.inicioTs, tsCaida - 90000);
    assert.equal(ev.episodios[0].inicioTs, tsCaida - 90000);
    assert.equal(ctx.alarmas()[0].inicioTs, tsCaida - 90000);
    const snap = await db().collection("estado_motor").findOne({});
    assert.equal(snap.detectores.A1.evento.inicioTs, tsCaida);
    assert.equal(snap.agrupador.pendientes[0].ts, tsCaida);
    assert.deepEqual(snap.agrupador.abiertos, [`A1|${tsCaida}`]);
    await ctx.motor.esperarTareas();
  });

  it("dnTime en segundos epoch tambien refina", async () => {
    const ctx = nuevo();
    const tsCaida = T0 + 6 * S;
    await R.guardarTransiciones([{ ts: tsCaida, smMac: "S1", apMac: "A1", de: true, a: false, motivo: "x", dnTime: (tsCaida - 60000) / 1000 }]);
    await caer(ctx, "A1");
    assert.equal((await eventos())[0].inicioTs, tsCaida - 60000);
    await ctx.motor.esperarTareas();
  });

  it("reinicio_durante_evento: no duplica ni cierra; luego cierra una sola vez", async () => {
    const ctx = nuevo();
    const tsCaida = await caer(ctx, "A1");
    await ctx.motor.esperarTareas();
    const ctx2 = nuevo();
    await ctx2.motor.reconstruir();
    await ronda(ctx2, tsCaida + S, [apM("A1", 5)]);
    let evs = await eventos();
    assert.equal(evs.length, 1);
    assert.equal(evs[0].estado, "abierto");
    assert.equal(evs[0].episodios.length, 1);
    assert.equal(ctx2.alarmas().length, 0);
    await recuperar(ctx2, "A1", tsCaida + 2 * S);
    evs = await eventos();
    assert.equal(evs.length, 1);
    assert.equal(evs[0].estado, "cerrado");
    assert.equal(evs[0].cierre, "recuperado");
    assert.equal(ctx2.alarmas().length, 1);
    await ctx2.motor.esperarTareas();
  });

  it("reinicio: reproduce muestras no procesadas y aplica el cambio una vez", async () => {
    const ctx = nuevo();
    const t = await estable(ctx, "A1", T0);
    // Las muestras llegaron a estado_ap pero el motor no las vio.
    await R.guardarEstados(t, [apM("A1", 5)]);
    await R.guardarEstados(t + S, [apM("A1", 5)]);
    const ctx2 = nuevo();
    await ctx2.motor.reconstruir();
    await ctx2.motor.esperarTareas();
    const evs = await eventos();
    assert.equal(evs.length, 1);
    assert.equal(evs[0]._id, `A1|${t}`);
    assert.equal(ctx2.alarmas().length, 1);
    assert.equal(ctx2.rondas().length, 0, "reproducir no publica rondas viejas");
    // Otro reinicio no aplica nada de nuevo.
    const ctx3 = nuevo();
    await ctx3.motor.reconstruir();
    assert.equal((await eventos()).length, 1);
    assert.equal(ctx3.alarmas().length, 0);
    await ctx3.motor.esperarTareas();
  });

  it("caida entre escribir eventos y el estado: no duplica abre, cierra ni reabre", async () => {
    let romper = false;
    const guardarEstadoMotor = async (...a) => { if (romper) throw new Error("caida simulada"); return E.guardarEstadoMotor(...a); };
    const ctx = nuevo({ over: { guardarEstadoMotor } });
    const t0 = await estable(ctx, "A1", T0);
    romper = true;
    await ronda(ctx, t0, [apM("A1", 5)]);
    const fin = await recuperar(ctx, "A1", t0 + S);
    const tRe = fin + S;
    await ronda(ctx, tRe, [apM("A1", 5)]);
    const antes = (await eventos())[0];
    assert.equal(antes.repeticiones, 2);
    assert.equal(antes.episodios.length, 2);
    assert.equal(antes.estado, "abierto");
    await ctx.motor.esperarTareas();

    const ctx2 = nuevo();
    await ctx2.motor.reconstruir();
    await ctx2.motor.esperarTareas();
    const evs = await eventos();
    assert.equal(evs.length, 1);
    assert.equal(evs[0].repeticiones, 2);
    assert.equal(evs[0].episodios.length, 2);
    assert.equal(evs[0].estado, "abierto", "el cierre reproducido no pisa la reapertura");
    assert.equal(evs[0].episodios[0].finTs, fin);
    assert.equal(ctx2.alarmas().length, 0, "ya publicadas antes de caer");
    // El detector quedó en evento: la ronda siguiente sigue igual.
    await ronda(ctx2, tRe + S, [apM("A1", 5)]);
    assert.equal((await eventos()).length, 1);
    const finRe = await recuperar(ctx2, "A1", tRe + 2 * S);
    const [e2] = await eventos();
    assert.equal(e2.estado, "cerrado");
    assert.equal(e2.finTs, finRe);
    await ctx2.motor.esperarTareas();
  });

  it("sin estado guardado: conserva los abiertos y los cierra al recuperar la referencia", async () => {
    const ctx = nuevo();
    const tsCaida = await caer(ctx, "A1");
    await ctx.motor.esperarTareas();
    await db().collection("estado_motor").deleteMany({});
    const ctx2 = nuevo();
    await ctx2.motor.reconstruir();
    let t = tsCaida + S;
    for (let i = 0; i < 6; i++, t += S) await ronda(ctx2, t, [apM("A1", 10)]); // 10 < 18: no cierra
    assert.equal((await eventos())[0].estado, "abierto");
    for (let i = 0; i < 3; i++, t += S) await ronda(ctx2, t, [apM("A1", 18)]);
    assert.equal((await eventos())[0].estado, "abierto");
    await ronda(ctx2, t, [apM("A1", 18)]);
    const evs = await eventos();
    assert.equal(evs.length, 1, "sin evento nuevo");
    assert.equal(evs[0].estado, "cerrado");
    assert.equal(evs[0].cierre, "recuperado");
    assert.equal(evs[0].finTs, t);
    assert.equal(ctx2.alarmas().length, 1);
    await ctx2.motor.esperarTareas();
  });

  it("sin estado guardado: un incidente abierto sigue y se cierra", async () => {
    const macs = ["A1", "A2", "A3"];
    const otros = Array.from({ length: 13 }, (_, i) => `X${i}`);
    await db().collection("aps").deleteMany({});
    await R.guardarIdentidades([...macs, ...otros].map((m) => identidad(m)));
    const ctx = nuevo();
    const lista = (c) => [...macs.map((m) => apM(m, c)), ...otros.map((m) => apM(m, 3))];
    let t = T0;
    for (let i = 0; i < 6; i++, t += S) await ronda(ctx, t, lista(20));
    await ronda(ctx, t, lista(5)); t += S;
    await ctx.motor.esperarTareas();
    await db().collection("estado_motor").deleteMany({});
    const ctx2 = nuevo();
    await ctx2.motor.reconstruir();
    for (let i = 0; i <= 35; i++, t += S) await ronda(ctx2, t, lista(20));
    const incs = await incidentes();
    assert.equal(incs.length, 1);
    assert.equal(incs[0].estado, "cerrado");
    assert.equal(ctx2.alarmas().length, 1);
    assert.equal(ctx2.alarmas()[0].alcance, "torre");
    await ctx2.motor.esperarTareas();
  });

  it("reconocido_reabre_y_avisa_una_vez", async () => {
    const ctx = nuevo();
    const tsCaida = await caer(ctx, "A1");
    const id = `A1|${tsCaida}`;
    let t = await recuperar(ctx, "A1", tsCaida + S) + S;
    assert.deepEqual(ctx.alarmas().map((a) => a.estado), ["abierto", "cerrado"]);
    await L.reconocerEventoAbierto(id);
    await ronda(ctx, t, [apM("A1", 5)]); t += S;
    let [ev] = await eventos();
    assert.equal(ev.estado, "abierto");
    assert.equal(ev.repeticiones, 2);
    assert.equal(ev.episodios.length, 2);
    assert.equal(ev.finTs, undefined);
    assert.equal(ev.cierre, undefined);
    assert.deepEqual(ctx.alarmas().map((a) => a.estado), ["abierto", "cerrado", "abierto"]);
    assert.equal(ctx.alarmas().at(-1).repeticiones, 2);

    // Cierra (avisa) y vuelve a reabrir: solo sube repeticiones.
    t = await recuperar(ctx, "A1", t) + S;
    assert.equal(ctx.alarmas().length, 4);
    await ronda(ctx, t, [apM("A1", 5)]); t += S;
    [ev] = await eventos();
    assert.equal(ev.repeticiones, 3);
    assert.equal(ev.estado, "abierto");
    assert.equal(ctx.alarmas().length, 4, "sin aviso repetido");
    await ctx.motor.esperarTareas();
  });

  it("reconocer un evento abierto y reabrirlo tras cerrar avisa una vez; reconocer rearma el aviso", async () => {
    const ctx = nuevo();
    const tsCaida = await caer(ctx, "A1");
    const id = `A1|${tsCaida}`;
    await L.reconocerEventoAbierto(id);
    let t = await recuperar(ctx, "A1", tsCaida + S) + S;
    assert.equal((await eventos())[0].estado, "cerrado");
    assert.equal(ctx.alarmas().length, 2);
    await ronda(ctx, t, [apM("A1", 5)]); t += S;
    assert.equal(ctx.alarmas().length, 3);
    // Reconocer mientras está abierto (lo único que permite la ruta) rearma el aviso de la próxima reapertura.
    await L.reconocerEventoAbierto(id);
    t = await recuperar(ctx, "A1", t) + S;
    assert.equal(ctx.alarmas().length, 4);
    await ronda(ctx, t, [apM("A1", 5)]);
    assert.equal(ctx.alarmas().length, 5);
    assert.equal(ctx.alarmas().at(-1).estado, "abierto");
    await ctx.motor.esperarTareas();
  });

  it("incidente reconocido: la recaida vuelve a abierto y avisa la alarma del incidente", async () => {
    const macs = ["A1", "A2", "A3"];
    const otros = Array.from({ length: 13 }, (_, i) => `X${i}`);
    await db().collection("aps").deleteMany({});
    await R.guardarIdentidades([...macs, ...otros].map((m) => identidad(m)));
    const ctx = nuevo();
    const relleno = otros.map((m) => apM(m, 3));
    const soloA1 = (c1) => [...macs.map((m) => apM(m, m === "A1" ? c1 : 20)), ...relleno];
    const todos = (c) => [...macs.map((m) => apM(m, c)), ...relleno];
    let t = T0;
    for (let i = 0; i < 6; i++, t += S) await ronda(ctx, t, todos(20));
    await ronda(ctx, t, todos(5)); t += S;
    for (let i = 0; i < 4; i++, t += S) await ronda(ctx, t, todos(20));
    const [inc] = await incidentes();
    await L.reconocerIncidenteAbierto(inc._id);
    const n = ctx.alarmas().length;
    await ronda(ctx, t, soloA1(5)); t += S;
    const [inc2] = await incidentes();
    assert.equal(inc2.estado, "abierto");
    assert.equal(inc2.repeticiones, 2);
    assert.equal(ctx.alarmas().length, n + 1);
    assert.equal(ctx.alarmas().at(-1).id, inc._id);
    // Ya abierto: otra recaída solo suma repeticiones.
    for (let i = 0; i < 4; i++, t += S) await ronda(ctx, t, soloA1(20));
    await ronda(ctx, t, soloA1(5));
    const [inc3] = await incidentes();
    assert.equal(inc3.repeticiones, 3);
    assert.equal(ctx.alarmas().length, n + 1);
    await ctx.motor.esperarTareas();
  });

  it("primera_metrica_posterior_confirma: sin cambiar la clase del evento", async () => {
    const lecturas = [];
    const ctx = nuevo({ over: { leerPrimeraMetricaDesde: async (m, d) => { lecturas.push(m); return R.leerPrimeraMetricaDesde(m, d); } } });
    await R.guardarMetricasNuevas([metrica("A1", T0 - MIN, {}, 43)], new Map());
    const t0 = await estable(ctx, "A1", T0);
    await ronda(ctx, t0, [apM("A1", 0, { enLinea: false })]);
    await ronda(ctx, t0 + S, [apM("A1", 0, { enLinea: false })]);
    const fin = await recuperar(ctx, "A1", t0 + 2 * S);
    let [ev] = await eventos();
    assert.equal(ev.clase, "ap_sin_contacto");
    assert.equal(ev.estado, "cerrado");
    assert.equal(ev.confirmada, undefined);
    // Sin lstUpd nuevo no se consulta.
    lecturas.length = 0;
    await ronda(ctx, fin + S, [apM("A1", 20)]);
    assert.deepEqual(lecturas, []);
    // La primera métrica posterior confirma.
    const lst = fin + 40000;
    await R.guardarMetricasNuevas([metrica("A1", lst, {}, 15)], new Map());
    await ronda(ctx, fin + 2 * S, [apM("A1", 20, { lstUpd: lst })]);
    assert.deepEqual(lecturas, ["A1"]);
    [ev] = await eventos();
    assert.equal(ev.confirmada, true);
    assert.deepEqual(ev.motivosConfirmacion, ["nosta_bajo"]);
    assert.equal(ev.clase, "ap_sin_contacto");
    assert.equal(ev.episodios.at(-1).clase, "ap_sin_contacto");
    assert.equal(ev.episodios.at(-1).evidencia.posterior.nosta, 15);
    // Una sola vez.
    lecturas.length = 0;
    await ronda(ctx, fin + 3 * S, [apM("A1", 20, { lstUpd: lst + 1 })]);
    assert.deepEqual(lecturas, []);
    await ctx.motor.esperarTareas();
  });

  it("confirmacion: deja de mirar a los 15 min; sobrevive a un reinicio", async () => {
    const ctx = nuevo();
    await R.guardarMetricasNuevas([metrica("A1", T0 - MIN, {}, 43)], new Map());
    const tsCaida = await caer(ctx, "A1");
    const fin = await recuperar(ctx, "A1", tsCaida + S);
    await ctx.motor.esperarTareas();
    assert.equal((await db().collection("estado_motor").findOne({})).confirmaciones.length, 1);
    const ctx2 = nuevo();
    await ctx2.motor.reconstruir();
    // Un lstUpd nuevo tras el reinicio y dentro de los 15 min confirmaría; aquí ya pasaron.
    await ronda(ctx2, fin + 16 * MIN, [apM("A1", 20)]);
    const lst = fin + 17 * MIN;
    await R.guardarMetricasNuevas([metrica("A1", lst, {}, 15)], new Map());
    await ronda(ctx2, fin + 18 * MIN, [apM("A1", 20, { lstUpd: lst })]);
    assert.equal((await eventos())[0].confirmada, undefined);
    assert.equal((await db().collection("estado_motor").findOne({})).confirmaciones.length, 0);
    await ctx2.motor.esperarTareas();
  });

  it("confirmacion pendiente sigue tras un reinicio", async () => {
    const ctx = nuevo();
    await R.guardarMetricasNuevas([metrica("A1", T0 - MIN, {}, 43)], new Map());
    const tsCaida = await caer(ctx, "A1");
    const fin = await recuperar(ctx, "A1", tsCaida + S);
    await ctx.motor.esperarTareas();
    const ctx2 = nuevo();
    await ctx2.motor.reconstruir();
    const lst = fin + 1000;
    await R.guardarMetricasNuevas([metrica("A1", lst, {}, 15)], new Map());
    await ronda(ctx2, fin + S, [apM("A1", 20, { lstUpd: lst })]);
    assert.equal((await eventos())[0].confirmada, true);
    await ctx2.motor.esperarTareas();
  });

  it("una banda tardia no pisa la confirmacion", async () => {
    let soltar;
    const compuerta = new Promise((r) => { soltar = r; });
    const leerMetricasFranja = async (...a) => { await compuerta; return E.leerMetricasFranja(...a); };
    const ctx = nuevo({ over: { leerMetricasFranja } });
    const inicio = T0 + 6 * S;
    const docs = [metrica("A1", T0 - MIN, {}, 43)];
    for (let i = 0; i < 25; i++) docs.push(metrica("A1", inicio - DIA + i * MIN, { cpu: 10 }, 43));
    await R.guardarMetricasNuevas(docs, new Map());
    await caer(ctx, "A1");
    const fin = await recuperar(ctx, "A1", inicio + S);
    const lst = fin + 1000;
    await R.guardarMetricasNuevas([metrica("A1", lst, {}, 15)], new Map());
    await ronda(ctx, fin + S, [apM("A1", 20, { lstUpd: lst })]);
    assert.equal((await eventos())[0].confirmada, true);
    soltar();
    await ctx.motor.esperarTareas();
    const [ev] = await eventos();
    assert.equal(ev.confirmada, true);
    assert.equal(ev.episodios[0].clase, "clientes_en_linea");
    assert.equal(ev.episodios[0].evidencia.posterior.nosta, 15);
    assert.equal(ev.episodios[0].evidencia.valores.find((v) => v.campo === "cpu").banda.n, 25);
  });

  it("al cerrar: volvioS de cada SM desde transiciones_sm; null si no volvio", async () => {
    const ctx = nuevo();
    const tsCaida = T0 + 6 * S;
    await R.guardarTransiciones([
      { ts: tsCaida, smMac: "S1", apMac: "A1", de: true, a: false, motivo: "x", dnTime: null },
      { ts: tsCaida, smMac: "S2", apMac: "A1", de: true, a: false, motivo: "x", dnTime: null },
    ]);
    await caer(ctx, "A1");
    await R.guardarTransiciones([
      { ts: tsCaida + 2 * S, smMac: "S1", apMac: "A1", de: false, a: true, motivo: null, dnTime: null },
      { ts: tsCaida + 3 * S, smMac: "S1", apMac: "A1", de: true, a: false, motivo: null, dnTime: null },
      { ts: tsCaida + 4 * S, smMac: "S1", apMac: "A1", de: false, a: true, motivo: null, dnTime: null },
    ]);
    await recuperar(ctx, "A1", tsCaida + S);
    const [ev] = await eventos();
    const por = Object.fromEntries(ev.episodios[0].evidencia.clientes.map((c) => [c.mac, c.volvioS]));
    assert.deepEqual(por, { S1: 60, S2: null });
    await ctx.motor.esperarTareas();
  });

  it("ap_sin_contacto_prolongado: tras 24 h marca el indicador, sin nuevos avisos", async () => {
    const ctx = nuevo();
    const t0 = await estable(ctx, "A1", T0);
    const fuera = { enLinea: false };
    await ronda(ctx, t0, [apM("A1", 0, fuera)]);
    await ronda(ctx, t0 + S, [apM("A1", 0, fuera)]);
    assert.equal(ctx.alarmas().length, 1);
    await ronda(ctx, t0 + DIA - S, [apM("A1", 0, fuera)]);
    assert.equal((await eventos())[0].sinContactoProlongado, false);
    await ronda(ctx, t0 + DIA, [apM("A1", 0, fuera)]);
    const [ev] = await eventos();
    assert.equal(ev.sinContactoProlongado, true);
    assert.equal(ev.estado, "abierto");
    assert.equal(ctx.alarmas().length, 1, "sin nuevos avisos");
    await ctx.motor.esperarTareas();
  });

  it("incidente de red absorbe a la torre: los eventos pasan a la red y la torre cierra como absorbida", async () => {
    const t1 = ["A1", "A2", "A3"], t2 = ["B1", "B2"];
    const otros = Array.from({ length: 11 }, (_, i) => `X${i}`);
    const torre = (m) => (m[0] === "A" ? "T1" : m[0] === "B" ? "T2" : "T3");
    await db().collection("aps").deleteMany({});
    await R.guardarIdentidades([...t1, ...t2, ...otros].map((m) => identidad(m, torre(m))));
    const ctx = nuevo();
    const lista = (cae) => [...t1, ...t2, ...otros].map((m) => apM(m, cae.includes(m) ? 5 : 20, { torre: torre(m) }));
    let t = T0;
    for (let i = 0; i < 6; i++, t += S) await ronda(ctx, t, lista([]));
    await ronda(ctx, t, lista(t1)); t += S;
    await ronda(ctx, t, lista([...t1, ...t2]));
    const incs = await incidentes();
    const deTorre = incs.find((i) => i.alcance === "torre");
    const deRed = incs.find((i) => i.alcance === "red");
    assert.equal(deTorre.estado, "cerrado");
    assert.equal(deTorre.cierre, "absorbido");
    assert.equal(deRed.estado, "abierto");
    assert.equal(deRed.eventoIds.length, 5);
    assert.ok((await eventos()).every((e) => e.incidenteId === deRed._id));
    assert.deepEqual(ctx.alarmas().map((a) => [a.alcance, a.estado]), [["torre", "abierto"], ["torre", "cerrado"], ["red", "abierto"]]);
    await ctx.motor.esperarTareas();
  });

  it("recaida despues de cerrado el incidente: la alarma es del evento y se suelta del incidente", async () => {
    const macs = ["A1", "A2", "A3"];
    const otros = Array.from({ length: 13 }, (_, i) => `X${i}`);
    await db().collection("aps").deleteMany({});
    await R.guardarIdentidades([...macs, ...otros].map((m) => identidad(m)));
    const ctx = nuevo();
    const relleno = otros.map((m) => apM(m, 3));
    const todos = (c) => [...macs.map((m) => apM(m, c)), ...relleno];
    const soloA1 = (c) => [...macs.map((m) => apM(m, m === "A1" ? c : 20)), ...relleno];
    let t = T0;
    for (let i = 0; i < 6; i++, t += S) await ronda(ctx, t, todos(20));
    const tsCaida = t;
    await ronda(ctx, t, todos(5)); t += S;
    for (let i = 0; i < 4 + 31; i++, t += S) await ronda(ctx, t, todos(20));
    assert.equal((await incidentes())[0].estado, "cerrado");
    const n = ctx.alarmas().length;
    await ronda(ctx, t, soloA1(5));
    const ev = (await eventos()).find((e) => e._id === `A1|${tsCaida}`);
    assert.equal(ev.estado, "abierto");
    assert.equal(ev.incidenteId, undefined);
    assert.equal(ctx.alarmas().length, n + 1);
    assert.equal(ctx.alarmas().at(-1).alcance, "ap");
    await ctx.motor.esperarTareas();
  });

  it("doscientas_reaperturas: documento acotado y el evento sigue funcionando", async () => {
    const smMacs = Array.from({ length: 43 }, (_, i) => `S${i}`);
    const anillo = crearAnilloSm(10);
    const metricas = { dlRSSI: -60, ulRSSI: -61, dlSNR: 30, ulSNR: 31, dlMCS: 7, ulMCS: 7, retransDl: 1, retransUl: 1, txcap: 90, txqul: 90, txPower: 20, dlTPut: 1000, ulTPut: 500 };
    for (const mac of smMacs) for (let i = 0; i < 10; i++) anillo.agregar({ mac, apMac: "A1", ts: T0 + i, enLinea: true, dnTime: null, motivoCaida: "DEV_PING_TIMEOUT", lstUpd: T0, metricas });
    const ctx = nuevo({ anillo });
    const caidas = (ts) => R.guardarTransiciones(smMacs.map((smMac) => ({ ts, smMac, apMac: "A1", de: true, a: false, motivo: "x", dnTime: null })));
    await caidas(T0 + 6 * S);
    let t = await caer(ctx, "A1") + S;
    for (let i = 0; i < 200; i++) {
      t = await recuperar(ctx, "A1", t) + S;
      await caidas(t);
      await ronda(ctx, t, [apM("A1", 5)]);
      t += S;
    }
    await ctx.motor.esperarTareas();
    const [{ tam }] = await db().collection("eventos").aggregate([{ $project: { tam: { $bsonSize: "$$ROOT" } } }]).toArray();
    assert.ok(tam < 2 * 1024 * 1024, `documento de ${tam} bytes`);
    let [ev] = await eventos();
    assert.equal(ev.repeticiones, 201);
    assert.equal(ev.estado, "abierto");
    assert.equal(ev.episodios.length, 201);
    ev.episodios.forEach((e, i) => {
      if (i < 3 || i >= 198) assert.equal(e.evidencia.clientes.length, 43, `episodio ${i}`);
      else assert.deepEqual(Object.keys(e).sort(), ["clase", "finTs", "inicioTs"], `episodio ${i}`);
    });
    // Abrir, 200 cierres y el único aviso de reapertura.
    assert.equal(ctx.alarmas().length, 202);
    const fin = await recuperar(ctx, "A1", t);
    [ev] = await eventos();
    assert.equal(ev.estado, "cerrado");
    assert.equal(ev.finTs, fin);
    assert.equal(ev.episodios.at(-1).finTs, fin);
    assert.equal(ev.episodios.at(-1).evidencia.clientes[0].volvioS, null);
    await ctx.motor.esperarTareas();
  });

  it("una banda tardia no le devuelve evidencia a un episodio ya recortado", async () => {
    let soltar;
    const compuerta = new Promise((r) => { soltar = r; });
    const leerMetricasFranja = async (...a) => { await compuerta; return E.leerMetricasFranja(...a); };
    const ctx = nuevo({ over: { leerMetricasFranja } });
    let t = await caer(ctx, "A1") + S;
    for (let i = 0; i < 8; i++) {
      t = await recuperar(ctx, "A1", t) + S;
      await ronda(ctx, t, [apM("A1", 5)]);
      t += S;
    }
    soltar();
    await ctx.motor.esperarTareas();
    const [ev] = await eventos();
    assert.equal(ev.episodios.length, 9);
    ev.episodios.forEach((e, i) => {
      if (i < 3 || i >= 6) assert.ok(e.evidencia.valores.every((v) => v.banda), `episodio ${i}`);
      else assert.deepEqual(Object.keys(e).sort(), ["clase", "finTs", "inicioTs"], `episodio ${i}`);
    });
  });

  it("ronda_bloqueada: el turno salteado no es ceguera, no corre en paralelo ni guarda estado", async () => {
    let soltar, entro;
    const compuerta = new Promise((r) => { soltar = r; });
    const adentro = new Promise((r) => { entro = r; });
    let bloquear = false, estados = 0;
    const crearEvento = async (d) => { if (bloquear) { entro(); await compuerta; } return E.crearEvento(d); };
    const guardarEstadoMotor = async (d) => { estados++; return E.guardarEstadoMotor(d); };
    const ctx = nuevo({ over: { crearEvento, guardarEstadoMotor } });
    const t = await estable(ctx, "A1", T0);
    const rondasAntes = ctx.rondas().length;
    const estadosAntes = estados;
    bloquear = true;
    const enCurso = ronda(ctx, t, [apM("A1", 5)]);
    await adentro;
    await ctx.motor.procesarRonda({ ts: t + S, hueco: true, salteada: true, error: "La ronda anterior sigue en curso", aps: [], sms: [], transiciones: [] });
    await ctx.motor.procesarRonda({ ts: t + S, hueco: false, error: null, aps: [apM("A1", 5)], sms: [], transiciones: [] });
    assert.equal(ctx.rondas().length, rondasAntes, "nada publicado mientras la ronda sigue");
    assert.equal(estados, estadosAntes, "nada guardado mientras la ronda sigue");
    soltar();
    await enCurso;
    assert.equal(ctx.rondas().length, rondasAntes + 1);
    assert.equal(ctx.rondas().at(-1).ceguera, false);
    assert.equal(ctx.rondas().at(-1).ts, t);
    assert.equal(estados, estadosAntes + 1);
    assert.equal((await eventos()).length, 1);
    // Libre otra vez: un salteado suelto tampoco es ceguera ni publica.
    await ctx.motor.procesarRonda({ ts: t + 2 * S, hueco: true, salteada: true, error: "x", aps: [], sms: [], transiciones: [] });
    assert.equal(ctx.rondas().length, rondasAntes + 1);
    await ronda(ctx, t + 3 * S, [apM("A1", 5)]);
    assert.equal(ctx.rondas().at(-1).ts, t + 3 * S, "sigue procesando");
    await ctx.motor.esperarTareas();
  });

  it("prolongado: una reapertura no lo marca; cuenta la racha actual y se limpia al volver", async () => {
    const ctx = nuevo();
    const t0 = await estable(ctx, "A1", T0);
    const fuera = [apM("A1", 0, { enLinea: false })];
    await ronda(ctx, t0, fuera);
    await ronda(ctx, t0 + S, fuera);
    let t = t0 + DIA - 20 * MIN;
    await ronda(ctx, t, fuera);
    t = await recuperar(ctx, "A1", t + S);
    assert.equal((await eventos())[0].estado, "cerrado");
    // Recae pasadas las 24 h del inicio original: la racha actual recién empieza.
    const re = t0 + DIA + MIN;
    await ronda(ctx, re, fuera);
    await ronda(ctx, re + S, fuera);
    let [ev] = await eventos();
    assert.equal(ev.estado, "abierto");
    assert.equal(ev.repeticiones, 2);
    assert.equal(ev.sinContactoProlongado, false);
    await ronda(ctx, re + DIA - S, fuera);
    assert.equal((await eventos())[0].sinContactoProlongado, false);
    await ronda(ctx, re + DIA, fuera);
    assert.equal((await eventos())[0].sinContactoProlongado, true);
    // Vuelve: se limpia aunque el evento siga abierto con pocos clientes.
    await ronda(ctx, re + DIA + S, [apM("A1", 5)]);
    [ev] = await eventos();
    assert.equal(ev.estado, "abierto");
    assert.equal(ev.sinContactoProlongado, false);
    await ctx.motor.esperarTareas();
  });

  it("prolongado: la racha sobrevive a un reinicio", async () => {
    const ctx = nuevo();
    const t0 = await estable(ctx, "A1", T0);
    const fuera = [apM("A1", 0, { enLinea: false })];
    await ronda(ctx, t0, fuera);
    await ronda(ctx, t0 + S, fuera);
    await ctx.motor.esperarTareas();
    const ctx2 = nuevo();
    await ctx2.motor.reconstruir();
    await ronda(ctx2, t0 + DIA, fuera);
    assert.equal((await eventos())[0].sinContactoProlongado, true);
  });

  it("arranque: si leer el estado falla reintenta; si sigue fallando rechaza sin escribir", async () => {
    const ctx0 = nuevo();
    await estable(ctx0, "A1", T0);
    const bueno = await db().collection("estado_motor").findOne({});
    let n = 0, escrituras = 0;
    const guardarEstadoMotor = async (d) => { escrituras++; return E.guardarEstadoMotor(d); };
    const ctx1 = nuevo({ over: { guardarEstadoMotor, leerEstadoMotor: async () => { if (++n < 3) throw new Error("mongo"); return E.leerEstadoMotor(); } } });
    await ctx1.motor.reconstruir();
    assert.equal(n, 3);
    await ronda(ctx1, bueno.ts + S, [apM("A1", 20)]);
    assert.deepEqual(await eventos(), []);

    const antes = await db().collection("estado_motor").findOne({});
    n = 0; escrituras = 0;
    const ctx2 = nuevo({ over: { guardarEstadoMotor, leerEstadoMotor: async () => { n++; throw new Error("mongo"); } } });
    await assert.rejects(ctx2.motor.reconstruir(), /mongo/);
    assert.ok(n >= 2);
    assert.equal(escrituras, 0);
    assert.deepEqual(await db().collection("estado_motor").findOne({}), antes);

    // Un fallo al leer las muestras a reproducir tampoco sigue con estado a medias.
    const ctx3 = nuevo({ over: { guardarEstadoMotor, leerEstadosDesde: async () => { throw new Error("mongo muestras"); } } });
    await assert.rejects(ctx3.motor.reconstruir(), /mongo muestras/);
    assert.equal(escrituras, 0);

    // Documento ausente: arranque sin estado, sin error.
    await db().collection("estado_motor").deleteMany({});
    await assert.doesNotReject(nuevo().motor.reconstruir());
  });

  it("reproducir un cierre ya escrito deja pendiente la confirmacion", async () => {
    let romper = false;
    const guardarEstadoMotor = async (d) => { if (romper) throw new Error("caida"); return E.guardarEstadoMotor(d); };
    const ctx = nuevo({ over: { guardarEstadoMotor } });
    await R.guardarMetricasNuevas([metrica("A1", T0 - MIN, {}, 43)], new Map());
    const tsCaida = await caer(ctx, "A1");
    romper = true;
    const fin = await recuperar(ctx, "A1", tsCaida + S);
    await ctx.motor.esperarTareas();
    assert.equal((await eventos())[0].estado, "cerrado");
    const ctx2 = nuevo();
    await ctx2.motor.reconstruir();
    const lst = fin + 1000;
    await R.guardarMetricasNuevas([metrica("A1", lst, {}, 15)], new Map());
    await ronda(ctx2, fin + S, [apM("A1", 20, { lstUpd: lst })]);
    const [ev] = await eventos();
    assert.equal(ev.confirmada, true);
    assert.deepEqual(ev.motivosConfirmacion, ["nosta_bajo"]);
    await ctx2.motor.esperarTareas();
  });

  it("publica_cambios: ronda con delta y alarma con AlarmaResumen", async () => {
    await R.guardarIdentidades([identidad("A2")]);
    const ctx = nuevo();
    const dos = (c1, o1 = {}) => [apM("A1", c1, o1), apM("A2", 7)];
    await ronda(ctx, T0, dos(20));
    let r = ctx.rondas().at(-1);
    assert.deepEqual(r, {
      ts: T0, hueco: false, ceguera: false,
      resumen: { aps: 2, apsEnLinea: 2, apsSinContacto: 0, clientes: 27 },
      deltaGrilla: [{ mac: "A1", valor: 20, estado: "normal" }, { mac: "A2", valor: 7, estado: "normal" }],
    });
    await ronda(ctx, T0 + S, dos(20));
    assert.deepEqual(ctx.rondas().at(-1).deltaGrilla, [], "sin cambios no hay delta");
    for (let i = 2; i < 6; i++) await ronda(ctx, T0 + i * S, dos(20));
    const ts = T0 + 6 * S;
    await ronda(ctx, ts, dos(5));
    r = ctx.rondas().at(-1);
    assert.deepEqual(r.deltaGrilla, [{ mac: "A1", valor: 5, estado: "evento" }]);
    assert.deepEqual(ctx.alarmas(), [{
      id: `A1|${ts}`, alcance: "ap", clave: "A1", estado: "abierto", inicioTs: ts,
      cantidadAps: 1, clase: "clientes_en_linea", repeticiones: 1, nombreAp: "AP A1",
    }]);
    let fin = ts + S;
    for (let i = 0; i < 4; i++, fin += S) await ronda(ctx, fin, dos(20));
    const a = ctx.alarmas().at(-1);
    assert.equal(a.estado, "cerrado");
    assert.equal(a.finTs, fin - S);
    assert.equal((await eventos())[0].cierre, "recuperado");
    await ctx.motor.esperarTareas();
  });

  it("AP sin contacto en la grilla", async () => {
    const ctx = nuevo();
    await ronda(ctx, T0, [apM("A1", 20, { enLinea: false })]);
    assert.deepEqual(ctx.rondas().at(-1).deltaGrilla, [{ mac: "A1", valor: 20, estado: "sin_contacto" }]);
    assert.equal(ctx.rondas().at(-1).resumen.apsSinContacto, 1);
  });

  it("un error de la ronda se registra y no se propaga", async () => {
    const errores = [];
    const logger = { ...mudo, error: (o) => errores.push(o), warn: (o) => errores.push(o) };
    const ctx = nuevo({ logger, publicar: () => { throw new Error("socket"); }, over: { crearEvento: async () => { throw new Error("mongo"); } } });
    await caer(ctx, "A1");
    assert.deepEqual(await eventos(), []);
    assert.ok(errores.length >= 1);
    await assert.doesNotReject(ctx.motor.procesarRonda(null));
    await assert.doesNotReject(ctx.motor.procesarRonda({ ts: T0 + DIA, aps: [null, { mac: "A1" }] }));
  });

  it("una escritura fallida no pierde el cambio: se reintenta en la ronda siguiente", async () => {
    let fallar = true;
    const crearEvento = async (d) => { if (fallar) throw new Error("mongo"); return E.crearEvento(d); };
    const ctx = nuevo({ over: { crearEvento } });
    const t = await caer(ctx, "A1");
    assert.deepEqual(await eventos(), []);
    fallar = false;
    await ronda(ctx, t + S, [apM("A1", 5)]);
    const evs = await eventos();
    assert.equal(evs.length, 1);
    assert.equal(evs[0]._id, `A1|${t + S}`);
    await ctx.motor.esperarTareas();
  });

  it("escribir el estado: cada ronda con cambios y al menos cada 5 minutos", async () => {
    let n = 0;
    const guardarEstadoMotor = async (d) => { n++; return E.guardarEstadoMotor(d); };
    const ctx = nuevo({ over: { guardarEstadoMotor } });
    await estable(ctx, "A1", T0, 10);
    assert.equal(n, 1, "la primera y nada más: sin cambios y dentro de 5 min");
    await ronda(ctx, T0 + 10 * S, [apM("A1", 20)]);
    assert.equal(n, 2, "a los 5 min");
    await ronda(ctx, T0 + 11 * S, [apM("A1", 5)]);
    assert.equal(n, 3, "con cambio");
    await ctx.motor.esperarTareas();
  });

  describe("cierre del operador: olvidarEvento", () => {
    const estadoGuardado = () => db().collection("estado_motor").findOne({ _id: "motor" });

    it("el detector suelta el evento en la ronda siguiente y el agrupador lo da por cerrado", async () => {
      const ctx = nuevo();
      const t = await caer(ctx, "A1");
      const id = `A1|${t}`;
      assert.deepEqual((await estadoGuardado()).agrupador.abiertos, [id]);
      await db().collection("eventos").updateOne({ _id: id }, { $set: { estado: "cerrado", cierre: "operador", finTs: t + S, "episodios.0.finTs": t + S } });
      ctx.motor.olvidarEvento("A1", id);
      await ronda(ctx, t + S, [apM("A1", 5)]);
      const g = await estadoGuardado();
      assert.equal(g.detectores.A1.evento, null);
      assert.deepEqual(g.agrupador.abiertos, []);
      for (let i = 2; i < 8; i++) await ronda(ctx, t + i * S, [apM("A1", 5)]);
      const evs = await eventos();
      assert.equal(evs.length, 1, "no abre otro evento por la misma caída");
      assert.equal(evs[0].estado, "cerrado");
      assert.equal(evs[0].cierre, "operador");
      assert.equal(ctx.alarmas().length, 1, "solo la alarma de la apertura");
      await ctx.motor.esperarTareas();
    });

    it("un id que no es el del evento abierto no suelta nada", async () => {
      const ctx = nuevo();
      const t = await caer(ctx, "A1");
      ctx.motor.olvidarEvento("A1", `A1|${t - S}`);
      await ronda(ctx, t + S, [apM("A1", 5)]);
      assert.notEqual((await estadoGuardado()).detectores.A1.evento, null);
      await ctx.motor.esperarTareas();
    });
  });

  describe("C1: alarmas enterradas", () => {
    const CUATRO = ["A1", "A2", "A3", "A4"];
    const vuelta = (ctx) => (ts, o = {}) => ronda(ctx, ts, CUATRO.map((m) => (o[m] === false ? apM(m, 0, { enLinea: false }) : apM(m, o[m] ?? 20))));
    beforeEach(async () => { await R.guardarIdentidades(CUATRO.map((m) => identidad(m))); });

    it("ap_muerto_una_semana_despues_una_caida_nueva_avisa", async () => {
      const ctx = nuevo();
      const todos = vuelta(ctx);
      let t = T0;
      for (let i = 0; i < 6; i++, t += S) await todos(t);
      const muertos = { A1: false, A2: false, A3: false };
      for (let i = 0; i < 2; i++, t += S) await todos(t, muertos);
      assert.equal((await incidentes()).length, 1);
      for (let i = 0; i < 4; i++, t += S) await todos(t, { A1: false }); // A2 y A3 vuelven, A1 no
      assert.equal((await incidentes())[0].estado, "abierto");
      t += DIA; // un día después A1 sigue sin contacto: pasa a sin contacto prolongado
      await todos(t, { A1: false });
      t += 16 * MIN;
      await todos(t, { A1: false });
      t += 16 * MIN;
      await todos(t, { A1: false });
      const [inc] = await incidentes();
      assert.equal(inc.estado, "cerrado", "el AP muerto no retiene el incidente");
      const [delMuerto] = (await eventos()).filter((e) => e.mac === "A1");
      assert.equal(delMuerto.estado, "abierto");
      assert.equal(delMuerto.sinContactoProlongado, true);

      t += 7 * DIA;
      for (let i = 0; i < 6; i++, t += S) await todos(t, { A1: false });
      const antes = ctx.alarmas().length;
      await todos(t, { A1: false, A4: 5 });
      const nuevas = ctx.alarmas().slice(antes);
      assert.equal(nuevas.length, 1, "una alarma propia");
      assert.equal(nuevas[0].alcance, "ap");
      assert.equal(nuevas[0].clave, "A4");
      assert.equal(nuevas[0].estado, "abierto");
    });

    it("suma_de_un_evento_nuevo_a_un_incidente_reconocido_lo_reabre_y_avisa", async () => {
      const ctx = nuevo();
      const todos = vuelta(ctx);
      let t = T0;
      for (let i = 0; i < 6; i++, t += S) await todos(t);
      const muertos = { A1: false, A2: false, A3: false };
      for (let i = 0; i < 2; i++, t += S) await todos(t, muertos);
      const [inc] = await incidentes();
      await L.reconocerIncidenteAbierto(inc._id);
      const antes = ctx.alarmas().length;
      await todos(t, { ...muertos, A4: 5 });
      const nuevas = ctx.alarmas().slice(antes).filter((a) => a.id === inc._id);
      assert.equal(nuevas.length, 1, "avisa una vez");
      assert.equal(nuevas[0].estado, "abierto");
      assert.equal(nuevas[0].cantidadAps, 4);
      assert.equal((await incidentes())[0].estado, "abierto");
      assert.equal((await incidentes())[0].repeticiones, 1, "un AP nuevo no es una repetición");
    });

    it("suma_no_pisa_un_cierre", async () => {
      await db().collection("incidentes").insertOne({ _id: "torre|T1|1", estado: "cerrado", eventoIds: [] });
      await E.sumarAIncidente("torre|T1|1", ["x|1"]);
      assert.equal((await incidentes())[0].estado, "cerrado");
    });

    it("sin_estado_guardado_un_prolongado_de_la_base_no_retiene_su_incidente", async () => {
      await db().collection("eventos").insertOne({ _id: `A1|${T0}`, mac: "A1", torre: "T1", clase: "ap_sin_contacto", estado: "abierto", inicioTs: T0, sinContactoProlongado: true, repeticiones: 1, episodios: [] });
      await db().collection("incidentes").insertOne({ _id: "torre|T1|1", alcance: "torre", clave: "T1", estado: "abierto", inicioTs: T0, eventoIds: [`A1|${T0}`], repeticiones: 1 });
      const ctx = nuevo();
      await ctx.motor.reconstruir();
      const todos = vuelta(ctx);
      await todos(T0 + DIA, { A1: false });
      await todos(T0 + DIA + 16 * MIN, { A1: false });
      assert.equal((await incidentes())[0].estado, "cerrado");
    });
  });

  describe("C3: inicio incierto", () => {
    const SEIS = ["A1", "A2", "A3", "A4", "A5", "A6"];
    beforeEach(async () => { await R.guardarIdentidades(SEIS.map((m) => identidad(m))); });
    const hace2h = T0 - 2 * 3600000;

    it("primer_contacto: alarma por AP, sin incidente, con inicio del dnTime y marca de incierto", async () => {
      const ctx = nuevo();
      const lista = (ts) => SEIS.map((m, i) => (i < 2 ? apM(m, 0, { enLinea: false, dnTime: hace2h }) : apM(m, 20)));
      await ronda(ctx, T0, lista(T0));
      await ronda(ctx, T0 + S, lista(T0 + S));
      assert.equal((await incidentes()).length, 0, "dos ya caídos en la torre no alcanzan para el incidente rotulado");
      const evs = await eventos();
      assert.equal(evs.length, 2);
      for (const e of evs) {
        assert.equal(e.inicioIncierto, true);
        assert.equal(e.inicioTs, hace2h);
        assert.equal(e._id, `${e.mac}|${T0}`, "el id no cambia");
        assert.equal(e.fecha.getTime(), T0, "el TTL cuenta desde que se lo vio, no desde un dnTime que puede ser muy viejo");
        assert.equal(e.episodios[0].evidencia.parcial, true, "los clientes que cayeron antes del primer contacto no se conocen");
      }
      assert.equal(ctx.alarmas().filter((a) => a.alcance === "ap" && a.estado === "abierto" && a.inicioIncierto === true).length, 2);
      const ahora = await E.leerEventosAbiertos();
      assert.ok(ahora.every((e) => e.inicioIncierto === true));
    });

    it("la_evidencia_conserva_la_metrica_con_lstUpd_igual_al_dnTime", async () => {
      const ctx = nuevo();
      await R.guardarMetricasNuevas([metrica("A1", hace2h, { dropCount: 0 }, 32)], new Map());
      const ap = apM("A1", 0, { enLinea: false, dnTime: hace2h, lstUpd: hace2h });
      await ronda(ctx, T0, [ap, ...SEIS.slice(1).map((m) => apM(m, 20))]);
      await ronda(ctx, T0 + S, [ap, ...SEIS.slice(1).map((m) => apM(m, 20))]);
      const [e] = await eventos();
      assert.equal(e.episodios[0].evidencia.valores.find((v) => v.campo === "nosta").ultimo, 32);
    });

    it("se_une_si_la_torre_abre_incidente_y_este_arranca_en_la_caida_vista", async () => {
      const ctx = nuevo();
      let t = T0;
      const tCaida = t + 6 * S;
      const lista = (caen) => SEIS.map((m, i) => (i < 2 ? apM(m, 0, { enLinea: false, dnTime: hace2h }) : caen ? apM(m, 0, { enLinea: false, dnTime: tCaida - 5000 }) : apM(m, 20)));
      for (let i = 0; i < 6; i++, t += S) await ronda(ctx, t, lista(false));
      for (let i = 0; i < 2; i++, t += S) await ronda(ctx, t, lista(true));
      const [inc] = await incidentes();
      assert.equal(inc.eventoIds.length, 6, "los dos inciertos ya abiertos más los cuatro nuevos");
      assert.equal(inc.inicioTs, tCaida - 5000, "el inicio del incidente no es el dnTime del AP que ya estaba caído");
      assert.ok((await eventos()).every((e) => e.incidenteId === inc._id));
      const retiradas = ctx.alarmas().filter((a) => a.retirada === true);
      assert.equal(retiradas.length, 2, "las alarmas individuales de los inciertos se retiran");
    });

    it("estado_guardado_y_arranque_conservan_los_inciertos", async () => {
      const dn = hace2h;
      await db().collection("eventos").insertOne({ _id: `A1|${T0}`, mac: "A1", torre: "T1", clase: "ap_sin_contacto", estado: "abierto", inicioTs: dn, inicioIncierto: true, repeticiones: 1, episodios: [] });
      const ctx = nuevo();
      await ctx.motor.reconstruir();
      let t = T0 + S;
      const lista = (caen) => SEIS.map((m, i) => (i === 0 ? apM(m, 0, { enLinea: false }) : caen && i < 4 ? apM(m, 0, { enLinea: false }) : apM(m, 20)));
      for (let i = 0; i < 6; i++, t += S) await ronda(ctx, t, lista(false));
      for (let i = 0; i < 2; i++, t += S) await ronda(ctx, t, lista(true));
      const [inc] = await incidentes();
      assert.ok(inc.eventoIds.includes(`A1|${T0}`));
    });

    it("una_ronda_reproducida_tras_reiniciar_conserva_el_dnTime", async () => {
      const ctx = nuevo();
      const ap = apM("A1", 0, { enLinea: false, dnTime: hace2h });
      const resto = SEIS.slice(1).map((m) => apM(m, 20));
      await ronda(ctx, T0, [ap, ...resto]);
      const ctx2 = nuevo();
      await db().collection("estado_motor").deleteMany({});
      await E.guardarEstadoMotor({ ts: T0 - S, detectores: {}, agrupador: { pendientes: [], abiertos: [], prolongados: [], inciertos: [], torres: {}, red: null } });
      await R.guardarEstados(T0 + S, [ap, ...resto]);
      await ctx2.motor.reconstruir();
      const [e] = await eventos();
      assert.equal(e.inicioTs, hace2h);
    });
  });

  describe("I3: la confirmación mira la primera métrica tras volver", () => {
    it("serie_real: vuelve_en_la_ronda_7_con_nosta_4_y_dropCount_141_y_cierra_despues", async () => {
      // Valores de 02:59:E2:1D:E0:0C en la grabación de Yrigoyen: sin contacto, vuelve 19 s antes de la ronda 7 y su métrica
      // llega 8 s antes de esa ronda. El cierre es 3 rondas después; más tarde el AP recupera clientes registrados.
      const ctx = nuevo();
      const t0 = T0;
      const dnCaida = t0 - 14519000;
      await R.guardarMetricasNuevas([metrica("A1", dnCaida, { dropCount: 0 }, 32)], new Map());
      const caido = apM("A1", 0, { enLinea: false, dnTime: dnCaida, lstUpd: dnCaida });
      for (let i = 0; i < 7; i++) await ronda(ctx, t0 + i * S, [caido]);
      const t7 = t0 + 7 * S;
      const lst7 = t7 - 8000;
      await R.guardarMetricasNuevas([metrica("A1", lst7, { dropCount: 141 }, 4)], new Map());
      const vuelto = (i, c) => apM("A1", c, { dnTime: t7 - 19000, lstUpd: lst7, nosta: 4 });
      for (let i = 0; i < 4; i++) await ronda(ctx, t7 + i * S, [vuelto(i, 10)]);
      let [ev] = await eventos();
      assert.equal(ev.estado, "cerrado");
      assert.equal(ev.confirmada, true, "ya está la métrica de la vuelta: no espera una posterior al cierre");
      assert.deepEqual(ev.motivosConfirmacion, ["nosta_bajo", "dropcount"]);
      const post = ev.episodios[0].evidencia.posterior;
      assert.equal(post.lstUpd, lst7);
      assert.equal(post.nosta, 4);
      assert.equal(post.metricas.dropCount, 141);
      // Una métrica posterior, ya recuperado, no cambia lo confirmado.
      const lst2 = t7 + 300000;
      await R.guardarMetricasNuevas([metrica("A1", lst2, { dropCount: 141 }, 30)], new Map());
      await ronda(ctx, t7 + 10 * S, [apM("A1", 30, { lstUpd: lst2 })]);
      [ev] = await eventos();
      assert.equal(ev.episodios[0].evidencia.posterior.lstUpd, lst7);
      await ctx.motor.esperarTareas();
    });

    it("la_marca_de_cnMaestro_con_lstUpd_igual_a_la_vuelta_no_es_la_metrica_posterior", async () => {
      // Como 3B:19 en la grabación: al volver, lstUpd = dnTime con los valores viejos; la real llega 3 s después de la ronda 7.
      const ctx = nuevo();
      const t0 = T0;
      await R.guardarMetricasNuevas([metrica("A1", t0 - 60000, { dropCount: 0 }, 31)], new Map());
      const caido = apM("A1", 0, { enLinea: false, dnTime: t0 - 60000, lstUpd: t0 - 60000 });
      for (let i = 0; i < 7; i++) await ronda(ctx, t0 + i * S, [caido]);
      const t7 = t0 + 7 * S;
      const marca = t7 - 6000;
      await R.guardarMetricasNuevas([metrica("A1", marca, { dropCount: 0 }, 31)], new Map());
      await ronda(ctx, t7, [apM("A1", 10, { dnTime: marca, lstUpd: marca })]);
      const real = t7 + 3000;
      await R.guardarMetricasNuevas([metrica("A1", real, { dropCount: 113 }, 9)], new Map());
      for (let i = 1; i < 4; i++) await ronda(ctx, t7 + i * S, [apM("A1", 10, { dnTime: marca, lstUpd: real })]);
      const [ev] = await eventos();
      assert.equal(ev.episodios[0].evidencia.posterior.lstUpd, real);
      assert.equal(ev.confirmada, true);
      await ctx.motor.esperarTareas();
    });

    it("sin_dnTime_usa_la_primera_muestra_en_linea", async () => {
      const ctx = nuevo();
      const t0 = T0;
      await R.guardarMetricasNuevas([metrica("A1", t0 - 60000, { dropCount: 0 }, 31)], new Map());
      const caido = apM("A1", 0, { enLinea: false, lstUpd: t0 - 60000 });
      for (let i = 0; i < 3; i++) await ronda(ctx, t0 + i * S, [caido]);
      const t3 = t0 + 3 * S;
      const antes = t3 - 5000, despues = t3 + 5000;
      await R.guardarMetricasNuevas([metrica("A1", antes, { dropCount: 0 }, 31), metrica("A1", despues, { dropCount: 80 }, 9)], new Map());
      for (let i = 0; i < 4; i++) await ronda(ctx, t3 + i * S, [apM("A1", 10, { lstUpd: despues })]);
      const [ev] = await eventos();
      assert.equal(ev.episodios[0].evidencia.posterior.lstUpd, despues);
      await ctx.motor.esperarTareas();
    });

    it("confirmacion_pendiente_guarda_desde_cuando_mira_y_sobrevive_al_reinicio", async () => {
      const ctx = nuevo();
      const t0 = T0;
      const caido = apM("A1", 0, { enLinea: false, lstUpd: t0 - 60000 });
      for (let i = 0; i < 3; i++) await ronda(ctx, t0 + i * S, [caido]);
      const t3 = t0 + 3 * S;
      for (let i = 0; i < 4; i++) await ronda(ctx, t3 + i * S, [apM("A1", 10, { lstUpd: t0 - 60000 })]);
      const g = await E.leerEstadoMotor();
      assert.equal(g.confirmaciones[0].desdeTs, t3);
      assert.equal(g.confirmaciones[0].finTs, t3 + 3 * S);
      await ctx.motor.esperarTareas();
    });

    it("una_caida_con_el_ap_en_linea_sigue_mirando_despues_del_cierre", async () => {
      const ctx = nuevo();
      const t = await caer(ctx, "A1");
      const fin = await recuperar(ctx, "A1", t + S);
      const g = await E.leerEstadoMotor();
      assert.equal(g.confirmaciones[0].desdeTs, fin);
      await ctx.motor.esperarTareas();
    });
  });

  describe("I7: cerrar un AP que sigue caído", () => {
    const sinContacto = () => apM("A1", 0, { enLinea: false });
    const conEvento = async (ctx) => {
      const t = await caer(ctx, "A1");
      await ronda(ctx, t + S, [sinContacto()]);
      await ronda(ctx, t + 2 * S, [sinContacto()]);
      const id = `A1|${t}`;
      await L.cerrarEventoOperador(id, t + 2 * S);
      ctx.motor.olvidarEvento("A1", id);
      return { t, id };
    };

    it("no_abre_otro_evento_mientras_siga_sin_contacto", async () => {
      const ctx = nuevo();
      const { t } = await conEvento(ctx);
      for (let i = 3; i < 15; i++) await ronda(ctx, t + i * S, [sinContacto()]);
      const evs = await eventos();
      assert.equal(evs.length, 1);
      assert.equal(evs[0].cierre, "operador");
      assert.equal(ctx.alarmas().filter((a) => a.estado === "abierto").length, 1, "solo la apertura original");
      await ctx.motor.esperarTareas();
    });

    it("sobrevive_a_un_reinicio", async () => {
      const ctx = nuevo();
      const { t } = await conEvento(ctx);
      await ronda(ctx, t + 3 * S, [sinContacto()]); // aplica el olvido y guarda el estado
      assert.equal((await E.leerEstadoMotor()).detectores.A1.cerradoOperador, true);
      const ctx2 = nuevo();
      await ctx2.motor.reconstruir();
      for (let i = 4; i < 10; i++) await ronda(ctx2, t + i * S, [sinContacto()]);
      assert.equal((await eventos()).length, 1);
      await ctx.motor.esperarTareas();
    });

    it("visto_en_linea_vuelve_a_avisar_y_la_racha_empieza_de_cero", async () => {
      const ctx = nuevo();
      const { t } = await conEvento(ctx);
      let ts = t + DIA + S; // más de un día sin contacto antes de volver
      await ronda(ctx, t + 3 * S, [sinContacto()]);
      await ronda(ctx, ts, [sinContacto()]);
      assert.equal((await E.leerEstadoMotor()).rachas?.A1, undefined, "cerrado por el operador no acumula racha");
      ts += S;
      await ronda(ctx, ts, [apM("A1", 20)]);
      ts += S;
      await ronda(ctx, ts, [sinContacto()]);
      ts += S;
      await ronda(ctx, ts, [sinContacto()]);
      const evs = (await eventos()).sort((a, b) => a.inicioTs - b.inicioTs);
      assert.equal(evs.length, 2, "un evento nuevo");
      assert.equal(evs[1].estado, "abierto");
      assert.equal(evs[1].sinContactoProlongado, false, "no hereda la racha");
      await ctx.motor.esperarTareas();
    });

    it("no_cuenta_como_caida_nueva_para_la_duda_de_cnmaestro", async () => {
      const ctx = nuevo();
      const { t } = await conEvento(ctx);
      await ronda(ctx, t + 3 * S, [sinContacto()]);
      const st = (await E.leerEstadoMotor()).detectores.A1;
      assert.ok(st.falsas > 0, "las muestras sin contacto se siguen contando: estabaEnLinea da falso");
      await ctx.motor.esperarTareas();
    });
  });

  describe("M4: cierre con referencia null", () => {
    it("guarda_los_clientes_al_cerrar_y_sigue_cerrando_con_pocos", async () => {
      const ctx = nuevo();
      const t0 = T0;
      const caido = apM("A1", 0, { enLinea: false });
      for (let i = 0; i < 3; i++) await ronda(ctx, t0 + i * S, [caido]);
      for (let i = 3; i < 7; i++) await ronda(ctx, t0 + i * S, [apM("A1", 2)]);
      const [ev] = await eventos();
      assert.equal(ev.estado, "cerrado");
      assert.equal(ev.referencia, null);
      assert.equal(ev.cierre, "recuperado");
      assert.equal(ev.clientesAlCierre, 2);
      await ctx.motor.esperarTareas();
    });
  });

  describe("I1: clientes afectados al cerrar", () => {
    it("agrega_los_sm_que_cayeron_despues_de_abrir_aunque_no_tengan_metricas_en_el_anillo", async () => {
      const ctx = nuevo();
      const t0 = T0 + 6 * S;
      await R.guardarTransiciones([{ ts: t0, smMac: "S1", apMac: "A1", de: true, a: false, motivo: "x", dnTime: null }]);
      const t = await caer(ctx, "A1");
      assert.equal(t, t0);
      let [ev] = await eventos();
      assert.deepEqual(ev.episodios[0].evidencia.clientes.map((c) => c.mac), ["S1"]);
      // Después de abrir caen dos más, uno de ellos vuelve; también uno de hace 4 min que la apertura sí vio no se repite.
      await R.guardarTransiciones([
        { ts: t + S, smMac: "S2", apMac: "A1", de: true, a: false, motivo: "y", dnTime: null },
        { ts: t + S, smMac: "S3", apMac: "A1", de: true, a: false, motivo: null, dnTime: null },
        { ts: t + 2 * S, smMac: "S2", apMac: "A1", de: false, a: true, motivo: null, dnTime: null },
      ]);
      await ronda(ctx, t + S, [apM("A1", 5)]);
      const fin = await recuperar(ctx, "A1", t + 2 * S);
      [ev] = await eventos();
      assert.equal(ev.estado, "cerrado");
      assert.equal(ev.finTs, fin);
      const ep = ev.episodios[0].evidencia;
      assert.deepEqual(ep.clientes.map((c) => c.mac), ["S1", "S2", "S3"]);
      const c2 = ep.clientes.find((c) => c.mac === "S2");
      assert.equal(c2.motivoCaida, "y");
      assert.deepEqual(c2.ultimas, [], "sin métricas en el anillo igual aparece");
      assert.equal(c2.volvioS, 60);
      assert.equal(ep.clientes.find((c) => c.mac === "S3").volvioS, null);
      assert.equal(ep.parcial, false);
      await ctx.motor.esperarTareas();
    });

    it("una_vuelta_anterior_a_la_caida_del_sm_no_cuenta", async () => {
      const ctx = nuevo();
      const t = await caer(ctx, "A1");
      await R.guardarTransiciones([
        { ts: t + 10000, smMac: "S9", apMac: "A1", de: false, a: true, motivo: null, dnTime: null },
        { ts: t + 20000, smMac: "S9", apMac: "A1", de: true, a: false, motivo: null, dnTime: null },
      ]);
      await recuperar(ctx, "A1", t + S);
      const [ev] = await eventos();
      assert.equal(ev.episodios[0].evidencia.clientes.find((c) => c.mac === "S9").volvioS, null);
      await ctx.motor.esperarTareas();
    });

    it("un_evento_incierto_queda_parcial_al_cerrar", async () => {
      const ctx = nuevo();
      const caido = apM("A1", 0, { enLinea: false });
      await ronda(ctx, T0, [caido]);
      await ronda(ctx, T0 + S, [caido]);
      await R.guardarTransiciones([{ ts: T0 + S, smMac: "S1", apMac: "A1", de: true, a: false, motivo: null, dnTime: null }]);
      for (let i = 2; i < 6; i++) await ronda(ctx, T0 + i * S, [apM("A1", 10)]);
      const [ev] = await eventos();
      assert.equal(ev.estado, "cerrado");
      assert.equal(ev.episodios[0].evidencia.clientes.length, 1);
      assert.equal(ev.episodios[0].evidencia.parcial, true);
      await ctx.motor.esperarTareas();
    });
  });

  describe("I8: una excepción al reproducir no traba el arranque", () => {
    it("cada_ronda_reproducida_que_falla_se_registra_y_el_arranque_sigue", async () => {
      const ctx0 = nuevo();
      const t = await estable(ctx0, "A1", T0);
      await R.guardarEstados(t, [apM("A1", 20)]);
      await R.guardarEstados(t + S, [apM("A1", 20)]);
      // Un estado guardado que hace fallar al agrupador en todas las rondas, siempre igual: reiniciar no lo arregla.
      await db().collection("estado_motor").updateOne({ _id: "motor" }, { $set: { "agrupador.pendientes": null } });
      const errores = [];
      const logger = { info() {}, warn() {}, debug() {}, error: (o, m) => errores.push([o, m]) };
      const ctx = nuevo({ logger });
      await ctx.motor.reconstruir();
      const deRonda = errores.filter(([, m]) => /reproducir/.test(m));
      const guardado = await E.leerEstadoMotor();
      const esperadas = [];
      for (let ts = guardado.ts + S; ts <= t + S; ts += S) esperadas.push(ts);
      assert.deepEqual(deRonda.map(([o]) => o.ts), esperadas, "una por cada ronda posterior al estado guardado, hasta la última");
      await ctx.motor.esperarTareas();
    });
  });

  describe("I4: procesarRonda informa la salud", () => {
    it("devuelve_ceguera_con_lista_corta_y_normal_con_lista_completa", async () => {
      const macs = ["A1", "A2", "A3", "A4"];
      await R.guardarIdentidades(macs.map((m) => identidad(m)));
      const ctx = nuevo();
      const pedir = (ts, aps) => ctx.motor.procesarRonda({ ts, hueco: false, error: null, aps, sms: [], transiciones: [] });
      assert.deepEqual(await pedir(T0, macs.map((m) => apM(m, 20))), { salud: "normal" });
      assert.deepEqual(await pedir(T0 + S, [apM("A1", 20)]), { salud: "ceguera" });
    });
  });

  describe("I5: AP ausente de la ronda en la grilla en vivo", () => {
    it("un_ap_conocido_que_no_llega_se_publica_sin_datos_una_vez", async () => {
      const ctx = nuevo();
      await ronda(ctx, T0, [apM("A1", 20), apM("A2", 7)]);
      await ronda(ctx, T0 + S, [apM("A1", 20)]);
      assert.deepEqual(ctx.rondas().at(-1).deltaGrilla, [{ mac: "A2", valor: null, estado: "sin_datos" }]);
      await ronda(ctx, T0 + 2 * S, [apM("A1", 20)]);
      assert.deepEqual(ctx.rondas().at(-1).deltaGrilla, [], "no se repite");
      await ronda(ctx, T0 + 3 * S, [apM("A1", 20), apM("A2", 7)]);
      assert.deepEqual(ctx.rondas().at(-1).deltaGrilla, [{ mac: "A2", valor: 7, estado: "normal" }]);
    });

    it("tras_reiniciar_un_ap_del_estado_guardado_que_no_llega_tambien", async () => {
      const ctx0 = nuevo();
      await ronda(ctx0, T0, [apM("A1", 20), apM("A2", 7)]);
      const ctx = nuevo();
      await ctx.motor.reconstruir();
      await ronda(ctx, T0 + S, [apM("A1", 20)]);
      assert.deepEqual(ctx.rondas().at(-1).deltaGrilla.find((d) => d.mac === "A2"), { mac: "A2", valor: null, estado: "sin_datos" });
    });
  });

  describe("M5: cuántas veces y en cuánto tiempo", () => {
    it("la_reapertura_guarda_cuando_fue_y_la_alarma_lo_lleva", async () => {
      const ctx = nuevo();
      const t = await caer(ctx, "A1");
      const fin = await recuperar(ctx, "A1", t + S);
      const t2 = fin + S;
      await ronda(ctx, t2, [apM("A1", 5)]);
      const [ev] = await eventos();
      assert.equal(ev.repeticiones, 2);
      assert.equal(ev.ultimaRepeticionTs, t2);
      const a = ctx.alarmas().at(-1);
      assert.equal(a.repeticiones, 2);
      assert.equal(a.ultimaRepeticionTs, t2);
      assert.equal(a.inicioTs, t);
      await ctx.motor.esperarTareas();
    });

    it("la_recaida_en_un_incidente_guarda_cuando_fue", async () => {
      await db().collection("incidentes").insertOne({ _id: "torre|T1|1", alcance: "torre", clave: "T1", estado: "reconocido", inicioTs: T0, eventoIds: [], repeticiones: 1 });
      assert.equal(await E.repetirEnIncidente("torre|T1|1", T0 + 5 * MIN), "reconocido");
      const [i] = await incidentes();
      assert.equal(i.repeticiones, 2);
      assert.equal(i.ultimaRepeticionTs, T0 + 5 * MIN);
      assert.equal(E.alarmaDeIncidente(i).ultimaRepeticionTs, T0 + 5 * MIN);
    });
  });

  describe("spec 10: AP nuevo y cambio de IP", () => {
    it("ap_nuevo_sin_referencia_no_abre_evento_de_clientes_pero_si_de_contacto", async () => {
      const ctx = nuevo();
      await ronda(ctx, T0, [apM("A1", 20), apM("NUEVO", 20)]);
      await ronda(ctx, T0 + S, [apM("A1", 20), apM("NUEVO", 20)]);
      await ronda(ctx, T0 + 2 * S, [apM("A1", 20), apM("NUEVO", 0)]);
      assert.deepEqual(await eventos(), [], "con menos de 5 muestras no hay referencia");
      await ronda(ctx, T0 + 3 * S, [apM("A1", 20), apM("NUEVO", 0, { enLinea: false })]);
      await ronda(ctx, T0 + 4 * S, [apM("A1", 20), apM("NUEVO", 0, { enLinea: false })]);
      const [ev] = await eventos();
      assert.equal(ev.mac, "NUEVO");
      assert.equal(ev.clase, "ap_sin_contacto");
      assert.equal(ev.referencia, null);
      assert.equal(ev.inicioIncierto, undefined, "se lo vio en línea antes de caer");
      await ctx.motor.esperarTareas();
    });

    it("cambio_de_ip_durante_un_evento_no_lo_duplica_ni_lo_cierra", async () => {
      const ctx = nuevo();
      const t = await caer(ctx, "A1");
      await R.guardarIdentidades([{ ...identidad("A1"), ip: "10.9.9.9" }]);
      await ronda(ctx, t + S, [apM("A1", 5)]);
      const fin = await recuperar(ctx, "A1", t + 2 * S);
      const evs = await eventos();
      assert.equal(evs.length, 1);
      assert.equal(evs[0].finTs, fin);
      assert.equal((await db().collection("aps").findOne({ _id: "A1" })).ip, "10.9.9.9");
      await ctx.motor.esperarTareas();
    });
  });

  describe("Arreglo 1: cerrar por operador con el AP en línea", () => {
    it("si_el_ap_estaba_en_linea_una_caida_posterior_abre_evento", async () => {
      const ctx = nuevo();
      const t = await caer(ctx, "A1"); // caída de clientes con el AP en línea
      const id = `A1|${t}`;
      await L.cerrarEventoOperador(id, t + S);
      ctx.motor.olvidarEvento("A1", id);
      // Cae justo en la ronda siguiente al cierre, la misma en que el motor aplica el olvido.
      for (let i = 1; i < 7; i++) await ronda(ctx, t + i * S, [apM("A1", 0, { enLinea: false })]);
      const evs = (await eventos()).sort((a, b) => a.inicioTs - b.inicioTs);
      assert.equal(evs.length, 2, "la caída posterior es un evento nuevo");
      assert.equal(evs[1].clase, "ap_sin_contacto");
      assert.equal(evs[1].estado, "abierto");
      await ctx.motor.esperarTareas();
    });
  });

  describe("Arreglo 2: inciertos agrupados por torre", () => {
    it("tres_ya_caidos_en_una_torre_dan_un_incidente_rotulado_y_ninguna_alarma_suelta", async () => {
      await R.guardarIdentidades(["A1", "A2", "A3", "A4"].map((m) => identidad(m)));
      const ctx = nuevo();
      const lista = () => ["A1", "A2", "A3"].map((m) => apM(m, 0, { enLinea: false, dnTime: T0 - 3600000 })).concat([apM("A4", 20)]);
      await ronda(ctx, T0, lista());
      await ronda(ctx, T0 + S, lista());
      const [inc] = await incidentes();
      assert.equal(inc.rotulo, "Ya estaban caídos al primer contacto");
      assert.equal(inc.eventoIds.length, 3);
      assert.equal(inc.inicioTs, T0 + S, "sin un AP visto caer, el incidente arranca cuando se formó");
      assert.deepEqual(ctx.alarmas().map((a) => [a.alcance, a.estado]), [["torre", "abierto"]]);
      await ctx.motor.esperarTareas();
    });
  });
  describe("lista negra", () => {
    const config = (excluidos) => async () => ({ umbrales, porModelo: {}, excluidos });

    it("resumen y delta de la ronda sin el AP en lista negra", async () => {
      await db().collection("aps").deleteMany({});
      await R.guardarIdentidades(["A1", "N1"].map((m) => identidad(m)));
      let excluidos = [];
      const ctx = nuevo({ leerConfig: async () => config(excluidos)() });
      await ronda(ctx, T0, [apM("A1", 20), apM("N1", 7)]);
      assert.deepEqual(ctx.rondas().at(-1).deltaGrilla.map((d) => d.mac).sort(), ["A1", "N1"]);
      excluidos = ["N1"];
      await ronda(ctx, T0 + S, [apM("A1", 20), apM("N1", 8, { enLinea: false })]);
      const r = ctx.rondas().at(-1);
      assert.deepEqual(r.resumen, { aps: 1, apsEnLinea: 1, apsSinContacto: 0, clientes: 20 });
      // El navegador lo tenía en la grilla: el delta le dice que lo quite, una sola vez.
      assert.deepEqual(r.deltaGrilla, [{ mac: "N1", quitar: true }]);
      await ronda(ctx, T0 + 2 * S, [apM("A1", 21), apM("N1", 9)]);
      assert.deepEqual(ctx.rondas().at(-1).deltaGrilla, [{ mac: "A1", valor: 21, estado: "normal" }]);
      // Al sacarlo vuelve a la grilla.
      excluidos = [];
      await ronda(ctx, T0 + 3 * S, [apM("A1", 21), apM("N1", 9)]);
      assert.deepEqual(ctx.rondas().at(-1).deltaGrilla, [{ mac: "N1", valor: 9, estado: "normal" }]);
    });

    it("la ronda ciega tampoco cuenta al AP en lista negra en el resumen", async () => {
      const macs = ["A1", "A2", "A3", "N1"];
      await db().collection("aps").deleteMany({});
      await R.guardarIdentidades(macs.map((m) => identidad(m)));
      const ctx = nuevo({ leerConfig: config(["N1"]) });
      await ronda(ctx, T0, [apM("N1", 5)]); // llega 1 de 4: ceguera
      const r = ctx.rondas().at(-1);
      assert.equal(r.ceguera, true, "la salud del feed cuenta a todos los AP, también los de la lista negra");
      assert.deepEqual(r.resumen, { aps: 3, apsEnLinea: 0, apsSinContacto: 0, clientes: 0 });
    });

    it("el porcentaje de red de agrupar no cuenta a los AP en lista negra", async () => {
      const caen = ["A1", "A2", "A3", "B1"];
      const negros = Array.from({ length: 12 }, (_, i) => `N${i}`);
      const torre = (m) => (m[0] === "B" ? "T2" : "T1");
      const correr = async (excluidos) => {
        for (const c of ["eventos", "incidentes", "estado_motor", "estado_ap", "aps"]) await db().collection(c).deleteMany({});
        await R.guardarIdentidades([...caen, ...negros].map((m) => identidad(m, torre(m))));
        const ctx = nuevo({ leerConfig: config(excluidos) });
        const lista = (c) => [...caen.map((m) => apM(m, c, { torre: torre(m) })), ...negros.map((m) => apM(m, 20))];
        let t = T0;
        for (let i = 0; i < 6; i++, t += S) await ronda(ctx, t, lista(20));
        await ronda(ctx, t, lista(5));
        await ctx.motor.esperarTareas();
        return (await incidentes()).map((i) => i.alcance).sort();
      };
      // 4 de 16 AP conocidos es el 25 %: no pasa de redPct.
      assert.ok(!(await correr([])).includes("red"));
      // Sin los 12 de la lista negra son 4 de 4.
      assert.ok((await correr(negros)).includes("red"));
    });
  });
  describe("vistas de alarmas", () => {
    beforeEach(async () => {
      for (const c of ["eventos", "incidentes", "estado_motor", "estado_ap", "aps"]) await db().collection(c).deleteMany({});
    });

    it("una ronda que abre un evento refresca las vistas con su id y los clientes de la ronda, antes de emitir la alarma", async () => {
      const llamadas = [];
      const orden = [];
      const ctx = nuevo({
        refrescarVistas: async (a) => { llamadas.push(a); orden.push(ctx.alarmas().length); },
      });
      await caer(ctx, "A1");
      assert.equal(ctx.alarmas().length, 1);
      const ultima = llamadas.at(-1);
      assert.ok(ultima.ids.includes(ctx.alarmas()[0].id));
      assert.ok(ultima.clientesPorMac instanceof Map);
      assert.equal(ultima.clientesPorMac.get("A1"), 5);
      assert.equal(orden.at(-1), 0, "se refresca antes de emitir");
    });

    it("un AP sin conexión cuenta 0 clientes y uno sin dato queda fuera del mapa", async () => {
      const llamadas = [];
      const ctx = nuevo({ refrescarVistas: async (a) => { llamadas.push(a); } });
      await ronda(ctx, T0, [apM("A1", 7), apM("A2", 9, { enLinea: false }), apM("A3", undefined)]);
      const m = llamadas.at(-1).clientesPorMac;
      assert.equal(m.get("A1"), 7);
      assert.equal(m.get("A2"), 0);
      assert.equal(m.has("A3"), false);
    });

    it("un refresco de vistas de más de 2 s se registra con la duración y la cantidad de ids; uno rápido no", async () => {
      const avisos = [];
      const logger = { ...mudo, warn: (...a) => avisos.push(a) };
      let t = 0;
      let paso = 100;
      const ctx = nuevo({ logger, refrescarVistas: async () => 3, medirMs: () => (t += paso) });
      await caer(ctx, "A1");
      const MSJ = "Motor: el refresco de vistas tardó más de 2 s";
      assert.ok(!avisos.some(([, m]) => m === MSJ));
      paso = 2500;
      await ronda(ctx, T0 + 3 * DIA, [apM("A1", 5)]);
      const w = avisos.find(([, m]) => m === MSJ);
      assert.ok(w);
      assert.equal(w[0].ms, 2500);
      assert.equal(typeof w[0].ids, "number");
      assert.equal(w[0].vistas, 3);
    });

    it("si refrescarVistas lanza, la alarma se emite, la ronda devuelve { salud } y se registra el error", async () => {
      const errores = [];
      const logger = { ...mudo, error: (...a) => errores.push(a) };
      const ctx = nuevo({ logger, refrescarVistas: async () => { throw new Error("vistas caídas"); } });
      const ts = await estable(ctx, "A1", T0);
      const aps = [apM("A1", 5)];
      await R.guardarEstados(ts, aps);
      const r = await ctx.motor.procesarRonda({ ts, hueco: false, error: null, aps, sms: [], transiciones: [] });
      assert.ok(r.salud);
      assert.equal(ctx.alarmas().length, 1);
      assert.ok(errores.some(([o, m]) => m === "Motor: no se pudieron refrescar las vistas de alarmas" && o.err.message === "vistas caídas"));
    });

    it("si el refresco falla en la ronda de la alarma, la ronda siguiente lo reintenta, y una sola vez", async () => {
      const llamadas = [];
      let falla = false;
      const ctx = nuevo({ refrescarVistas: async (a) => { if (falla) throw new Error("tiempo agotado"); llamadas.push(a.ids); } });
      const ts = await estable(ctx, "A1", T0);
      falla = true;
      await ronda(ctx, ts, [apM("A1", 5)]);
      falla = false;
      const id = ctx.alarmas()[0].id;
      await ronda(ctx, ts + S, [apM("A1", 5)]);
      assert.deepEqual(llamadas.at(-1), [id]);
      await ronda(ctx, ts + 2 * S, [apM("A1", 5)]);
      assert.deepEqual(llamadas.at(-1), []);
    });

    it("tras un reinicio la primera ronda rearma las vistas de lo que sigue abierto", async () => {
      const ts = await caer(nuevo(), "A1"); // el proceso muere con el estado guardado y sin haber refrescado
      const llamadas = [];
      const ctx = nuevo({ refrescarVistas: async (a) => { llamadas.push(a.ids); } });
      await ctx.motor.reconstruir();
      await ronda(ctx, ts + S, [apM("A1", 5)]);
      assert.deepEqual(llamadas.at(-1), [`A1|${ts}`]);
    });

    // rebCnt 1 antes; `alCaer` en la primera métrica tras el inicio y `alVolver` en la primera tras el cierre.
    async function conReinicio(alCaer, alVolver) {
      const llamadas = [];
      const ctx = nuevo({ refrescarVistas: async (a) => { llamadas.push(a.ids); } });
      await R.guardarMetricasNuevas([metrica("A1", T0 - 5 * MIN)], new Map());
      const ts = await caer(ctx, "A1");
      await R.guardarMetricasNuevas([metrica("A1", ts + 20000, { rebCnt: alCaer })], new Map());
      const fin = await recuperar(ctx, "A1", ts + S);
      await R.guardarMetricasNuevas([metrica("A1", fin + 10000, { rebCnt: alVolver })], new Map());
      await ronda(ctx, fin + S, [apM("A1", 20, { lstUpd: fin + 10000 })]);
      return { ev: (await eventos())[0], ids: llamadas.at(-1) };
    }
    it("un reinicio visto apenas empezó la caída queda en el evento y rearma su vista", async () => {
      const { ev, ids } = await conReinicio(2, 2);
      assert.ok(ev.motivosConfirmacion.includes("reinicio"));
      assert.deepEqual(ev.reinicioAlCaer, { antes: 1, despues: 2 });
      assert.deepEqual(ids, [ev._id]);
    });
    it("un reinicio posterior al comienzo (pudo ser el arreglo) no se toma como motivo", async () => {
      const { ev } = await conReinicio(1, 2);
      assert.ok(ev.motivosConfirmacion.includes("reinicio"));
      assert.equal(ev.reinicioAlCaer, undefined);
    });
  });
});
