import test from "node:test";
import assert from "node:assert/strict";
import {
  accionar, antiguedadDato, episodioConEvidencia, eventosPorInicio, fechaLocal, filasEvidencia, filasSm, itemsEpisodios,
  nombreCampo, textoAfirmar, textoBanda, urlCsv,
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
  assert.equal(urlCsv({ torre: "Yrigoyen 1", inicioTs: 10, finTs: 20 }), "/api/eventos.csv?torre=Yrigoyen+1&desde=10&hasta=20");
  assert.equal(urlCsv({ inicioTs: 10, finTs: null }, 99), "/api/eventos.csv?desde=10&hasta=99");
});

test("accionar nunca lanza y traduce el error", async () => {
  assert.deepEqual(await accionar("/x", async () => ({ ok: true })), { ok: true, mensaje: null });
  assert.equal((await accionar("/x", async () => { throw new Error("x"); })).mensaje, "No se pudo conectar con el servidor");
  const r = await accionar("/x", async () => ({ ok: false, status: 409, json: async () => ({ error: "evento_cerrado" }) }));
  assert.equal(r.mensaje, "El evento ya estaba cerrado.");
  const r2 = await accionar("/x", async () => ({ ok: false, status: 500, json: async () => { throw new Error(); } }));
  assert.match(r2.mensaje, /500/);
});
