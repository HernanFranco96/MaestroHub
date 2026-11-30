import { describe, it, after } from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { conectarMongoPrueba } from "./conectarMongo.js";
import { crearColector, RETENCION_RONDAS_MS } from "../src/colector/colector.js";
import { crearAnilloSm } from "../src/colector/anilloSm.js";
import { CAMPOS_IDENTIDAD, CAMPOS_RONDA } from "../src/colector/campos.js";
import { armarSalud } from "../src/rutas/salud.js";

const SLOT = 30000;
const T0 = 1_700_000_010_000; // no alineado a propósito
const mudo = { info() {}, warn() {}, error() {}, debug() {} };

const vaciar = async () => { for (let i = 0; i < 8; i++) await new Promise((r) => setImmediate(r)); };

// Reloj falso: `avanzar` dispara los temporizadores en orden, sin esperar de verdad.
function crearReloj(inicio = T0) {
  let t = inicio, seq = 0, cola = [];
  return {
    ahora: () => t,
    setTimeout(fn, ms) { const h = { fn, en: t + ms, id: seq++ }; cola.push(h); return h; },
    clearTimeout(h) { cola = cola.filter((x) => x !== h); },
    pendientes: () => cola.length,
    async avanzar(ms) {
      const fin = t + ms;
      for (;;) {
        cola.sort((a, b) => a.en - b.en || a.id - b.id);
        const p = cola[0];
        if (!p || p.en > fin) break;
        cola.shift();
        t = Math.max(t, p.en);
        p.fn();
        await vaciar();
      }
      t = fin;
      await vaciar();
    },
  };
}

const crudoAp = (mac, o = {}) => ({
  eType: "ePMP", mode: "ap", mac, tid: "T1", nid: "R1", model: "F300", lstUpd: 1000, online: 5, offline: 0,
  sys: { online: true }, ...o,
});
const crudoSm = (mac, apMac, o = {}) => ({
  eType: "ePMP", mode: "sm", mac, pmac: apMac, lstUpd: 1000, sys: { online: true }, radio: { dlRSSI: -60 }, ...o,
});
const identidad = (mac, ip, tid = "T1") => ({
  eType: "ePMP", mode: "ap", mac, tid, nid: "R1", model: "F300", sn: "S" + mac, cfg: { name: "ap-" + mac }, net: { ip }, mgmt: { actSw: "5.9" },
});

// Cliente falso: `ronda` e `ident` son funciones (n, reloj) -> promesa de { equipos, ms?, bytesRed? }.
function crearCliente(reloj, { ronda, ident }) {
  const c = { llamadasRonda: 0, llamadasIdent: 0, enVuelo: 0, maxEnVuelo: 0 };
  c.consultar = async (campos) => {
    const esIdent = campos === CAMPOS_IDENTIDAD;
    if (!esIdent) assert.equal(campos, CAMPOS_RONDA);
    const n = esIdent ? ++c.llamadasIdent : ++c.llamadasRonda;
    c.enVuelo++; c.maxEnVuelo = Math.max(c.maxEnVuelo, c.enVuelo);
    try {
      const r = await (esIdent ? ident : ronda)(n, reloj);
      return { ms: 5, bytesRed: 100, ...r };
    } finally { c.enVuelo--; }
  };
  return c;
}

function crearRepos() {
  const r = {
    estados: [], metricas: [], transiciones: [], rondas: [], aps: new Map(), orden: [],
    async guardarEstados(ts, aps) { r.estados.push({ ts, macs: aps.map((a) => a.mac) }); r.orden.push("estados"); },
    async guardarMetricasNuevas(aps, agregados) {
      r.metricas.push({ aps: aps.map((a) => ({ mac: a.mac, ts: a.ts })), agregados });
      r.orden.push("metricas");
      return aps.map((a) => a.mac);
    },
    async guardarTransiciones(l) { r.transiciones.push(...l); },
    async guardarRonda(d) { r.rondas.push(d); },
    async marcarRondaHueco(ts, error) { const x = r.rondas.find((d) => d.ts === ts); if (x) Object.assign(x, { hueco: true, error }); },
    async guardarIdentidades(l) { for (const i of l) r.aps.set(i.mac, i); },
    async contarAps() { return r.aps.size; },
  };
  return r;
}

