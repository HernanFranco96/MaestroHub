import test from "node:test";
import assert from "node:assert/strict";
import {
  ESTADOS_AP, contarPorEstado, estadoApsDeUrl, estadoCabeceraAp, filtrarAps, filtrarApsNoc, opcionesFiltro, ordenarApsNoc, ordenSiguiente, paginarAps, resumenCabeceraAp, sortAria,
  urlDeEstadoAps,
} from "./aps.js";

const lista = [
  { mac: "AA:BB:CC:00:00:01", nombre: "Torre Norte AP1", ip: "10.0.0.1", torre: "Norte", red: "Centro", modelo: "ePMP 3000" },
  { mac: "AA:BB:CC:00:00:02", nombre: null, ip: null, torre: "Sur", red: "Centro", modelo: "ePMP Force" },
];

test("filtrarAps sin texto devuelve todo", () => {
  assert.equal(filtrarAps(lista, "  ").length, 2);
});

test("filtrarAps busca por nombre, MAC, torre o modelo sin distinguir mayúsculas", () => {
  assert.deepEqual(filtrarAps(lista, "norte").map((a) => a.mac), ["AA:BB:CC:00:00:01"]);
  assert.deepEqual(filtrarAps(lista, "aa:bb:cc:00:00:02").map((a) => a.torre), ["Sur"]);
  assert.equal(filtrarAps(lista, "force").length, 1);
  assert.equal(filtrarAps(lista, "centro").length, 2);
});

test("filtrarAps exige todas las palabras y tolera campos nulos", () => {
  assert.equal(filtrarAps(lista, "centro sur").length, 1);
  assert.equal(filtrarAps(lista, "centro nada").length, 0);
  assert.deepEqual(filtrarAps(null, "x"), []);
});

// ---- Vista operativa de APs (bloque 4) ----
const noc = [
  { mac: "M1", nombre: "Zeta", ip: "10.0.0.9", torre: "Norte", red: "Esquel", estado: "en_linea", clientes: 5, alarmas7d: 0 },
  { mac: "M2", nombre: "Beta", ip: "10.0.0.2", torre: "Sur", red: "Trevelin", estado: "sin_contacto", clientes: null, alarmas7d: 2 },
  { mac: "M3", nombre: "Alfa", ip: "10.0.0.3", torre: "Norte", red: "Esquel", estado: "alarma", clientes: 30, alarmas7d: 9 },
  { mac: "M4", nombre: null, ip: null, torre: null, red: "Esquel", estado: "sin_datos", clientes: null, alarmas7d: 0 },
  { mac: "M5", nombre: "Alfa2", ip: "10.0.0.5", torre: "Norte", red: "Esquel", estado: "alarma", clientes: 12, alarmas7d: 1 },
];
const macs = (l) => l.map((a) => a.mac);

test("ordenarApsNoc por defecto: alarma, sin contacto y el resto por nombre", () => {
  assert.deepEqual(macs(ordenarApsNoc(noc, {})), ["M3", "M5", "M2", "M1", "M4"]);
});

test("ordenarApsNoc por columna: texto, número, sentido y nulos siempre al final; no muta", () => {
  const copia = [...noc];
  assert.deepEqual(macs(ordenarApsNoc(noc, { columna: "nombre", sentido: "asc" })), ["M3", "M5", "M2", "M1", "M4"]);
  assert.deepEqual(macs(ordenarApsNoc(noc, { columna: "nombre", sentido: "desc" })), ["M1", "M2", "M5", "M3", "M4"]);
  assert.deepEqual(macs(ordenarApsNoc(noc, { columna: "clientes", sentido: "desc" })), ["M3", "M5", "M1", "M2", "M4"]);
  assert.deepEqual(macs(ordenarApsNoc(noc, { columna: "clientes", sentido: "asc" })), ["M1", "M5", "M3", "M2", "M4"]);
  assert.deepEqual(macs(ordenarApsNoc(noc, { columna: "alarmas7d", sentido: "desc" })).slice(0, 2), ["M3", "M2"]);
  assert.deepEqual(macs(ordenarApsNoc(noc, { columna: "estado", sentido: "asc" })), ["M3", "M5", "M2", "M1", "M4"]);
  assert.deepEqual(noc, copia);
});

