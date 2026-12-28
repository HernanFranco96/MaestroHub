import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { GRAVEDADES, motivoDe, motivoDeGrupo, causaSugerida, esTorreSinContacto, tipoDe, gravedadDe, armarVista } from "../src/alarmas/vista.js";
import { ROTULO_YA_CAIDOS } from "../src/comparador/agrupador.js";

describe("motivoDe", () => {
  it("reinicio por aumento de rebCnt", () => {
    const m = motivoDe({ cambiosDiscretos: [{ campo: "rebCnt", antes: 3, despues: 4 }] }, "caida_clientes");
    assert.equal(m.clave, "reinicio");
    assert.equal(m.senales.find((s) => s.clave === "reinicio").ok, false);
  });
  it("un cambio de más de 30 min antes del inicio no es motivo", () => {
    const inicioTs = 10 * 3600000;
    const con = (min) => motivoDe({ cambiosDiscretos: [{ campo: "rebCnt", antes: 3, despues: 4, ts: inicioTs - min * 60000 }] }, "clientes_en_linea", { inicioTs });
    assert.equal(con(31).clave, "sin_motivo");
    assert.ok(con(31).senales.every((s) => s.ok));
    assert.equal(con(30).clave, "reinicio");
  });
  it("reinicio visto al caer: es el motivo aunque la evidencia previa no lo tenga", () => {
    const m = motivoDe(null, "clientes_en_linea", { reinicioAlCaer: { antes: 1, despues: 2 } });
    assert.equal(m.clave, "reinicio");
    assert.equal(m.senales.find((s) => s.clave === "reinicio").valor, "1 → 2");
    assert.equal(motivoDe(null, "ap_sin_contacto", { reinicioAlCaer: { antes: 1, despues: 2 } }).clave, "sin_respuesta");
  });
  it("sin_respuesta gana en ap_sin_contacto", () => {
    const m = motivoDe({ cambiosDiscretos: [{ campo: "rebCnt", antes: 3, despues: 4 }] }, "ap_sin_contacto");
    assert.equal(m.clave, "sin_respuesta");
  });
  it("interferencia por retransDl fuera", () => {
    assert.equal(motivoDe({ valores: [{ campo: "retransDl", estado: "fuera" }] }, "caida_clientes").clave, "interferencia");
  });
  it("canal, dfs, gps y firmware", () => {
    assert.equal(motivoDe({ cambiosDiscretos: [{ campo: "rfFreq", antes: 1, despues: 2 }] }, "x").clave, "canal");
    assert.equal(motivoDe({ cambiosDiscretos: [{ campo: "dfsSts", antes: 0, despues: 1 }] }, "x").clave, "dfs");
    assert.equal(motivoDe({ valores: [{ campo: "gpsSats", estado: "fuera" }], cambiosDiscretos: [{ campo: "gpsSats", antes: 9, despues: 0 }] }, "x").clave, "gps");
    assert.equal(motivoDe({ cambiosDiscretos: [{ campo: "firmware", antes: "a", despues: "b" }] }, "x").clave, "firmware");
  });
  it("gps: solo cambio discreto de gpsSync", () => {
    assert.equal(motivoDe({ cambiosDiscretos: [{ campo: "gpsSync", antes: 1, despues: 0 }] }, "x").clave, "gps");
  });
  it("gps: solo gpsSats fuera", () => {
    assert.equal(motivoDe({ valores: [{ campo: "gpsSats", estado: "fuera" }] }, "x").clave, "gps");
  });
  it("evidencia nula: sin_motivo y 7 señales ok", () => {
    const m = motivoDe(null, "caida_clientes");
    assert.equal(m.clave, "sin_motivo");
    assert.equal(m.senales.length, 7);
    assert.ok(m.senales.every((s) => s.ok === true));
  });
});