const montar = (opciones = {}) => {
  const reloj = crearReloj();
  const repos = opciones.repos ?? crearRepos();
  const cliente = crearCliente(reloj, {
    ronda: opciones.ronda ?? (async () => ({ equipos: [crudoAp("A1")] })),
    ident: opciones.ident ?? (async () => ({ equipos: [identidad("A1", "10.0.0.1")] })),
  });
  const llamadas = [];
  const colector = crearColector({
    cliente, repos, reloj, logger: opciones.logger ?? mudo,
    alRonda: opciones.alRonda ?? ((p) => { llamadas.push(p); }),
    grabarEn: opciones.grabarEn,
  });
  return { reloj, repos, cliente, colector, llamadas };
};

// Las rondas que graban hacen E/S real de disco: se avanza de a una ronda y se le da tiempo real a escribir.
async function avanzarGrabando(reloj, rondas, primero = primerSlot() - T0) {
  await reloj.avanzar(primero);
  await new Promise((r) => setTimeout(r, 100));
  for (let i = 1; i < rondas; i++) {
    await reloj.avanzar(SLOT);
    await new Promise((r) => setTimeout(r, 100));
  }
}

const primerSlot = () => (Math.floor(T0 / SLOT) + 1) * SLOT;

describe("colector", () => {
  it("I4: si el motor dice ceguera por lista corta, la ronda queda como hueco en salud y en la base", async () => {
    let salud = "normal";
    const { reloj, repos, colector } = montar({ alRonda: async () => ({ salud }) });
    colector.iniciar();
    await reloj.avanzar(primerSlot() - T0);
    const buena = colector.estado().ultimaExitosaTs;
    assert.equal(buena, primerSlot());
    salud = "ceguera";
    await reloj.avanzar(SLOT);
    const e = colector.estado();
    assert.equal(e.ultimaExitosaTs, buena, "la ronda ciega no es la última exitosa");
    assert.equal(e.ultimaRondaTs, primerSlot() + SLOT);
    assert.equal(e.huecosHoy, 1);
    assert.equal(e.rondasHoy, 2);
    assert.equal(e.ultimoError.tipo, "lista_corta");
    assert.equal(e.ultimoError.ts, primerSlot() + SLOT);
    const r = repos.rondas.at(-1);
    assert.equal(r.hueco, true);
    assert.match(r.error, /^lista_corta:/);
    const s = armarSalud(e, 1, primerSlot() + SLOT + 1000);
    assert.equal(s.huecosHoy, 1);
    assert.equal(s.ultimoError.tipo, "lista_corta");
    salud = "normal";
    await reloj.avanzar(SLOT);
    assert.equal(colector.estado().ultimoError, null, "una ronda buena lo limpia");
    await colector.detener();
  });

  it("anillo inyectado: el colector agrega ahí las muestras de SM", async () => {
    const anillo = crearAnilloSm(10);
    const reloj = crearReloj(T0);
    const repos = crearRepos();
    const cliente = crearCliente(reloj, {
      ronda: async () => ({ equipos: [crudoAp("A1"), crudoSm("S1", "A1")] }),
      ident: async () => ({ equipos: [] }),
    });
    const colector = crearColector({ cliente, repos, reloj, logger: mudo, anillo });
    colector.iniciar();
    await reloj.avanzar(primerSlot() - T0);
    await colector.detener();
    assert.equal(anillo.ultimas("S1").length, 1);
  });

  it("turno salteado: el aviso lleva salteada:true; una ronda normal no", async () => {
    let soltar;
    const bloqueo = new Promise((r) => { soltar = r; });
    const vistos = [];
    const { reloj, colector } = montar({ alRonda: async (p) => { vistos.push(p); if (vistos.length === 1) await bloqueo; } });
    colector.iniciar();
    await reloj.avanzar(primerSlot() - T0);
    await reloj.avanzar(SLOT);
    assert.equal(vistos.length, 2);
    assert.equal(vistos[0].salteada, undefined);
    assert.equal(vistos[1].salteada, true);
    assert.equal(vistos[1].hueco, true);
    soltar();
    await colector.detener();
  });

  it("alinea las rondas a múltiplos de 30 s y usa ese ts", async () => {
    const { reloj, colector, llamadas } = montar();
    colector.iniciar();
    await reloj.avanzar(primerSlot() - T0 - 1);
    assert.equal(llamadas.length, 0);
    await reloj.avanzar(1 + 2 * SLOT);
    assert.deepEqual(llamadas.map((l) => l.ts), [primerSlot(), primerSlot() + SLOT, primerSlot() + 2 * SLOT]);
    await colector.detener();
  });

  it("no_se_solapa: consulta de 40 s -> hueco a los 25 s, el slot siguiente se saltea y hay una sola en curso", async () => {
    const { reloj, cliente, repos, colector, llamadas } = montar({
      ronda: (n, rl) => n === 1
        ? new Promise((res) => rl.setTimeout(() => res({ equipos: [crudoAp("A1")] }), 40000))
        : Promise.resolve({ equipos: [crudoAp("A1")] }),
    });
    colector.iniciar();
    await reloj.avanzar(primerSlot() - T0 + 26000); // 26 s dentro del primer slot
    assert.equal(llamadas.length, 1);
    assert.equal(llamadas[0].hueco, true);
    assert.match(llamadas[0].error, /timeout/);
    await reloj.avanzar(5000); // slot siguiente: la consulta sigue viva
    assert.equal(cliente.llamadasRonda, 1);
    assert.equal(llamadas.length, 2);
    assert.equal(llamadas[1].hueco, true);
    await reloj.avanzar(10000); // la consulta tardía termina: se descarta
    assert.equal(repos.estados.length, 0);
    await reloj.avanzar(SLOT); // slot siguiente: normal
    assert.equal(cliente.llamadasRonda, 2);
    assert.equal(llamadas[2].hueco, false);
    assert.equal(cliente.maxEnVuelo, 1);
    await colector.detener();
  });

  it("error_notifica_hueco: alRonda recibe hueco:true, listas vacías y error string", async () => {
    const { reloj, repos, colector, llamadas } = montar({
      ronda: async () => { throw Object.assign(new Error("boom"), { tipo: "certificado" }); },
    });
    colector.iniciar();
    await reloj.avanzar(primerSlot() - T0);
    assert.equal(llamadas.length, 1);
    const l = llamadas[0];
    assert.equal(l.hueco, true);
    assert.equal(typeof l.error, "string");
    assert.deepEqual([l.aps, l.sms, l.transiciones], [[], [], []]);
    assert.equal(repos.rondas[0].hueco, true);
    assert.equal(typeof repos.rondas[0].error, "string");
    assert.equal(colector.estado().ultimoError.tipo, "certificado");
    await colector.detener();
  });

  it("identidad_al_arrancar_y_cada_hora", async () => {
    const { reloj, cliente, colector } = montar();
    colector.iniciar();
    await reloj.avanzar(primerSlot() - T0);
    assert.equal(cliente.llamadasIdent, 1);
    await reloj.avanzar(3600000 - 2 * SLOT);
    assert.equal(cliente.llamadasIdent, 1);
    await reloj.avanzar(3 * SLOT);
    assert.equal(cliente.llamadasIdent, 2);
    await colector.detener();
  });

  it("mac_nueva_pide_identidad (y una MAC que identidad no devuelve no la repite)", async () => {
    let equipos = [crudoAp("A1")];
    const { reloj, cliente, colector } = montar({ ronda: async () => ({ equipos }) });
    colector.iniciar();
    await reloj.avanzar(primerSlot() - T0);
    assert.equal(cliente.llamadasIdent, 1);
    await reloj.avanzar(SLOT);
    assert.equal(cliente.llamadasIdent, 1);
    equipos = [crudoAp("A1"), crudoAp("A2")];
    await reloj.avanzar(SLOT);
    assert.equal(cliente.llamadasIdent, 2);
    await reloj.avanzar(10 * SLOT);
    assert.equal(cliente.llamadasIdent, 2);
    await colector.detener();
  });

  it("ap_ausente_no_genera_muestra y sigue contado en apsConocidos, sin vigente", async () => {
    let equipos = [crudoAp("A1"), crudoAp("A2")];
    const { reloj, repos, colector } = montar({
      ronda: async () => ({ equipos }),
      ident: async () => ({ equipos: [identidad("A1", "10.0.0.1"), identidad("A2", "10.0.0.2")] }),
    });
    colector.iniciar();
    await reloj.avanzar(primerSlot() - T0);
    equipos = [crudoAp("A1")];
    await reloj.avanzar(SLOT);
    assert.deepEqual(repos.estados.map((e) => e.macs), [["A1", "A2"], ["A1"]]);
    assert.deepEqual(repos.metricas[1].aps.map((a) => a.mac), ["A1"]);
    const salud = armarSalud(colector.estado(), await repos.contarAps(), reloj.ahora());
    assert.equal(salud.apsConocidos, 2);
    assert.equal(salud.apsEnLinea, 1);
    await colector.detener();
  });

  it("los APs llevan el ts de la ronda al guardar métricas, y los SM agregados llegan por AP", async () => {
    const { reloj, repos, colector } = montar({
      ronda: async () => ({
        equipos: [crudoAp("A1"), crudoSm("S1", "A1", { radio: { dlRSSI: -60 } }), crudoSm("S2", "A1", { radio: { dlRSSI: -70 } })],
      }),
    });
    colector.iniciar();
    await reloj.avanzar(primerSlot() - T0);
    assert.equal(repos.metricas[0].aps[0].ts, primerSlot());
    assert.equal(repos.metricas[0].agregados.get("A1").smOnline, 2);
    assert.equal(repos.metricas[0].agregados.get("A1").dlRSSI.mediana, -65);
    assert.equal(repos.rondas[0].equipos, 3);
    await colector.detener();
  });

  it("transiciones: la primera vez no cuenta, null no cuenta, cambio real sí", async () => {
    const estados = [true, null, true, false, false, true];
    const { reloj, repos, colector, llamadas } = montar({
      ronda: async (n) => ({
        equipos: [crudoAp("A1"), crudoSm("S1", "A1", { sys: { online: estados[n - 1], dnTime: 77 } })],
      }),
    });
    colector.iniciar();
    await reloj.avanzar(primerSlot() - T0 + 5 * SLOT);
    assert.equal(llamadas.length, 6);
    assert.deepEqual(llamadas.map((l) => l.transiciones.length), [0, 0, 0, 1, 0, 1]);
    assert.deepEqual(repos.transiciones.map((t) => [t.de, t.a]), [[true, false], [false, true]]);
    assert.equal(repos.transiciones[0].smMac, "S1");
    assert.equal(repos.transiciones[0].apMac, "A1");
    assert.equal(repos.transiciones[0].dnTime, 77);
    assert.equal(repos.transiciones[0].ts, primerSlot() + 3 * SLOT);
    await colector.detener();
  });

  it("una excepción en alRonda o en un repo no detiene el ciclo", async () => {
    const repos = crearRepos();
    repos.guardarEstados = async () => { throw new Error("mongo caído"); };
    let n = 0;
    const { reloj, colector } = montar({ repos, alRonda: () => { n++; throw new Error("fallo"); } });
    colector.iniciar();
    await reloj.avanzar(primerSlot() - T0 + 2 * SLOT);
    assert.equal(n, 3);
    assert.equal(repos.rondas.length, 3);
    await colector.detener();
  });

  it("grabarEn: guarda cada ronda exitosa en gzip", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rondas-"));
    try {
      const { reloj, colector } = montar({ grabarEn: dir });
      colector.iniciar();
      await reloj.avanzar(primerSlot() - T0);
      await colector.detener();
      assert.deepEqual(fs.readdirSync(dir).sort(), [`indice-${primerSlot()}.json.gz`, `ronda-${primerSlot()}.json.gz`]);
      const dato = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(dir, `ronda-${primerSlot()}.json.gz`))).toString());
      const indice = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(dir, `indice-${primerSlot()}.json.gz`))).toString());
      assert.equal(indice.ts, primerSlot());
      assert.equal(typeof indice.porAp, "object");
      assert.equal(dato.ts, primerSlot());
      assert.equal(dato.equipos[0].mac, "A1");
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });

  const HORA = 3600000;
  const poner = (dir, ts) => fs.writeFileSync(path.join(dir, `ronda-${ts}.json.gz`), zlib.gzipSync(JSON.stringify({ ts, equipos: [] })));

  it("retención: por defecto 24 h", () => {
    assert.equal(RETENCION_RONDAS_MS, 24 * HORA);
  });

  it("retención: tras grabar queda el de 23 h y el nuevo; el de 25 h se borra", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rondas-"));
    try {
      const viejo = primerSlot() - 25 * HORA, reciente = primerSlot() - 23 * HORA;
      poner(dir, viejo); poner(dir, reciente);
      fs.writeFileSync(path.join(dir, `indice-${viejo}.json.gz`), "x");
      fs.writeFileSync(path.join(dir, "otro.txt"), "x");
      const { reloj, colector } = montar({ grabarEn: dir });
      colector.iniciar();
      await avanzarGrabando(reloj, 1);
      await colector.detener();
      assert.deepEqual(fs.readdirSync(dir).sort(),
        ["otro.txt", `ronda-${reciente}.json.gz`, `ronda-${primerSlot()}.json.gz`, `indice-${primerSlot()}.json.gz`].sort());
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });

  it("retención: la grabación no se apaga pasadas 48 h y barre como mucho una vez por minuto", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rondas-"));
    try {
      const avisos = [];
      const logger = { ...mudo, warn: (o, m) => avisos.push([o, m]) };
      const { reloj, colector } = montar({ grabarEn: dir, logger });
      colector.iniciar();
      await avanzarGrabando(reloj, 1); // barre en la 1ª
      poner(dir, primerSlot() - 30 * HORA); // aparece entre pasadas
      await reloj.avanzar(SLOT);
      await new Promise((r) => setTimeout(r, 100));
      assert.ok(fs.existsSync(path.join(dir, `ronda-${primerSlot() - 30 * HORA}.json.gz`)), "sin pasada antes de 1 min");
      await reloj.avanzar(SLOT);
      await new Promise((r) => setTimeout(r, 100));
      assert.ok(!fs.existsSync(path.join(dir, `ronda-${primerSlot() - 30 * HORA}.json.gz`)), "pasada tras 1 min");
      await reloj.avanzar(49 * HORA);
      await new Promise((r) => setTimeout(r, 300));
      await colector.detener();
      assert.ok(fs.readdirSync(dir).length >= 1, "sigue grabando pasadas 48 h");
      assert.ok(!avisos.some(([, m]) => /detenida/i.test(m)));
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });

  it("retención: un error al barrer se registra y no detiene la grabación", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rondas-"));
    try {
      const { reloj, colector } = montar({ grabarEn: dir });
      colector.iniciar();
      await avanzarGrabando(reloj, 1);
      fs.rmSync(dir, { recursive: true, force: true }); // el directorio desaparece: la escritura falla, el colector sigue
      await reloj.avanzar(2 * SLOT);
      await new Promise((r) => setTimeout(r, 100));
      assert.equal(colector.estado().ultimaExitosaTs != null, true);
      await colector.detener();
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });

  it("spec 10, AP nuevo: una MAC que aparece pide la identidad en esa misma ronda, sin esperar la hora", async () => {
    let equipos = [crudoAp("A1")];
    const { reloj, repos, cliente, colector } = montar({
      ronda: async () => ({ equipos }),
      ident: async () => ({ equipos: equipos.map((e) => identidad(e.mac, "10.0.0.1")) }),
    });
    colector.iniciar();
    await reloj.avanzar(primerSlot() - T0);
    assert.equal(cliente.llamadasIdent, 1);
    await reloj.avanzar(SLOT);
    assert.equal(cliente.llamadasIdent, 1, "sin MAC nueva no se vuelve a pedir antes de la hora");
    equipos = [crudoAp("A1"), crudoAp("A9")];
    await reloj.avanzar(SLOT);
    assert.equal(cliente.llamadasIdent, 2);
    assert.equal(repos.aps.get("A9").nombre, "ap-A9");
    await colector.detener();
  });

  it("spec 10, cambio de IP: la identidad de cada hora actualiza la IP del AP", async () => {
    let ip = "10.0.0.1";
    const { reloj, repos, colector } = montar({ ident: async () => ({ equipos: [identidad("A1", ip)] }) });
    colector.iniciar();
    await reloj.avanzar(primerSlot() - T0);
    assert.equal(repos.aps.get("A1").ip, "10.0.0.1");
    ip = "10.0.0.99";
    await reloj.avanzar(3600000);
    assert.equal(repos.aps.get("A1").ip, "10.0.0.99");
    await colector.detener();
  });

  it("identidad lenta o colgada no genera huecos y no se solapan dos identidades", async () => {
    let equipos = [crudoAp("A1")];
    let maxIdent = 0, enIdent = 0;
    const { reloj, cliente, colector, llamadas } = montar({
      ronda: async () => ({ equipos }),
      ident: async () => { // nunca termina
        maxIdent = Math.max(maxIdent, ++enIdent);
        return new Promise(() => {});
      },
    });
    colector.iniciar();
    await reloj.avanzar(primerSlot() - T0 + 4 * SLOT); // vence a los 25 s y sigue viva
    equipos = [crudoAp("A1"), crudoAp("A2")]; // MAC nueva con una identidad ya colgada
    await reloj.avanzar(5 * SLOT);
    assert.equal(llamadas.length, 10);
    assert.ok(llamadas.every((l) => l.hueco === false));
    assert.equal(cliente.llamadasRonda, 10);
    assert.equal(cliente.llamadasIdent, 1);
    assert.equal(maxIdent, 1);
    assert.equal(colector.estado().huecosHoy, 0);
    await colector.detener();
  });

  it("ultimoError.mensaje no repite el tipo y un turno saltado no retrocede ultimaRondaTs", async () => {
    const { reloj, colector } = montar({
      ronda: (n, rl) => n === 1
        ? new Promise((res) => rl.setTimeout(() => res({ equipos: [] }), 40000))
        : Promise.resolve({ equipos: [crudoAp("A1")] }),
    });
    colector.iniciar();
    await reloj.avanzar(primerSlot() - T0 + 26000);
    const e = colector.estado();
    assert.equal(e.ultimoError.tipo, "timeout");
    assert.doesNotMatch(e.ultimoError.mensaje, /^timeout:/);
    await reloj.avanzar(5000); // turno saltado
    assert.equal(colector.estado().ultimaRondaTs, primerSlot() + SLOT);
    await colector.detener();
  });

  it("detener cancela el temporizador", async () => {
    const { reloj, colector, llamadas } = montar();
    colector.iniciar();
    await colector.detener();
    await reloj.avanzar(5 * SLOT);
    assert.equal(llamadas.length, 0);
  });

  it("falla de identidad no hace hueco en la ronda", async () => {
    const { reloj, colector, llamadas } = montar({ ident: async () => { throw new Error("sin identidad"); } });
    colector.iniciar();
    await reloj.avanzar(primerSlot() - T0);
    assert.equal(llamadas[0].hueco, false);
    await colector.detener();
  });

  it("salud: edadS, huecos y rondas del día", async () => {
    let falla = false;
    const { reloj, repos, colector } = montar({
      ronda: async () => { if (falla) throw new Error("x"); return { equipos: [crudoAp("A1")] }; },
    });
    colector.iniciar();
    await reloj.avanzar(primerSlot() - T0);
    falla = true;
    await reloj.avanzar(SLOT);
    const s = armarSalud(colector.estado(), await repos.contarAps(), reloj.ahora());
    assert.equal(s.ultimaRondaTs, primerSlot() + SLOT);
    assert.equal(s.ultimaExitosaTs, primerSlot());
    assert.equal(s.edadS, 30);
    assert.equal(s.rondasHoy, 2);
    assert.equal(s.huecosHoy, 1);
    assert.equal(s.ultimoError.tipo, "interno");
    await colector.detener();
  });
});