test("filtrarApsNoc: texto en nombre, MAC o IP; red, torre y estado exactos; combinados", () => {
  assert.deepEqual(macs(filtrarApsNoc(noc, { q: "alfa" })), ["M3", "M5"]);
  assert.deepEqual(macs(filtrarApsNoc(noc, { q: "10.0.0.2" })), ["M2"]);
  assert.deepEqual(macs(filtrarApsNoc(noc, { q: "m4" })), ["M4"]);
  assert.deepEqual(macs(filtrarApsNoc(noc, { red: "Trevelin" })), ["M2"]);
  assert.deepEqual(macs(filtrarApsNoc(noc, { torre: "Norte", estado: "alarma" })), ["M3", "M5"]);
  assert.deepEqual(macs(filtrarApsNoc(noc, { q: "alfa", torre: "Norte", estado: "en_linea" })), []);
  assert.equal(filtrarApsNoc(noc, { q: " ", red: "", torre: "", estado: "" }).length, 5);
  assert.equal(filtrarApsNoc(noc).length, 5);
  assert.deepEqual(filtrarApsNoc(null, {}), []);
});

// ---- Estado de la URL, paginado y cabecera de la ficha (Task 5) ----

test("estadoApsDeUrl lee filtros, orden y página; descarta lo inválido", () => {
  assert.deepEqual(estadoApsDeUrl("?q=ap1&red=Esquel&torre=Aguas&estado=alarma&orden=clientes&sentido=desc&pagina=3"),
    { q: "ap1", red: "Esquel", torre: "Aguas", estado: "alarma", columna: "clientes", sentido: "desc", pagina: 3 });
  assert.deepEqual(estadoApsDeUrl(""), { q: "", red: "", torre: "", estado: "", columna: null, sentido: "asc", pagina: 1 });
  const malo = estadoApsDeUrl("?estado=raro&orden=_id&sentido=x&pagina=-2");
  assert.equal(malo.estado, "");
  assert.equal(malo.columna, null);
  assert.equal(malo.sentido, "asc");
  assert.equal(malo.pagina, 1);
  assert.equal(estadoApsDeUrl("?pagina=2.5").pagina, 1);
});

test("urlDeEstadoAps no escribe lo que vale por defecto y es inversa de estadoApsDeUrl", () => {
  assert.equal(urlDeEstadoAps(estadoApsDeUrl("")), "");
  const e = { q: "10.0 ", red: "Esquel", torre: "", estado: "sin_contacto", columna: "alarmas7d", sentido: "desc", pagina: 2 };
  const q = urlDeEstadoAps(e);
  assert.equal(q, "q=10.0+&red=Esquel&estado=sin_contacto&orden=alarmas7d&sentido=desc&pagina=2");
  assert.deepEqual(estadoApsDeUrl(`?${q}`), e);
  // Sin columna el sentido no se escribe: el orden por defecto no tiene sentido.
  assert.equal(urlDeEstadoAps({ ...e, columna: null, sentido: "desc", pagina: 1, q: "", red: "", estado: "" }), "");
});

test("ordenSiguiente: misma columna invierte; columna nueva arranca en su sentido natural", () => {
  assert.deepEqual(ordenSiguiente({ columna: null, sentido: "asc" }, "nombre"), { columna: "nombre", sentido: "asc" });
  assert.deepEqual(ordenSiguiente({ columna: "nombre", sentido: "asc" }, "nombre"), { columna: "nombre", sentido: "desc" });
  assert.deepEqual(ordenSiguiente({ columna: "nombre", sentido: "desc" }, "nombre"), { columna: "nombre", sentido: "asc" });
  // Cantidades: de mayor a menor primero.
  assert.deepEqual(ordenSiguiente({ columna: "nombre", sentido: "asc" }, "alarmas7d"), { columna: "alarmas7d", sentido: "desc" });
  assert.deepEqual(ordenSiguiente({ columna: null, sentido: "asc" }, "clientes"), { columna: "clientes", sentido: "desc" });
});

