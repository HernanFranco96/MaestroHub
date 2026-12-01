import test from "node:test";
import assert from "node:assert/strict";
import { motivoFrecuente, textoPedidoAp, textoPedidoTorre } from "./pedido.js";

// Hora de Buenos Aires (UTC-3 fijo), sin depender de la zona de quien corre las pruebas.
const T = (d, m, h, mi) => Date.UTC(2026, m - 1, d, h + 3, mi);
const periodo = { desde: T(23, 11, 0, 0), hasta: T(30, 11, 23, 59) + 59999 };
const ap = { mac: "00:04:56:27:0D:C1", nombre: "AP118-TPP-AGUAS", ip: "10.26.128.118", modelo: "ePMP3000 (ROW/ETSI)", firmware: "5.11.1", torre: "Aguas", red: "Esquel" };
const INTERF = { clave: "interferencia", texto: "Interferencia o canal saturado" };
const SINRESP = { clave: "sin_respuesta", texto: "AP sin respuesta" };

// 9 alarmas del AP118: [inicio, antes, ahora, min, gravedad]. Pérdidas por AP (antes − (min ?? ahora)): 230 en total.
const filas = [
  [T(30, 11, 13, 50), 41, 25, 25, "media"], [T(29, 11, 16, 17), 34, 13, 13, "alta"], [T(28, 11, 10, 0), 50, 30, 30, "media"],
  [T(27, 11, 9, 5), 40, 20, 20, "media"], [T(26, 11, 8, 0), 30, 10, 10, "info"], [T(25, 11, 8, 0), 60, 40, 40, "media"],
  [T(24, 11, 8, 0), 55, 40, 40, "media"], [T(24, 11, 7, 0), 20, 0, 0, "media"], [T(23, 11, 7, 0), 100, 90, 22, "media"],
];
const alarmas = filas.map(([ts, antes, ahora, min, gravedad], i) => ({
  id: `a${i}`, torre: "Aguas", red: "Esquel", nombre: ap.nombre, macs: [ap.mac], inicioTs: ts, finTs: null,
  clientesAntes: antes, clientesAhora: ahora, clientesPerdidos: antes - min, estado: "cerrado", tipo: "caida_clientes", gravedad,
  motivo: i < 5 ? INTERF : SINRESP, causa: i < 4 ? "radio_ap" : null,
  aps: [{ eventoId: `e${i}`, mac: ap.mac, nombre: ap.nombre, antes, ahora, min }],
}));

test("textoPedidoAp sigue el ejemplo de la spec", () => {
  // alarmas en desorden: el texto las ordena por inicio descendente
  const txt = textoPedidoAp({ ap, alarmas: [...alarmas].reverse(), periodo, origen: "http://10.10.131.114:8081" });
  const l = txt.split("\n");
  assert.equal(l[0], "Pedido de revisión — AP118-TPP-AGUAS (torre Aguas, red Esquel)");
  assert.equal(l[1], "IP 10.26.128.118 · ePMP3000 (ROW/ETSI) · firmware 5.11.1 · MAC 00:04:56:27:0D:C1");
  assert.equal(l[2], "Período: 23/11 – 30/11 · 9 alarmas · 230 clientes afectados en total");
  assert.equal(l[3], "Motivo probable más frecuente: Interferencia o canal saturado (5 de 9)");
  assert.equal(l[4], "Clasificación del NOC: Radio / AP (4), sin clasificar (5)");
  assert.equal(l[5], "Últimas: 30/11 13:50 (41 → 25, Media) · 29/11 16:17 (34 → 13, Alta) · 28/11 10:00 (50 → 30, Media) · 27/11 09:05 (40 → 20, Media) · 26/11 08:00 (30 → 10, Info)");
  // La página de Alarmas toma las fechas como AAAA-MM-DD: con ms las ignora y mostraría todo.
  const url = `http://10.10.131.114:8081/alarmas?mac=${encodeURIComponent(ap.mac)}&desde=2026-11-23&hasta=2026-11-30`;
  assert.equal(l[6], `Ver en Vigía: ${url}`);
  assert.equal(l.length, 7);
});

test("textoPedidoAp sin alarmas ni datos de identidad", () => {
  const txt = textoPedidoAp({ ap: { mac: "AA:BB" }, alarmas: [], periodo, origen: "http://x" });
  assert.match(txt, /^Pedido de revisión — AA:BB\n/);
  assert.match(txt, /0 alarmas · 0 clientes afectados en total/);
  assert.match(txt, /MAC AA:BB/);
  assert.doesNotMatch(txt, /Motivo probable|Últimas|Clasificación/);
});