describe("anilloSm", () => {
  it("anillo_limita_a_10", () => {
    const a = crearAnilloSm(10);
    for (let i = 1; i <= 15; i++) a.agregar({ mac: "S1", apMac: "A1", enLinea: true, ts: i, metricas: { dlRSSI: -i } });
    const u = a.ultimas("S1");
    assert.equal(u.length, 10);
    assert.equal(u[0].ts, 15);
    assert.equal(u[9].ts, 6);
    assert.deepEqual(a.ultimas("nadie"), []);
  });

  it("agregadosPorAp: mediana y extremos solo de SMs en línea de la última ronda", () => {
    const a = crearAnilloSm();
    const sm = (mac, o) => ({ mac, apMac: "A1", enLinea: true, ts: 2, metricas: {}, ...o });
    a.agregar(sm("S0", { ts: 1, metricas: { dlRSSI: -10 } })); // ausente en la última ronda
    a.agregar(sm("S1", { metricas: { dlRSSI: -60, txcap: 1 } }));
    a.agregar(sm("S2", { metricas: { dlRSSI: -70 } }));
    a.agregar(sm("S3", { metricas: { dlRSSI: -80 } }));
    a.agregar(sm("S4", { enLinea: false, metricas: { dlRSSI: -99 } }));
    a.agregar(sm("S5", { apMac: "A2", metricas: {} }));
    const g = a.agregadosPorAp();
    assert.equal(g.get("A1").smOnline, 3);
    assert.deepEqual(g.get("A1").dlRSSI, { mediana: -70, min: -80, max: -60 });
    assert.deepEqual(g.get("A1").txcap, { mediana: 1, min: 1, max: 1 });
    assert.equal(g.get("A1").ulSNR, null);
    assert.equal(g.get("A2").smOnline, 1);
  });
});

// Con Mongo real: la misma MAC con otra IP/torre actualiza el mismo documento.
const sinMongo = await conectarMongoPrueba();
after(async () => { if (!sinMongo) await mongoose.disconnect(); });

describe("colector con Mongo", { skip: sinMongo }, () => {
  it("identidad_actualiza_ip_y_torre_por_mac", async () => {
    const reales = await import("../src/repos/muestras.js");
    await mongoose.connection.db.dropDatabase();
    await reales.asegurarIndices();
    let ip = "10.0.0.1", torre = "T1";
    const { reloj, colector } = montar({
      repos: reales,
      ident: async () => ({ equipos: [identidad("A1", ip, torre)] }),
    });
    colector.iniciar();
    await reloj.avanzar(primerSlot() - T0);
    ip = "10.0.0.9"; torre = "T2";
    await reloj.avanzar(3600000 + SLOT);
    await colector.detener();
    const docs = await mongoose.connection.db.collection("aps").find({}).toArray();
    assert.equal(docs.length, 1);
    assert.equal(docs[0]._id, "A1");
    assert.equal(docs[0].ip, "10.0.0.9");
    assert.equal(docs[0].torre, "T2");
    assert.equal(await reales.contarAps(), 1);
  });
});