test("sortAria marca solo la columna ordenada", () => {
  assert.equal(sortAria({ columna: "ip", sentido: "asc" }, "ip"), "ascending");
  assert.equal(sortAria({ columna: "ip", sentido: "desc" }, "ip"), "descending");
  assert.equal(sortAria({ columna: "ip", sentido: "asc" }, "red"), "none");
  assert.equal(sortAria({ columna: null, sentido: "asc" }, "estado"), "none");
});

test("paginarAps corta de a 100 y ajusta una página fuera de rango", () => {
  const l = Array.from({ length: 250 }, (_, i) => ({ mac: `M${i}` }));
  const p1 = paginarAps(l, 1);
  assert.equal(p1.filas.length, 100);
  assert.deepEqual([p1.pagina, p1.paginas, p1.desde, p1.hasta, p1.total], [1, 3, 1, 100, 250]);
  const p3 = paginarAps(l, 3);
  assert.equal(p3.filas.length, 50);
  assert.deepEqual([p3.desde, p3.hasta], [201, 250]);
  assert.equal(p3.filas[0].mac, "M200");
  const lejos = paginarAps(l, 9);
  assert.equal(lejos.pagina, 3);
  const vacia = paginarAps([], 2);
  assert.deepEqual([vacia.pagina, vacia.paginas, vacia.desde, vacia.hasta, vacia.total, vacia.filas.length], [1, 1, 0, 0, 0, 0]);
  assert.equal(paginarAps(l, 1, 50).paginas, 5);
});

test("opcionesFiltro: valores distintos ordenados; la torre se acota a la red elegida", () => {
  assert.deepEqual(opcionesFiltro(noc, "red"), ["Esquel", "Trevelin"]);
  const aps = [
    { torre: "Sur", red: "A" }, { torre: "norte", red: "A" }, { torre: "Oeste", red: "B" }, { torre: null, red: "A" }, { torre: "Sur", red: "A" },
  ];
  assert.deepEqual(opcionesFiltro(aps, "torre"), ["norte", "Oeste", "Sur"]);
  assert.deepEqual(opcionesFiltro(aps, "torre", { red: "A" }), ["norte", "Sur"]);
  assert.deepEqual(opcionesFiltro(null, "red"), []);
});

test("ESTADOS_AP tiene texto para los cuatro estados, en el orden de gravedad", () => {
  assert.deepEqual(ESTADOS_AP.map((e) => e.clave), ["alarma", "sin_contacto", "en_linea", "sin_datos"]);
  assert.deepEqual(ESTADOS_AP.map((e) => e.texto), ["Con alarma", "Sin contacto", "En línea", "Sin datos"]);
});

test("resumenCabeceraAp: cuenta sin prolongadas, motivo por moda y última", () => {
  const al = [
    { id: "a1", inicioTs: 100, estado: "cerrado", motivo: { clave: "canal", texto: "Canal" } },
    { id: "a2", inicioTs: 300, estado: "cerrado", motivo: { clave: "interferencia", texto: "Interferencia" } },
    { id: "a3", inicioTs: 200, estado: "reconocido", motivo: { clave: "interferencia", texto: "Interferencia" } },
    { id: "a4", inicioTs: 900, estado: "abierto", prolongado: true, motivo: { clave: "canal", texto: "Canal" } },
  ];
  const r = resumenCabeceraAp(al);
  assert.equal(r.alarmas, 3);
  assert.deepEqual(r.motivo, { clave: "interferencia", texto: "Interferencia", n: 2 });
  assert.deepEqual(r.ultima, { id: "a2", inicioTs: 300 });
});

