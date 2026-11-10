import test from "node:test";
import assert from "node:assert/strict";
import { armarEvidencia, calcularBandas, valoresConBandas } from "../../../backend/src/comparador/evidencia.js";
import {
  resumenClientes, textoRepeticiones, TEXTO_CONFIRMA_CIERRE, puedeReconocer,
  accionar, antiguedadDato, episodioConEvidencia, eventosPorInicio, fechaLocal, filasEvidencia, filasSm, itemsEpisodios,
  nombreCampo, textoAfirmar, textoBanda, textoInicio, urlCsv,
  textoRepite, episodiosConEvidencia, filasApsIncidente, lineaIncidente, textoClientesIncidente, textoFueraDeLoNormal,
} from "./evento.js";

test("textos de qué se puede afirmar", () => {
  assert.equal(textoAfirmar("clientes_en_linea"), "Los clientes cayeron con el AP en línea. Pérdida confirmada por cnMaestro.");
  assert.equal(textoAfirmar("ap_sin_contacto"), "Pérdida aparente: puede ser el AP, el nodo o el camino hasta cnMaestro.");
  assert.equal(textoAfirmar("gradual"), "Degradación sin corte brusco.");
  assert.equal(
    textoAfirmar("ap_sin_contacto", true, ["nosta_bajo", "dropcount", "reinicio"]),
    "AP sin contacto, pérdida confirmada al volver: bajaron los clientes registrados, aumentaron las desconexiones (dropCount), el AP se reinició",
  );
  for (const c of ["clientes_en_linea", "gradual", "ap_sin_contacto"]) assert.doesNotMatch(textoAfirmar(c, true, ["reinicio"]), /causa/i);
});

test("nombres: originales y etiquetas", () => {
  assert.deepEqual(nombreCampo("txcap"), { nombre: "txcap", titulo: null });
  assert.deepEqual(nombreCampo("dropCount"), { nombre: "dropCount", titulo: null });
  assert.deepEqual(nombreCampo("cpu"), { nombre: "Uso de CPU", titulo: "cpu" });
  assert.deepEqual(nombreCampo("raro"), { nombre: "raro", titulo: null });
});

test("banda y antigüedad", () => {
  assert.equal(textoBanda({ mediana: 10, q1: 8, q3: 12.5 }), "10 (8 a 12.5)");
  assert.equal(textoBanda(null), "sin referencia");
  assert.equal(textoBanda({ mediana: null, q1: 1, q3: 2 }), "sin referencia");
  assert.deepEqual(antiguedadDato(120), { texto: "2 min antes del inicio", viejo: false });
  assert.equal(antiguedadDato(1200).viejo, true);
  assert.match(antiguedadDato(1200).texto, /dato viejo/);
  assert.deepEqual(antiguedadDato(null), { texto: "sin dato", viejo: false });
});

test("filas de evidencia con y sin posterior", () => {
  const ev = {
    valores: [
      { campo: "cpu", serie: [{ ts: 1, valor: 10 }, { ts: 2, valor: 12 }], ultimo: 12, antiguedadS: 30, banda: { mediana: 11, q1: 9, q3: 13 }, estado: "normal" },
      { campo: "txcap", serie: [], ultimo: null, antiguedadS: null, banda: null, estado: "sin_referencia" },
    ],
  };
  const [a, b] = filasEvidencia(ev);
  assert.equal(a.antes, "10");
  assert.equal(a.inicio, "12");
  assert.equal(a.despues, "pendiente");
  assert.equal(a.normal, "11 (9 a 13)");
  assert.equal(a.estadoTexto, "Normal");
  assert.equal(a.titulo, "cpu");
  assert.equal(b.inicio, "sin dato");
  assert.equal(b.antes, "sin dato");
  assert.equal(b.nombre, "txcap");
  const [c] = filasEvidencia({ ...ev, posterior: { lstUpd: 5, nosta: 3, metricas: { cpu: 40 } } });
  assert.equal(c.despues, "40");
});