describe("motivoDeGrupo", () => {
  it("el más frecuente con conteo", () => {
    const r = { clave: "reinicio", texto: "El AP se reinició" };
    const s = { clave: "sin_motivo", texto: "Sin motivo visible" };
    assert.deepEqual(motivoDeGrupo([...Array(7).fill(r), s, s]), { clave: "reinicio", texto: "7 de 9 AP: El AP se reinició" });
  });
  it("empate: gana el de mayor precedencia, sin importar el orden de llegada", () => {
    const canal = { clave: "canal", texto: "Cambio de canal" };
    const reinicio = { clave: "reinicio", texto: "El AP se reinició" };
    const sin = { clave: "sin_motivo", texto: "Sin motivo visible" };
    // reinicio precede a canal y canal a sin_motivo.
    assert.equal(motivoDeGrupo([canal, canal, reinicio, reinicio]).clave, "reinicio");
    assert.equal(motivoDeGrupo([reinicio, reinicio, canal, canal]).clave, "reinicio");
    assert.equal(motivoDeGrupo([sin, sin, canal, canal]).texto, "2 de 4 AP: Cambio de canal");
  });
  it("uno solo: sin prefijo", () => {
    assert.deepEqual(motivoDeGrupo([{ clave: "canal", texto: "Cambio de canal" }]), { clave: "canal", texto: "Cambio de canal" });
  });
});

describe("causaSugerida", () => {
  it("radio_ap o null", () => {
    assert.equal(causaSugerida("canal"), "radio_ap");
    assert.equal(causaSugerida("sin_respuesta"), null);
  });
});

describe("esTorreSinContacto", () => {
  const ev = (...t) => t.map((inicioTs) => ({ clase: "ap_sin_contacto", inicioTs }));
  it("reglas", () => {
    assert.equal(esTorreSinContacto(ev(0, 60000, 120000)), true);
    assert.equal(esTorreSinContacto(ev(0, 60000, 120001)), false);
    assert.equal(esTorreSinContacto(ev(0)), false);
    assert.equal(esTorreSinContacto([{ clase: "caida_clientes", inicioTs: 0 }, ...ev(10)]), false);
  });
});

describe("gravedadDe", () => {
  const g = (clientesAntes, clientesAhora, todaLaTorre, causa = null) => gravedadDe({ clientesAntes, clientesAhora, todaLaTorre, causa });
  it("umbrales", () => {
    assert.deepEqual(GRAVEDADES, ["critica", "alta", "media", "info"]);
    assert.equal(g(270, 8, true), "critica");
    assert.equal(g(10, 0, false), "critica");
    assert.equal(g(4, 0, false), "media");
    assert.equal(g(65, 15, false), "critica");
    assert.equal(g(65, 40, false), "alta");
    assert.equal(g(30, 15, false), "media");
  });
  it("corte_luz gana", () => {
    assert.equal(g(270, 8, true, "corte_luz"), "info");
    assert.equal(g(10, 0, false, "corte_luz"), "info");
  });
  it("RF 5: antes desconocido", () => {
    assert.equal(g(null, 3, false), "media");
    assert.equal(g(null, 0, true), "critica");
  });
});

describe("tipoDe", () => {
  it("precedencia", () => {
    assert.equal(tipoDe({ torreSinContacto: true, todaLaTorre: true, clases: ["ap_sin_contacto"] }), "torre_sin_contacto");
    assert.equal(tipoDe({ torreSinContacto: false, todaLaTorre: true, clases: ["caida_clientes"] }), "toda_la_torre");
    assert.equal(tipoDe({ torreSinContacto: false, todaLaTorre: false, clases: ["ap_sin_contacto"] }), "ap_sin_respuesta");
    assert.equal(tipoDe({ torreSinContacto: false, todaLaTorre: false, clases: ["ap_sin_contacto", "caida_clientes"] }), "caida_clientes");
  });
});