test("textoPedidoAp: una alarma va en singular; los datos nulos no suman ni inventan", () => {
  const una = [{ ...alarmas[0], aps: [{ mac: ap.mac, antes: 5, ahora: null, min: null }], motivo: null, causa: null }];
  const txt = textoPedidoAp({ ap, alarmas: una, periodo, origen: "http://x" });
  assert.match(txt, /1 alarma · 0 clientes afectados/);
  assert.match(txt, /\(5 → \?, Media\)/);
  assert.doesNotMatch(txt, /Motivo probable/);
});

function torre25() {
  const aps = Array.from({ length: 25 }, (_, i) => ({ mac: `M${String(i).padStart(2, "0")}`, nombre: `AP${i}`, ip: `10.0.0.${i}`, torre: "Aguas", red: "Esquel" }));
  // el AP i tiene 25 − i alarmas: de más a menos
  const lista = [];
  aps.forEach((a, i) => {
    for (let k = 0; k < 25 - i; k++) {
      lista.push({ id: `${a.mac}-${k}`, torre: "Aguas", red: "Esquel", macs: [a.mac], inicioTs: T(1 + (k % 28), 11, 10, i), clientesPerdidos: 2, gravedad: "alta", motivo: SINRESP, causa: null, aps: [{ mac: a.mac, antes: 10, ahora: 8, min: 8 }] });
    }
  });
  return { aps, lista };
}

test("textoPedidoTorre lista hasta 20 AP y dice «y 5 más»", () => {
  const { aps, lista } = torre25();
  const txt = textoPedidoTorre({ torre: "Aguas", aps, alarmas: lista, periodo, origen: "http://h" });
  const l = txt.split("\n");
  assert.equal(l[0], "Pedido de revisión — torre Aguas (red Esquel)");
  assert.equal(l[1], `Período: 23/11 – 30/11 · ${lista.length} alarmas · ${lista.length * 2} clientes afectados en total`);
  const i = l.indexOf("AP afectados (25):");
  assert.ok(i > 0);
  assert.equal(l[i + 1], "- AP0 · IP 10.0.0.0 · 25 alarmas");
  assert.equal(l[i + 20], "- AP19 · IP 10.0.0.19 · 6 alarmas");
  assert.equal(l[i + 21], "… y 5 más");
  assert.match(txt, /Motivo probable más frecuente: AP sin respuesta \(\d+ de \d+\)/);
  assert.match(txt, /\nVer en Vigía: http:\/\/h\/alarmas\?torre=Aguas&desde=2026-11-23&hasta=2026-11-30$/);
});

test("textoPedidoTorre con 20 AP o menos no dice «y N más»; el enlace codifica la torre", () => {
  const { aps, lista } = torre25();
  const txt = textoPedidoTorre({ torre: "Cerro Nevado & Co", aps: aps.slice(0, 20), alarmas: lista.filter((a) => Number(a.macs[0].slice(1)) < 20), periodo, origen: "http://h" });
  assert.doesNotMatch(txt, /y \d+ más/);
  assert.match(txt, /alarmas\?torre=Cerro%20Nevado%20%26%20Co&/);
});

test("motivoFrecuente devuelve la moda con su cuenta, o null sin motivos", () => {
  assert.deepEqual(motivoFrecuente([{ motivo: { clave: "gps", texto: "GPS" } }, { motivo: { clave: "gps", texto: "GPS" } }, { motivo: { clave: "dfs", texto: "DFS" } }]),
    { clave: "gps", texto: "GPS", n: 2 });
  assert.equal(motivoFrecuente([{}, { motivo: null }]), null);
  assert.equal(motivoFrecuente(undefined), null);
});

test("el motivo de una alarma de torre no arrastra el conteo «N de M AP:»", () => {
  const motivo = { clave: "sin_motivo", texto: "6 de 13 AP: Sin motivo visible" };
  const m = motivoFrecuente([{ motivo }, { motivo }]);
  assert.equal(m.texto, "Sin motivo visible");
  assert.equal(m.n, 2);
  assert.equal(m.clave, "sin_motivo");
});

test("las fechas del pedido salen en hora de Buenos Aires aunque el navegador esté en otra zona", () => {
  // 31/12 23:30 en Buenos Aires = 01/01 02:30 UTC: en UTC cambiaría día, mes y año del enlace
  const ts = Date.UTC(2027, 0, 1, 2, 30);
  const txt = textoPedidoAp({ ap, alarmas: [{ ...alarmas[0], inicioTs: ts }], periodo: { desde: ts, hasta: ts }, origen: "http://x" });
  assert.match(txt, /Período: 31\/12 – 31\/12/);
  assert.match(txt, /Últimas: 31\/12 23:30/);
  assert.match(txt, /desde=2026-12-31&hasta=2026-12-31/);
});