test("episodios: el del medio no conserva detalle", () => {
  const eps = [{ inicioTs: 1, finTs: 2, clase: "gradual" }, { inicioTs: 3, finTs: 4, clase: "ap_sin_contacto", evidencia: { valores: [] } }];
  assert.equal(episodioConEvidencia(eps), eps[1]);
  assert.equal(episodioConEvidencia([{ inicioTs: 1 }]), null);
  const items = itemsEpisodios(eps);
  assert.equal(items[0].nota, "detalle no conservado");
  assert.equal(items[1].nota, null);
});

test("SM: volvió, no volvió, colapso y parcial", () => {
  const clientes = Array.from({ length: 21 }, (_, i) => ({ mac: `m${i}`, motivoCaida: null, volvioS: i === 0 ? 90 : null }));
  const r = filasSm({ clientes, parcial: false });
  assert.equal(r.colapsada, true);
  assert.equal(r.filas[0].volvio, "1 min 30 s");
  assert.equal(r.filas[1].volvio, "no volvió");
  assert.equal(filasSm({ clientes: [], parcial: true }).parcial, true);
  assert.equal(filasSm({ clientes: clientes.slice(0, 20) }).colapsada, false);
});

test("fecha local, orden y CSV", () => {
  assert.match(fechaLocal(Date.now()), /^\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}:\d{2}$/);
  assert.equal(fechaLocal(null), "sin dato");
  assert.deepEqual(eventosPorInicio([{ inicioTs: 5 }, { inicioTs: 1 }]).map((e) => e.inicioTs), [1, 5]);
  assert.equal(urlCsv({ mac: "AA:00:00:00:00:01" }), "/api/eventos.csv?mac=AA%3A00%3A00%3A00%3A00%3A01");
  assert.equal(urlCsv({ incidenteId: "torre|T 1|5" }), "/api/eventos.csv?incidenteId=torre%7CT+1%7C5");
});

test("accionar nunca lanza y traduce el error", async () => {
  assert.deepEqual(await accionar("/x", async () => ({ ok: true })), { ok: true, mensaje: null });
  assert.equal((await accionar("/x", async () => { throw new Error("x"); })).mensaje, "No se pudo conectar con el servidor");
  const r = await accionar("/x", async () => ({ ok: false, status: 409, json: async () => ({ error: "evento_cerrado" }) }));
  assert.equal(r.mensaje, "El evento ya estaba cerrado.");
  const r2 = await accionar("/x", async () => ({ ok: false, status: 500, json: async () => { throw new Error(); } }));
  assert.match(r2.mensaje, /500/);
});

// La forma de la evidencia sale del armarEvidencia real del backend, para que no se desvíe.
function evidenciaReal(extra = {}) {
  const T = 1_000_000_000;
  const doc = (ts, cpu) => ({ lstUpd: T - ts, nosta: 5, clientesOnline: 5, metricas: cpu === null ? {} : { cpu } });
  const previas = [doc(600000, 8), doc(300000, 10), doc(200000, 12), doc(60000, null)];
  const ev = armarEvidencia({ inicioTs: T, metricasPrevias: previas, bandas: {}, identidad: {}, smAfectados: [], ...extra });
  valoresConBandas(ev, calcularBandas(previas)).forEach((r, i) => Object.assign(ev.valores[i], r));
  return ev;
}

test("antes e inicio salen de la misma serie sin nulos", () => {
  const cpu = filasEvidencia(evidenciaReal()).find((f) => f.campo === "cpu");
  assert.equal(cpu.inicio, "12");
  assert.equal(cpu.antes, "10");
  assert.equal(cpu.antiguedad, "3 min 20 s antes del inicio");
});

