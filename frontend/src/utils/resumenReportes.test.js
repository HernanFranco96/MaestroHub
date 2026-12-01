import test from "node:test";
import { ba } from "./horaBA.test-util.js";
import assert from "node:assert/strict";
import {
  cargarAlarmasPedido, cargarAlarmasPedidoConTope, fechaConAnio, enlaceAlarmas, entradaPedidoAp, entradaPedidoTorre, estadoDeUrl, filasHoras, filasReparto, filasVisibles,
  fechaCorta, MAX_PAGINAS_PEDIDO, miles, porcentaje, textoMotivo, rangoDeEstado, redesDeAps, urlAlarmasPedido, urlDeEstado, urlResumen,
} from "./resumenReportes.js";
import { textoPedidoAp, textoPedidoTorre } from "./pedido.js";

const ahora = ba(2026, 10, 30, 15, 42);

test("estadoDeUrl: por defecto resumen y 7 días; ignora fechas fuera de personalizado", () => {
  assert.deepEqual(estadoDeUrl(""), { vista: "resumen", periodo: "7d", desde: "", hasta: "", red: "" });
  assert.deepEqual(estadoDeUrl("?periodo=raro&desde=2026-11-01"), { vista: "resumen", periodo: "7d", desde: "", hasta: "", red: "" });
  assert.deepEqual(estadoDeUrl("?vista=avanzado&periodo=personalizado&desde=2026-11-01&hasta=2026-11-10&red=Esquel"),
    { vista: "avanzado", periodo: "personalizado", desde: "2026-11-01", hasta: "2026-11-10", red: "Esquel" });
});

test("estadoDeUrl: una torre sin vista abre el análisis avanzado; con vista explícita se respeta", () => {
  assert.equal(estadoDeUrl("?torre=Aguas").vista, "avanzado");
  assert.equal(estadoDeUrl("?torre=Aguas&vista=resumen").vista, "resumen");
  assert.equal(estadoDeUrl("?torre=").vista, "resumen");
  assert.equal(estadoDeUrl("?periodo=30d").vista, "resumen");
});

test("urlDeEstado omite lo que vale por defecto y es la inversa de estadoDeUrl", () => {
  assert.equal(urlDeEstado({ vista: "resumen", periodo: "7d", desde: "", hasta: "", red: "" }), "");
  const e = { vista: "resumen", periodo: "personalizado", desde: "2026-11-01", hasta: "2026-11-10", red: "Gran Esquel" };
  assert.deepEqual(estadoDeUrl(`?${urlDeEstado(e)}`), e);
  assert.equal(urlDeEstado({ vista: "avanzado", periodo: "30d", red: "" }, { torre: "Aguas" }), "vista=avanzado&periodo=30d&torre=Aguas");
  // Las fechas de un personalizado anterior no quedan en un atajo
  assert.equal(urlDeEstado({ vista: "resumen", periodo: "hoy", desde: "2026-11-01", hasta: "2026-11-10", red: "" }), "periodo=hoy");
});

test("rangoDeEstado: atajos con rangoPeriodo; personalizado valida fechas y 90 días", () => {
  assert.deepEqual(rangoDeEstado({ periodo: "7d" }, ahora), { desde: ba(2026, 10, 24), hasta: ba(2026, 10, 30, 23, 59, 59, 999) });
  assert.deepEqual(rangoDeEstado({ periodo: "hoy" }, ahora).desde, ba(2026, 10, 30));
  assert.deepEqual(rangoDeEstado({ periodo: "personalizado", desde: "2026-11-01", hasta: "2026-11-02" }, ahora),
    { desde: ba(2026, 10, 1), hasta: ba(2026, 10, 2, 23, 59, 59, 999) });
  assert.match(rangoDeEstado({ periodo: "personalizado", desde: "2026-01-01", hasta: "2026-11-02" }, ahora).error, /90 días/);
  assert.ok(rangoDeEstado({ periodo: "personalizado", desde: "", hasta: "" }, ahora).error);
});

test("urlResumen y urlAlarmasPedido llevan la red solo si hay", () => {
  assert.equal(urlResumen({ desde: 1, hasta: 2, red: "" }), "/api/reportes/resumen?desde=1&hasta=2");
  assert.equal(urlResumen({ desde: 1, hasta: 2, red: "Esquel" }), "/api/reportes/resumen?desde=1&hasta=2&red=Esquel");
  assert.equal(urlAlarmasPedido({ mac: "AA:BB", desde: 1, hasta: 2 }), "/api/alarmas?agrupar=1&mac=AA%3ABB&desde=1&hasta=2");
  assert.equal(urlAlarmasPedido({ torre: "Cerro & Co", desde: 1, hasta: 2, red: "R" }, 3), "/api/alarmas?agrupar=1&torre=Cerro+%26+Co&desde=1&hasta=2&red=R&pagina=3");
});

