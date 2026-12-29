import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { ESPERA_MS, REARME_MS, evaluarCeros, marcarAvisados, pendientes } from "../src/avisos/ceros.js";
import { clasificar } from "../src/avisos/clasificar.js";
import { armarMensaje } from "../src/avisos/texto.js";
import { crearDiscord } from "../src/avisos/discord.js";
import { crearAvisador, rondaConAvisos } from "../src/avisos/avisador.js";

const T0 = Date.UTC(2026, 11, 29, 15, 0);
const R = 30000;
const ap = (mac, clientesOnline, enLinea = true) => ({ mac, clientesOnline, enLinea });
const pasar = (estado, pasos, desde = T0) => pasos.reduce((e, aps, i) => evaluarCeros(e, { ts: desde + i * R, aps }).estado, estado);
const callado = { info() {}, warn() {}, error() {} };

describe("evaluarCeros", () => {
  it("un AP de 2 clientes que queda en 0 se avisa recién a los 2 minutos", () => {
    const e = pasar({}, [[ap("A", 2)], [ap("A", 0)], [ap("A", 0)]]);
    assert.equal(pendientes(e, T0 + R + ESPERA_MS - 1).length, 0);
    assert.deepEqual(pendientes(e, T0 + R + ESPERA_MS), [{ mac: "A", ceroDesde: T0 + R }]);
  });
  it("sin contacto no avisa, ni el 0 que queda al volver; recién cuando tuvo clientes de nuevo", () => {
    let e = pasar({}, [[ap("A", 9)], [ap("A", 0)], [ap("A", 9, false)], [ap("A", 0)], [ap("A", 0)]]);
    assert.equal(pendientes(e, T0 + 99 * R).length, 0);
    e = pasar(e, [[ap("A", 4)], [ap("A", 0)]], T0 + 10 * R);
    assert.equal(pendientes(e, T0 + 99 * R).length, 1);
  });
  it("si vuelve antes de los 2 minutos no queda nada pendiente", () => {
    assert.equal(pendientes(pasar({}, [[ap("A", 5)], [ap("A", 0)], [ap("A", 0)], [ap("A", 5)]]), T0 + 99 * R).length, 0);
  });
  it("no entra un AP que nunca tuvo clientes ni un dato sin validar", () => {
    const e = pasar({}, [[ap("A", 0), ap("B", 3)], [ap("A", 0), ap("B", null)], [ap("A", 0), ap("B", 0, null)]]);
    assert.equal(e.A, undefined);
    assert.equal(e.B.ceroDesde, null);
  });
  it("uno que va y viene avisa una sola vez hasta estar 10 minutos con clientes", () => {
    let e = marcarAvisados(pasar({}, [[ap("A", 5)], [ap("A", 0)]]), [{ mac: "A" }]);
    e = pasar(e, [[ap("A", 5)], [ap("A", 0)]], T0 + 10 * R);
    assert.equal(pendientes(e, T0 + 99 * R).length, 0);
    e = pasar(e, Array(REARME_MS / R + 1).fill([ap("A", 5)]).concat([[ap("A", 0)]]), T0 + 100 * R);
    assert.equal(pendientes(e, T0 + 200 * R).length, 1);
  });
  it("la lista negra lo saca, y sin novedades no pide guardar", () => {
    const e = pasar({}, [[ap("A", 5)]]);
    assert.equal(evaluarCeros(e, { ts: T0 + R, aps: [ap("A", 0)] }, () => true).estado.A, undefined);
    assert.equal(evaluarCeros(e, { ts: T0 + R, aps: [ap("A", 6)] }).cambio, false);
  });
});

// Serie cada 30 s que termina en T0 (el instante en que quedó en 0). -1 = sin contacto.
const serie = (...v) => v.map((c, i) => ({ ts: T0 - (v.length - 1 - i) * R, clientes: Math.max(c, 0), enLinea: c >= 0 }));
const lento = (...v) => serie(...v.flatMap((c) => Array(10).fill(c)), 0);