test("dato con más de 600 s es dato viejo, no normal", () => {
  const ev = evidenciaReal();
  const cpu = ev.valores.find((v) => v.campo === "cpu");
  cpu.estado = "normal";
  cpu.serie = cpu.serie.map((p) => ({ ...p, ts: p.ts - 1_000_000 }));
  cpu.antiguedadS += 1000;
  const f = filasEvidencia(ev).find((x) => x.campo === "cpu");
  assert.equal(f.estado, "viejo");
  assert.equal(f.estadoTexto, "Dato viejo");
});

test("confirmada sin motivos no deja dos puntos", () => {
  assert.equal(textoAfirmar("ap_sin_contacto", true, []), "AP sin contacto, pérdida confirmada al volver.");
});

test("clientes: parcial o sin evidencia dice sin dato (parcial), no 0", () => {
  assert.equal(resumenClientes(evidenciaReal()), "sin dato (parcial)");
  assert.equal(resumenClientes(null), "sin dato (parcial)");
  assert.equal(resumenClientes(evidenciaReal({ smAfectados: [{ mac: "m1", ultimas: [] }] })), "1");
});

test("repeticiones en 30 días", () => {
  assert.equal(textoRepeticiones(3), "3");
  assert.equal(textoRepeticiones(1000), "1000 o más");
  assert.equal(textoRepeticiones(null), "sin dato");
  assert.equal(textoRepeticiones(0), "0");
});

test("un 409 pide recargar la pantalla", async () => {
  const r = await accionar("/x", async () => ({ ok: false, status: 409, json: async () => ({ error: "evento_cerrado" }) }));
  assert.equal(r.recargar, true);
  const r2 = await accionar("/x", async () => ({ ok: false, status: 500, json: async () => ({}) }));
  assert.equal(r2.recargar, false);
});

test("C3: inicio incierto se muestra como antes de HH:MM", () => {
  const hoy = new Date(2026, 10, 5, 10, 5, 30).getTime();
  assert.equal(textoInicio(hoy, true, hoy + 3600000), "antes de 10:05");
  assert.equal(textoInicio(hoy, false, hoy), fechaLocal(hoy));
  const otroDia = new Date(2026, 8, 1, 7, 2, 0).getTime();
  assert.equal(textoInicio(otroDia, true, hoy), "antes de 01/09/2026 07:02", "con otra fecha, la hora sola engañaría");
  assert.equal(textoInicio(null, true, hoy), "sin dato");
});

test("I7: el texto de confirmación dice que no volverá a avisar", () => {
  assert.equal(TEXTO_CONFIRMA_CIERRE, "Si el AP sigue sin contacto, no volverá a avisar hasta que vuelva a estar en línea.");
});

test("M6: Reconocer solo si está abierto", () => {
  assert.equal(puedeReconocer("abierto"), true);
  assert.equal(puedeReconocer("reconocido"), false);
  assert.equal(puedeReconocer("cerrado"), false);
});

test("I2: vueltas de los clientes según el estado del episodio", () => {
  const ev = { clientes: [{ mac: "a", volvioS: 90 }, { mac: "b", volvioS: null }, { mac: "c" }], parcial: false };
  const textos = (abierto) => filasSm(ev, abierto).filas.map((f) => f.volvio);
  assert.deepEqual(textos(true), ["1 min 30 s", "todavía no", "todavía no"]);
  assert.deepEqual(textos(false), ["1 min 30 s", "no volvió", "sin dato"]);
});

test("I1: con lista y parcial dice cuántos y que es parcial", () => {
  assert.equal(resumenClientes({ clientes: [{ mac: "a" }, { mac: "b" }], parcial: true }), "2 (parcial)");
  assert.equal(resumenClientes({ clientes: [{ mac: "a" }], parcial: false }), "1");
  assert.equal(resumenClientes({ clientes: [], parcial: true }), "sin dato (parcial)");
});