test("enlaceAlarmas usa fechas AAAA-MM-DD locales, como la página de Alarmas", () => {
  const desde = ba(2026, 10, 24);
  const hasta = ba(2026, 10, 30, 23, 59, 59, 999);
  assert.equal(enlaceAlarmas({ torre: "Iglesia Adoración", desde, hasta }), "/alarmas?torre=Iglesia+Adoraci%C3%B3n&desde=2026-11-24&hasta=2026-11-30");
  assert.equal(enlaceAlarmas({ mac: "00:04", desde, hasta, red: "Esquel" }), "/alarmas?mac=00%3A04&desde=2026-11-24&hasta=2026-11-30&red=Esquel");
});

test("filasVisibles: top 15 y cuántas quedan ocultas; con todas, la lista entera", () => {
  const l = Array.from({ length: 40 }, (_, i) => i);
  assert.deepEqual(filasVisibles(l, false), { filas: l.slice(0, 15), ocultas: 25 });
  assert.deepEqual(filasVisibles(l, true), { filas: l, ocultas: 0 });
  assert.deepEqual(filasVisibles(l.slice(0, 3), false), { filas: [0, 1, 2], ocultas: 0 });
  assert.deepEqual(filasVisibles(null, false), { filas: [], ocultas: 0 });
});

test("filasReparto: % del total y ancho relativo al mayor; etiqueta de respaldo", () => {
  const f = filasReparto([{ causa: "radio_ap", n: 4 }, { causa: "zzz", n: 1 }], "causa", (c) => (c === "radio_ap" ? "Radio / AP" : null), 10);
  assert.deepEqual(f, [
    { clave: "radio_ap", etiqueta: "Radio / AP", n: 4, pct: 40, ancho: 100 },
    { clave: "zzz", etiqueta: "zzz", n: 1, pct: 10, ancho: 25 },
  ]);
  assert.equal(porcentaje(3, 0), 0);
});

test("filasHoras: 24 barras con rótulo cada 3 h; sin alarmas todo en cero", () => {
  const h = new Array(24).fill(0);
  h[13] = 4; h[2] = 2;
  const f = filasHoras(h);
  assert.equal(f.length, 24);
  assert.deepEqual(f[13], { hora: 13, n: 4, alto: 100, rotulo: "" });
  assert.deepEqual(f[2], { hora: 2, n: 2, alto: 50, rotulo: "" });
  assert.deepEqual(f.filter((x) => x.rotulo).map((x) => x.rotulo), ["0 h", "3 h", "6 h", "9 h", "12 h", "15 h", "18 h", "21 h"]);
  assert.ok(filasHoras(undefined).every((x) => x.n === 0 && x.alto === 0));
});

test("redesDeAps: sin repetir ni vacías, ordenadas", () => {
  assert.deepEqual(redesDeAps([{ red: "Trevelin" }, { red: null }, { red: "Esquel" }, { red: "Trevelin" }]), ["Esquel", "Trevelin"]);
});

test("cargarAlarmasPedido junta páginas, para en la última y saca las prolongadas", async () => {
  const pedidos = [];
  const fila = (i, prolongado = false) => ({ id: i, prolongado });
  const paginas = [Array.from({ length: 50 }, (_, i) => fila(i, i === 0)), [fila(50), fila(51)]];
  const pedir = async (url) => { pedidos.push(url); const p = Number(new URLSearchParams(url.split("?")[1]).get("pagina") ?? 1); return { total: 52, filas: paginas[p - 1] }; };
  const r = await cargarAlarmasPedido({ mac: "AA", desde: 1, hasta: 2 }, pedir);
  assert.equal(pedidos.length, 2);
  assert.equal(r.length, 51);
  assert.ok(r.every((a) => !a.prolongado));
});

test("cargarAlarmasPedido no pasa del tope de páginas aunque el total no venga", async () => {
  let n = 0;
  const pedir = async () => { n++; return { total: null, filas: Array.from({ length: 50 }, (_, i) => ({ id: `${n}-${i}` })) }; };
  const r = await cargarAlarmasPedido({ torre: "T", desde: 1, hasta: 2 }, pedir);
  assert.equal(n, MAX_PAGINAS_PEDIDO);
  assert.equal(r.length, 50 * MAX_PAGINAS_PEDIDO);
});