describe("clasificar", () => {
  it("de a poco es gradual y mide desde el máximo", () => {
    const c = clasificar(lento(8, 7, 6, 4, 2, 1), T0, [lento(5, 5, 5, 5, 5, 0)]);
    assert.deepEqual([c.modo, c.desde, c.duracionMs, c.descarte], ["gradual", 8, 51 * R, null]);
  });
  it("de golpe, aunque se reparta en dos lecturas o venga oscilando", () => {
    assert.equal(clasificar(serie(50, 50, 50, 11, 0), T0).modo, "golpe");
    assert.equal(clasificar(lento(14, 13, 12, 13, 12), T0).modo, "golpe");
    assert.equal(clasificar(serie(1, 1, 1, 0), T0).modo, "golpe");
  });
  it("no mezcla una caída anterior ya terminada", () => {
    assert.equal(clasificar(serie(40, 40, 0, 0, 0, 0, 0, 0, 3, 3, 3, 0), T0).desde, 3);
  });
  it("todo el nodo a la vez es corte, aunque a alguno le quede un cliente o se pierda el contacto", () => {
    const c = clasificar(serie(20, 20, 0), T0, [serie(9, 9, 1), serie(7, 7, -1), serie(0, 0, 0)]);
    assert.deepEqual([c.nodo, c.descarte], [{ total: 2, cayeron: 2 }, "corte_nodo"]);
  });
  it("si otro AP del nodo sigue, o no hay con quién comparar, no es corte", () => {
    assert.equal(clasificar(serie(20, 20, 0), T0, [serie(9, 9, 0), serie(7, 7, 6)]).descarte, null);
    assert.equal(clasificar(serie(20, 20, 0), T0, []).descarte, null);
  });
  it("5 de 6 AP a la vez es corte; 3 de 4 no; una gradual no se compara con el nodo", () => {
    const cae = serie(9, 9, 0), sigue = serie(9, 9, 9);
    assert.equal(clasificar(serie(20, 20, 0), T0, [cae, cae, cae, cae, sigue]).descarte, "corte_nodo");
    assert.equal(clasificar(serie(20, 20, 0), T0, [cae, cae, sigue]).descarte, null);
    assert.equal(clasificar(lento(8, 7, 6, 4, 2, 1), T0, [cae, cae]).descarte, null);
  });
  it("con menos de 3 clientes no se avisa", () => {
    assert.equal(clasificar(serie(2, 2, 0), T0).descarte, "pocos_clientes");
    assert.equal(clasificar(serie(3, 3, 0), T0).descarte, null);
  });
});

describe("armarMensaje", () => {
  const base = { mac: "00:AA", nombre: "AP_1", torre: "NORTE", ceroDesde: T0, modo: "gradual", desde: 8, duracionMs: 349 * 60000, nodo: { total: 0, cayeron: 0 } };
  it("uno solo: nombre en el título, hora de Buenos Aires, enlace y nombre sin formato", () => {
    const c = armarMensaje([base], { url: "http://vigia/" });
    assert.equal(c.titulo, "AP_1 quedó en 0 clientes");
    assert.match(c.texto, /^\*\*Pérdida gradual hasta 0\*\*\n\[AP\\_1\]\(http:\/\/vigia\/ap\/00%3AAA\) · nodo NORTE · en 0 desde 29\/12,? 12:00\nTenía 8 clientes; los perdió en 5 h 49 min\.$/);
  });
  it("de golpe dice qué pasó con el resto del nodo; sin identidad usa la MAC", () => {
    const g = { ...base, modo: "golpe", desde: 3 };
    const c = armarMensaje([base, { ...g, mac: "00:BB", nombre: undefined, torre: undefined }, { ...g, nodo: { total: 3, cayeron: 1 } }, { ...g, nodo: { total: 2, cayeron: 0 } }]);
    assert.equal(c.titulo, "4 AP en 0 clientes (2 nodos)");
    assert.match(c.texto, /\*\*Caída de golpe a 0\*\*\n00:BB · nodo sin dato/);
    assert.match(c.texto, /sin otros AP con clientes/);
    assert.match(c.texto, /también cayó 1 de los otros 3 AP del nodo/);
    assert.match(c.texto, /los otros 2 AP del nodo no cayeron/);
  });
  it("con muchos AP no pasa el límite de Discord y cuenta los que faltan", () => {
    const c = armarMensaje(Array.from({ length: 60 }, (_, i) => ({ ...base, mac: `00:${i}`, nombre: `AP${i}-NOMBRE-BASTANTE-LARGO`, modo: i % 2 ? "golpe" : "gradual" })), { url: "http://10.10.131.114:8081" });
    assert.ok(c.texto.length < 4096);
    assert.match(c.texto, /Y 40 AP más\.$/);
  });
});

describe("crearDiscord", () => {
  const W = "https://discord.com/api/webhooks/1/secreto";
  it("sin configurar queda apagado y una dirección que no es de Discord se rechaza sin mostrarla", () => {
    assert.equal(crearDiscord({}), null);
    for (const u of ["http://discord.com/api/webhooks/1/secreto", "https://otro.com/api/webhooks/1/secreto", "secreto"]) {
      assert.throws(() => crearDiscord({ DISCORD_WEBHOOK_URL: u }), (e) => !e.message.includes("secreto"));
    }
  });
  it("publica sin menciones y un rechazo es un error sin la dirección", async () => {
    let pedido, estado = 200;
    const pedir = async (url, op) => { pedido = { url: String(url), ...JSON.parse(op.body) }; return new Response("{}", { status: estado }); };
    const d = crearDiscord({ DISCORD_WEBHOOK_URL: ` ${W} ` }, pedir);
    await d.enviar({ titulo: "t", texto: "x" });
    assert.equal(pedido.url, `${W}?wait=true`);
    assert.deepEqual([pedido.username, pedido.allowed_mentions, pedido.embeds[0].title, pedido.embeds[0].description], ["Vigía", { parse: [] }, "t", "x"]);
    estado = 429;
    await assert.rejects(d.enviar({ titulo: "t", texto: "x" }), { message: "Discord respondió 429" });
  });
});