test("I9: texto de fuera de lo normal", () => {
  const ev = evidenciaReal();
  assert.equal(textoFueraDeLoNormal(ev), "Ningún valor con referencia fuera de lo normal.");
  const cpu = ev.valores.find((v) => v.campo === "cpu");
  Object.assign(cpu, { estado: "fuera", banda: { mediana: 10, q1: 9, q3: 11, n: 30 } });
  assert.equal(textoFueraDeLoNormal(ev), "Fuera de lo normal: Uso de CPU 12 (lo normal es 10, entre 9 y 11).");
  assert.doesNotMatch(textoFueraDeLoNormal(ev), /causa/i);
  assert.equal(textoFueraDeLoNormal(null), "Sin detalle conservado de este episodio.");
});

test("I9: episodios con evidencia para elegir", () => {
  const eps = [{ inicioTs: 1, evidencia: {} }, { inicioTs: 2 }, { inicioTs: 3, finTs: null, evidencia: {} }];
  assert.deepEqual(episodiosConEvidencia(eps).map((e) => [e.numero, e.episodio.inicioTs]), [[1, 1], [3, 3]]);
});

test("I9: clientes del incidente", () => {
  assert.equal(textoClientesIncidente({ total: 12, parcial: false }), "12");
  assert.equal(textoClientesIncidente({ total: 12, parcial: true }), "12 (parcial)");
  assert.equal(textoClientesIncidente({ total: 0, parcial: true }), "sin dato (parcial)");
  assert.equal(textoClientesIncidente(null), "sin dato");
});

test("I9: AP del incidente con clase, repeticiones y episodios", () => {
  const evs = [
    { id: "b|5", mac: "b", nombreAp: null, clase: "ap_sin_contacto", repeticiones: 2, inicioTs: 5, clientesAfectados: 3, clientesParcial: true, episodios: [{ inicioTs: 5, finTs: 9 }, { inicioTs: 20, finTs: null }] },
    { id: "a|1", mac: "a", nombreAp: "AP a", clase: "clientes_en_linea", repeticiones: 1, inicioTs: 1, inicioIncierto: true, episodios: [{ inicioTs: 1, finTs: 2, inicioIncierto: true }] },
  ];
  const f = filasApsIncidente(evs);
  assert.deepEqual(f.map((x) => x.nombre), ["AP a", "b"]);
  assert.equal(f[1].clase, "AP sin contacto");
  assert.equal(f[1].veces, "2 veces");
  assert.equal(f[1].clientes, "3 (parcial)");
  assert.equal(f[1].episodios.length, 2);
  assert.equal(f[1].episodios[1].fin, "sigue");
  assert.match(f[0].episodios[0].inicio, /^antes de /);
});

test("I9: línea de tiempo fusionada, una fila por tanda de caídas en 60 s", () => {
  const ev = (mac, eps) => ({ id: `${mac}|1`, mac, nombreAp: mac, episodios: eps.map(([i, f]) => ({ inicioTs: i, finTs: f })) });
  const items = lineaIncidente([
    ev("A", [[0, 300000], [600000, null]]), ev("B", [[20000, 400000]]), ev("C", [[610000, 700000]]),
  ]);
  assert.equal(items.length, 2);
  assert.equal(items[0].titulo, "2 AP: A, B");
  assert.equal(items[0].finTs, 400000);
  assert.equal(items[1].titulo, "2 AP: A, C");
  assert.equal(items[1].finTs, null, "uno sigue abierto");
});

test("M5: cuántas veces en total y en cuánto tiempo", () => {
  assert.equal(textoRepite(1, 0, 0), null, "una sola vez no se repitió");
  assert.equal(textoRepite(2, 0, 20 * 60000), "2 veces en 20 min");
  assert.equal(textoRepite(3, 0, null), "3 veces");
  assert.equal(textoRepite(undefined, 0, 1), null);
});

test("un valor fuera sin banda no rompe el resumen", () => {
  const ev = { valores: [{ campo: "cpu", serie: [{ ts: 1, valor: 90 }], ultimo: 90, antiguedadS: 30, banda: null, estado: "fuera" }] };
  assert.equal(textoFueraDeLoNormal(ev), "Fuera de lo normal: Uso de CPU 90.");
});