describe("armarVista", () => {
  const AHORA = 1000000;
  const evento = (i, ref, extra = {}) => ({
    _id: `m${i}|${i}`, mac: `m${i}`, torre: "Torre A", nombreAp: `AP ${i}`, clase: "caida_clientes", estado: "abierto",
    inicioTs: i, finTs: null, referencia: ref, clientesAlCierre: null, episodios: [], ...extra,
  });
  it("causa del grupo: la más repetida entre las clasificadas; en empate, la del primer evento", () => {
    const es = [evento(1, 10), evento(2, 10), evento(3, 10), evento(4, 10)];
    const unidad = { _id: "inc", alcance: "torre", clave: "Torre A", estado: "abierto", inicioTs: 1, eventoIds: es.map((e) => e._id), rotulo: null };
    const vista = (clasif) => armarVista({ unidad, eventos: es, clientesPorMac: new Map(), apsDeTorre: 9, clasificaciones: new Map(clasif), ahora: AHORA });
    const c = (causa) => ({ causa, usuario: "ana", clasificadoPor: "ana" });
    assert.equal(vista([[es[0]._id, c("radio_ap")], [es[1]._id, c("corte_luz")], [es[2]._id, c("corte_luz")]]).causa, "corte_luz", "gana la más repetida aunque no sea la primera");
    assert.equal(vista([[es[0]._id, c("radio_ap")], [es[1]._id, c("corte_luz")]]).causa, "radio_ap", "empate: la del primer evento");
    assert.equal(vista([[es[1]._id, c("corte_luz")], [es[0]._id, c("radio_ap")]]).causa, "radio_ap", "no depende del orden del mapa");
    assert.equal(vista([[es[0]._id, { causa: null, usuario: "ana" }]]).causa, null);
  });

  it("AP sin contacto sin dato en el mapa: sus clientes ahora son 0; otro AP sin dato sigue null", () => {
    const sc = evento(1, 20, { clase: "ap_sin_contacto" });
    const normal = evento(2, 20);
    const v = armarVista({ unidad: sc, eventos: [sc], clientesPorMac: new Map(), apsDeTorre: 5, clasificaciones: new Map(), ahora: AHORA });
    assert.equal(v.aps[0].ahora, 0);
    assert.equal(v.clientesAhora, 0);
    assert.equal(v.gravedad, "critica", "20 clientes antes y 0 ahora");
    const sinMapa = armarVista({ unidad: sc, eventos: [sc], clientesPorMac: null, apsDeTorre: 5, clasificaciones: new Map(), ahora: AHORA });
    assert.equal(sinMapa.aps[0].ahora, 0);
    const n = armarVista({ unidad: normal, eventos: [normal], clientesPorMac: new Map(), apsDeTorre: 5, clasificaciones: new Map(), ahora: AHORA });
    assert.equal(n.aps[0].ahora, null);
    assert.equal(n.gravedad, "media");
    // Un dato real del mapa gana (el AP volvió y el evento sigue abierto).
    const vuelve = armarVista({ unidad: sc, eventos: [sc], clientesPorMac: new Map([["m1", 7]]), apsDeTorre: 5, clasificaciones: new Map(), ahora: AHORA });
    assert.equal(vuelve.aps[0].ahora, 7);
  });

  it("incidente de torre completa", () => {
    const eventos = [evento(1, 20), evento(2, 30), evento(3, 40)];
    const unidad = { _id: "inc1", alcance: "torre", clave: "Torre A", rotulo: null, estado: "abierto", inicioTs: 1, finTs: null, eventoIds: eventos.map((e) => e._id) };
    const v = armarVista({ unidad, eventos, clientesPorMac: new Map([["m1", 0], ["m2", 1], ["m3", 2]]), apsDeTorre: 3, clasificaciones: new Map(), ahora: AHORA });
    assert.equal(v.clientesAntes, 90);
    assert.equal(v.clientesAhora, 3);
    assert.equal(v.clientesPerdidos, 87);
    assert.equal(v.todaLaTorre, true);
    assert.equal(v.tipo, "toda_la_torre");
    assert.equal(v.gravedad, "critica");
    assert.equal(v.apAfectados, 3);
    assert.equal(v.apTorre, 3);
    assert.equal(v.alcance, "torre");
    assert.equal(v.nombre, "Torre A");
    assert.equal(v.actualizada, AHORA);
    assert.equal(v.aps.length, 3);
    assert.deepEqual(v.aps[1], { eventoId: "m2|2", mac: "m2", nombre: "AP 2", antes: 30, ahora: 1, min: null });
  });
  it("evento suelto cerrado", () => {
    const e = evento(1, 30, { estado: "cerrado", finTs: 5, clientesAlCierre: 12 });
    const v = armarVista({ unidad: e, eventos: [e], clientesPorMac: new Map(), apsDeTorre: 5, clasificaciones: new Map(), ahora: AHORA });
    assert.equal(v.clientesAhora, 12);
    assert.equal(v.alcance, "ap");
    assert.equal(v.nombre, "AP 1");
    assert.equal(v.todaLaTorre, false);
  });
  it("RF 5: sin referencia", () => {
    const e = evento(1, null);
    const v = armarVista({ unidad: e, eventos: [e], clientesPorMac: new Map([["m1", 2]]), apsDeTorre: null, clasificaciones: new Map(), ahora: AHORA });
    assert.equal(v.clientesAntes, null);
    assert.equal(v.clientesPerdidos, null);
    assert.equal(v.gravedad, "media");
  });
  it("corte_luz clasificado da info", () => {
    const e = evento(1, 40);
    const cl = new Map([["m1|1", { causa: "corte_luz", usuario: "ana" }]]);
    const v = armarVista({ unidad: e, eventos: [e], clientesPorMac: new Map([["m1", 0]]), apsDeTorre: 2, clasificaciones: cl, ahora: AHORA });
    assert.equal(v.causa, "corte_luz");
    assert.equal(v.gravedad, "info");
    assert.equal(v.reconocidoPor, "ana");
  });
  it("incidente de torre con rótulo de advertencia: el nombre es la torre y el rótulo va aparte", () => {
    const eventos = [evento(1, 20), evento(2, 30)];
    const unidad = { _id: "inc1", alcance: "torre", clave: "Torre A", rotulo: ROTULO_YA_CAIDOS, estado: "abierto", inicioTs: 1, eventoIds: eventos.map((e) => e._id) };
    const v = armarVista({ unidad, eventos, clientesPorMac: new Map(), apsDeTorre: 4, clasificaciones: new Map(), ahora: AHORA });
    assert.equal(v.nombre, "Torre A");
    assert.equal(v.rotulo, ROTULO_YA_CAIDOS);
    const sinRotulo = armarVista({ unidad: { ...unidad, rotulo: undefined }, eventos, clientesPorMac: new Map(), apsDeTorre: 4, clasificaciones: new Map(), ahora: AHORA });
    assert.equal(sinRotulo.rotulo, null);
  });
  it("incidente de red: sin torre ni total de AP de una torre; nombre «Toda la red»", () => {
    const eventos = [evento(1, 20), evento(2, 30, { torre: "Torre B" }), evento(3, 10, { torre: "Torre C" })];
    const unidad = { _id: "red|1", alcance: "red", clave: "red", rotulo: "Posible falla de cnMaestro o de su enlace", estado: "abierto", inicioTs: 1, eventoIds: eventos.map((e) => e._id) };
    const v = armarVista({ unidad, eventos, clientesPorMac: new Map(), apsDeTorre: null, clasificaciones: new Map(), ahora: AHORA });
    assert.equal(v.alcance, "red");
    assert.equal(v.nombre, "Toda la red");
    assert.equal(v.rotulo, "Posible falla de cnMaestro o de su enlace");
    assert.equal(v.torre, null);
    assert.equal(v.apTorre, null);
    assert.equal(v.apAfectados, 3);
    assert.equal(v.todaLaTorre, false);
  });
  it("cierre y quién clasificó van aparte de quién reconoció", () => {
    const e = evento(1, 30, { estado: "cerrado", finTs: 5, clientesAlCierre: 30, cierre: "recuperado" });
    const cl = new Map([["m1|1", { causa: "radio_ap", usuario: null, clasificadoPor: "luis" }]]);
    const v = armarVista({ unidad: e, eventos: [e], clientesPorMac: new Map(), apsDeTorre: 2, clasificaciones: cl, ahora: AHORA });
    assert.equal(v.cierre, "recuperado");
    assert.equal(v.clasificadoPor, "luis");
    assert.equal(v.reconocidoPor, null);
    assert.equal(v.rotulo, null);
  });
  it("prolongado: solo si TODOS los eventos están marcados sin contacto prolongado", () => {
    const a = evento(1, 20, { clase: "ap_sin_contacto", sinContactoProlongado: true });
    const b = evento(2, 30, { clase: "ap_sin_contacto", sinContactoProlongado: true });
    const c = evento(3, 30, { clase: "ap_sin_contacto" });
    const unidad = (evs) => ({ _id: "inc1", alcance: "torre", clave: "Torre A", estado: "abierto", inicioTs: 1, eventoIds: evs.map((e) => e._id) });
    const arma = (evs) => armarVista({ unidad: unidad(evs), eventos: evs, clientesPorMac: new Map(), apsDeTorre: 5, clasificaciones: new Map(), ahora: AHORA });
    assert.equal(arma([a, b]).prolongado, true);
    assert.equal(arma([a, c]).prolongado, false);
    assert.equal(arma([c]).prolongado, false);
  });
  it("los clientes se redondean a entero (promedios del mapa y referencias con decimales)", () => {
    const eventos = [evento(1, 10.4), evento(2, 20.6)];
    const unidad = { _id: "inc1", alcance: "torre", clave: "Torre A", estado: "abierto", inicioTs: 1, eventoIds: eventos.map((e) => e._id) };
    const v = armarVista({ unidad, eventos, clientesPorMac: new Map([["m1", 2.5], ["m2", 3.4]]), apsDeTorre: 5, clasificaciones: new Map(), ahora: AHORA });
    assert.deepEqual(v.aps.map((a) => [a.antes, a.ahora]), [[10, 3], [21, 3]]);
    assert.equal(v.clientesAntes, 31);
    assert.equal(v.clientesAhora, 6);
    assert.equal(v.clientesPerdidos, 25);
    for (const n of [v.clientesAntes, v.clientesAhora, v.clientesPerdidos]) assert.ok(Number.isInteger(n));
  });
  it("cerradas: clientesMin es la caída máxima; pérdida y gravedad salen de ella", () => {
    const e1 = evento(1, 200, { estado: "cerrado", finTs: 5, clientesAlCierre: 190 });
    const e2 = evento(2, 171, { estado: "cerrado", finTs: 5, clientesAlCierre: 170 });
    const unidad = { _id: "inc1", alcance: "torre", clave: "Torre A", estado: "cerrado", inicioTs: 1, finTs: 5, eventoIds: [e1._id, e2._id] };
    const base = { unidad, eventos: [e1, e2], clientesPorMac: new Map(), apsDeTorre: 9, clasificaciones: new Map(), ahora: AHORA };
    const v = armarVista({ ...base, minimos: new Map([[e1._id, 0], [e2._id, 0.4]]) });
    assert.equal(v.clientesMin, 0);
    assert.deepEqual(v.aps.map((a) => a.min), [0, 0]);
    assert.equal(v.clientesAhora, 360);
    assert.equal(v.clientesPerdidos, 371);
    assert.equal(v.gravedad, "critica");
    // Falta el mínimo de uno: sin dato, y se queda con lo de siempre (antes − al cierre).
    const falta = armarVista({ ...base, minimos: new Map([[e1._id, 0]]) });
    assert.equal(falta.clientesMin, null);
    assert.equal(falta.aps[1].min, null);
    assert.equal(falta.clientesPerdidos, 11);
    // Activas: sin mínimo.
    const act = evento(1, 50);
    const va = armarVista({ unidad: act, eventos: [act], clientesPorMac: new Map([["m1", 40]]), apsDeTorre: 5, clasificaciones: new Map(), minimos: new Map([[act._id, 0]]), ahora: AHORA });
    assert.equal(va.clientesMin, null);
    assert.equal(va.aps[0].min, null);
    assert.equal(va.clientesPerdidos, 10);
  });
});

describe("pérdida progresiva", () => {
  it("tipo_progresiva_si_todos_los_eventos_son_graduales", () => {
    assert.equal(tipoDe({ torreSinContacto: false, todaLaTorre: false, clases: ["gradual"] }), "progresiva");
    assert.equal(tipoDe({ torreSinContacto: false, todaLaTorre: false, clases: ["gradual", "clientes_en_linea"] }), "caida_clientes");
    assert.equal(tipoDe({ torreSinContacto: false, todaLaTorre: true, clases: ["gradual"] }), "toda_la_torre");
  });

  it("gravedad_media_para_progresiva_aunque_pierda_muchos", () => {
    assert.equal(gravedadDe({ clientesAntes: 80, clientesAhora: 10, todaLaTorre: false, causa: null, tipo: "progresiva" }), "media");
    assert.equal(gravedadDe({ clientesAntes: 80, clientesAhora: 10, todaLaTorre: false, causa: "corte_luz", tipo: "progresiva" }), "info");
    assert.equal(gravedadDe({ clientesAntes: 80, clientesAhora: 10, todaLaTorre: false, causa: null }), "critica");
  });
});