describe("crearAvisador", () => {
  const armar = ({ enviar, guardado = null } = {}) => {
    const enviados = [];
    const vistas = new Map();
    const repos = {
      doc: guardado, leerEstadoAvisos: async () => repos.doc, guardarEstadoAvisos: async (d) => { repos.doc = structuredClone(d); },
      leerIdentidades: async () => ["A", "B", "C", "NEG"].map((m) => ({ _id: m, nombre: `AP-${m}`, torre: m === "C" ? "U" : "T" })),
      leerSeriesAp: async (macs) => new Map(macs.map((m) => [m, vistas.get(m) ?? []])),
    };
    const canal = { enviar: enviar ?? (async (c) => { enviados.push(c); }) };
    const a = crearAvisador({ canal, repos, leerConfig: async () => ({ excluidos: ["neg"] }), logger: callado });
    const ronda = async (i, aps, salud = "normal", extra = {}) => {
      for (const x of aps) vistas.set(x.mac, [...(vistas.get(x.mac) ?? []), { ts: T0 + i * R, clientes: x.clientesOnline, enLinea: x.enLinea }]);
      await a.procesar({ ts: T0 + i * R, aps, ...extra }, salud); await a.esperar(); };
    return { enviados, repos, ronda };
  };
  it("avisa una vez, y un reinicio no lo repite", async () => {
    const x = armar();
    await x.ronda(0, [ap("A", 3), ap("NEG", 3)]);
    for (let i = 1; i <= 12; i++) await x.ronda(i, [ap("A", 0), ap("NEG", 0)]);
    assert.deepEqual(x.enviados.map((c) => c.titulo), ["AP-A quedó en 0 clientes"]);
    const y = armar({ guardado: x.repos.doc });
    for (let i = 13; i <= 30; i++) await y.ronda(i, [ap("A", 0)]);
    assert.equal(y.enviados.length, 0);
  });
  it("entre un mensaje y el siguiente hay una pausa", async () => {
    const x = armar();
    await x.ronda(0, [ap("A", 3), ap("B", 3), ap("C", 3)]);
    for (let i = 1; i <= 20; i++) await x.ronda(i, [ap("A", 0), ap("B", i > 14 ? 0 : 3), ap("C", i > 2 ? 0 : 3)]);
    assert.deepEqual(x.enviados.map((c) => c.titulo), ["AP-A quedó en 0 clientes", "AP-C quedó en 0 clientes", "AP-B quedó en 0 clientes"]);
  });
  it("si cae todo el nodo a la vez no manda nada y no lo vuelve a mirar; el AP de otro nodo sí sale", async () => {
    const x = armar();
    await x.ronda(0, [ap("A", 3), ap("B", 8), ap("C", 3), ap("NEG", 5)]);
    for (let i = 1; i <= 12; i++) await x.ronda(i, [ap("A", 0), ap("B", 0), ap("C", 0), ap("NEG", 5)]);
    assert.deepEqual(x.enviados.map((c) => c.titulo), ["AP-C quedó en 0 clientes"]);
    assert.equal(x.repos.doc.aps.A.avisado, true);
  });
  it("si el envío falla reintenta con espera y no lo da por avisado", async () => {
    let n = 0;
    const x = armar({ enviar: async () => { if (++n < 3) throw new Error("discord"); } });
    await x.ronda(0, [ap("A", 3)]);
    for (let i = 1; i <= 7; i++) await x.ronda(i, [ap("A", 0)]);
    assert.equal(n, 2);
    for (let i = 8; i <= 40; i++) await x.ronda(i, [ap("A", 0)]);
    assert.equal(n, 3);
  });
  it("un hueco, una ronda ciega o en duda no avisan", async () => {
    const x = armar();
    await x.ronda(0, [ap("A", 3)]);
    await x.ronda(1, [ap("A", 0)], "duda_cnmaestro");
    await x.ronda(6, [ap("A", 0)], "ceguera");
    await x.ronda(7, [ap("A", 0)], "normal", { hueco: true });
    await x.ronda(8, [ap("A", 0)], null);
    assert.equal(x.enviados.length, 0);
    await x.ronda(9, [ap("A", 0)]);
    assert.equal(x.enviados.length, 1);
  });
  it("un error propio no llega al colector y no cambia lo que devuelve el motor", async () => {
    const a = crearAvisador({ canal: {}, repos: { leerEstadoAvisos: async () => { throw new Error("base"); } }, leerConfig: async () => ({}), logger: callado });
    assert.deepEqual(await rondaConAvisos(async () => ({ salud: "normal" }), a)({ ts: T0, aps: [] }), { salud: "normal" });
    const motor = async () => 1;
    assert.equal(rondaConAvisos(motor, null), motor);
  });
});