test("resumenCabeceraAp sin alarmas o con datos raros no rompe", () => {
  assert.deepEqual(resumenCabeceraAp([]), { alarmas: 0, motivo: null, ultima: null });
  assert.deepEqual(resumenCabeceraAp(null), { alarmas: 0, motivo: null, ultima: null });
  // Empate de motivos: gana el de mayor precedencia (canal antes que interferencia).
  const r = resumenCabeceraAp([
    { id: "x", inicioTs: 1, estado: "cerrado", motivo: { clave: "interferencia", texto: "I" } },
    { id: "y", inicioTs: 2, estado: "cerrado", motivo: { clave: "canal", texto: "C" } },
  ]);
  assert.equal(r.motivo.clave, "canal");
  assert.equal(resumenCabeceraAp([{ id: "p", inicioTs: 5, estado: "abierto", prolongado: true }]).alarmas, 0);
});

// ---- Fix ronda 1: estado de la ficha desde /api/aps (misma fuente y precedencia que APs) ----
const LOCAL_EN_LINEA = { texto: "En línea" };

test("estadoCabeceraAp toma estado y clientes de /api/aps, sin importar mayúsculas de la MAC", () => {
  const aps = [{ mac: "AA:BB:CC:00:00:01", estado: "en_linea", clientes: 9, alarmaActiva: false }];
  assert.deepEqual(estadoCabeceraAp({ aps, mac: "aa:bb:cc:00:00:01", local: { texto: "Sin contacto" }, clientesLocal: 3 }),
    { estado: "en_linea", clientes: 9, fuente: "aps" });
});

test("estadoCabeceraAp: una alarma activa vieja (fuera de 7 días) se ve igual que en APs", () => {
  const aps = [{ mac: "M1", estado: "alarma", clientes: 0, alarmaActiva: true }];
  assert.equal(estadoCabeceraAp({ aps, mac: "M1", local: LOCAL_EN_LINEA }).estado, "alarma");
  // alarmaActiva manda aunque el estado venga con otro valor: la precedencia es alarma > sin_contacto > ...
  const raro = [{ mac: "M1", estado: "sin_contacto", clientes: null, alarmaActiva: true }];
  assert.equal(estadoCabeceraAp({ aps: raro, mac: "M1", local: LOCAL_EN_LINEA }).estado, "alarma");
});

test("estadoCabeceraAp: un estado desconocido de /api/aps es sin_datos y clientes no numéricos son null", () => {
  const aps = [{ mac: "M1", estado: "otro", clientes: "x" }];
  assert.deepEqual(estadoCabeceraAp({ aps, mac: "M1", local: LOCAL_EN_LINEA }), { estado: "sin_datos", clientes: null, fuente: "aps" });
});

test("estadoCabeceraAp sin el AP en /api/aps (cargando, error o lista negra) usa la última muestra de la ficha", () => {
  assert.deepEqual(estadoCabeceraAp({ aps: null, mac: "M1", local: LOCAL_EN_LINEA, clientesLocal: 4 }), { estado: "en_linea", clientes: 4, fuente: "local" });
  assert.deepEqual(estadoCabeceraAp({ aps: [], mac: "M1", local: { texto: "Sin contacto" }, clientesLocal: 4 }), { estado: "sin_contacto", clientes: null, fuente: "local" });
  assert.deepEqual(estadoCabeceraAp({ aps: [], mac: "M1", local: { texto: "sin datos" }, clientesLocal: 4 }), { estado: "sin_datos", clientes: null, fuente: "local" });
});

test("contarPorEstado: todos los estados, en 0 si no hay, y lo desconocido como sin datos", () => {
  assert.deepEqual(contarPorEstado([{ estado: "alarma" }, { estado: "en_linea" }, { estado: "en_linea" }, { estado: "raro" }, {}]),
    { alarma: 1, sin_contacto: 0, en_linea: 2, sin_datos: 2 });
  assert.deepEqual(contarPorEstado(null), { alarma: 0, sin_contacto: 0, en_linea: 0, sin_datos: 0 });
});