const periodo = { desde: ba(2026, 10, 24), hasta: ba(2026, 10, 30, 23, 59, 59, 999) };
const identidad = [
  { mac: "00:04:56:AA:00:01", nombre: "AP1", ip: "10.0.0.1", modelo: "ePMP3000", firmware: "5.11", torre: "Aguas", red: "Esquel" },
  { mac: "00:04:56:AA:00:02", nombre: "AP2", ip: "10.0.0.2", modelo: "ePMP3000", firmware: "5.11", torre: "Aguas", red: "Esquel" },
];
// MAC en minúsculas en la vista: tiene que coincidir igual con la identidad.
const alarmas = [
  { inicioTs: ba(2026, 10, 29, 10), torre: "Aguas", red: "Esquel", gravedad: "alta", clientesPerdidos: 30, motivo: { clave: "canal", texto: "Canal" },
    macs: ["00:04:56:aa:00:01", "00:04:56:aa:00:02", "00:04:56:aa:00:99"],
    aps: [{ mac: "00:04:56:aa:00:01", antes: 20, ahora: 5, min: null }, { mac: "00:04:56:aa:00:02", antes: 15, ahora: 0, min: 0 }] },
  { inicioTs: ba(2026, 10, 28, 10), torre: "Aguas", red: "Esquel", gravedad: "media", clientesPerdidos: 7, motivo: { clave: "canal", texto: "Canal" },
    macs: ["00:04:56:aa:00:01"], aps: [{ mac: "00:04:56:aa:00:01", antes: 10, ahora: 3, min: 3 }] },
];

test("entradaPedidoAp une la identidad de /api/aps y el texto cuenta los clientes de ese AP", () => {
  const e = entradaPedidoAp({ fila: { mac: "00:04:56:aa:00:01", nombre: "AP1", torre: "Aguas" }, aps: identidad, alarmas, periodo, origen: "http://h" });
  assert.equal(e.ap.ip, "10.0.0.1");
  const txt = textoPedidoAp(e);
  assert.match(txt, /^Pedido de revisión — AP1 \(torre Aguas, red Esquel\)\nIP 10\.0\.0\.1 · ePMP3000 · firmware 5\.11 · MAC 00:04:56:AA:00:01\n/);
  assert.match(txt, /2 alarmas · 22 clientes afectados en total/);
});

test("entradaPedidoAp sin identidad usa la fila del ranking", () => {
  const e = entradaPedidoAp({ fila: { mac: "aa:bb", nombre: "Viejo", torre: "T" }, aps: identidad, alarmas: [], periodo, origen: "http://h" });
  assert.deepEqual(e.ap, { mac: "AA:BB", nombre: "Viejo", torre: "T" });
});

test("entradaPedidoTorre lista los AP de las alarmas con identidad; el que /api/aps no trae (lista negra) no", () => {
  const e = entradaPedidoTorre({ torre: "Aguas", aps: identidad, alarmas, periodo, origen: "http://h" });
  assert.deepEqual(e.aps.map((a) => a.mac), ["00:04:56:AA:00:01", "00:04:56:AA:00:02"]);
  const txt = textoPedidoTorre(e);
  assert.match(txt, /AP afectados \(2\):\n- AP1 · IP 10\.0\.0\.1 · 2 alarmas\n- AP2 · IP 10\.0\.0\.2 · 1 alarma\n/);
  assert.match(txt, /2 alarmas · 37 clientes afectados en total/);
});

test("miles, fechaCorta y textoMotivo", () => {
  assert.equal(miles(4100), "4.100");
  assert.equal(miles(null), "0");
  assert.equal(fechaCorta(ba(2026, 10, 30, 13, 5)), "30/11 13:05");
  assert.equal(fechaCorta(0), "sin dato");
  assert.equal(textoMotivo({ clave: "sin_respuesta", texto: "AP sin respuesta" }), "AP sin respuesta");
  assert.equal(textoMotivo({ clave: "canal", texto: null }), "canal");
  assert.equal(textoMotivo({ clave: "sin_motivo", texto: null }), "sin motivo probable");
  assert.equal(textoMotivo(null), "sin motivo probable");
});

test("cargarAlarmasPedidoConTope avisa del tope solo si quedaban alarmas", async () => {
  const llena = (n) => Array.from({ length: 50 }, (_, i) => ({ id: `${n}-${i}` }));
  // 600 alarmas: se corta en 500
  let r = await cargarAlarmasPedidoConTope({ torre: "T", desde: 1, hasta: 2 }, async (url) => ({ total: 600, filas: llena(url) }));
  assert.equal(r.tope, true);
  assert.equal(r.alarmas.length, 500);
  // justo 500: no hay más, no hay aviso
  r = await cargarAlarmasPedidoConTope({ torre: "T", desde: 1, hasta: 2 }, async (url) => ({ total: 500, filas: llena(url) }));
  assert.equal(r.tope, false);
  // pocas: sin aviso
  r = await cargarAlarmasPedidoConTope({ torre: "T", desde: 1, hasta: 2 }, async () => ({ total: 3, filas: [{ id: 1 }, { id: 2 }, { id: 3 }] }));
  assert.equal(r.tope, false);
});

test("fechaConAnio muestra día, mes y año", () => {
  assert.equal(fechaConAnio(ba(2026, 10, 3, 9)), "03/11/2026");
});

test("fechaConAnio y fechaCorta usan la hora de Buenos Aires, no la del navegador", () => {
  const ts = Date.UTC(2026, 11, 1, 2, 5); // 23:05 del 30/11 en Buenos Aires
  assert.equal(fechaConAnio(ts), "30/11/2026");
  assert.equal(fechaCorta(ts), "30/11 23:05");
});
