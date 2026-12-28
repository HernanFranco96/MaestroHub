import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { clasificarRonda } from "../src/comparador/salud.js";
import { estadoInicialAgrupador, agrupar } from "../src/comparador/agrupador.js";
import { evaluar, estadoInicial } from "../src/comparador/detector.js";
import { umbrales as U } from "../src/config/umbrales.js";

const T0 = 1_700_000_000_000;
const MIN = 60000;

describe("clasificarRonda", () => {
  it("ceguera_por_error", () => {
    assert.equal(clasificarRonda({ error: new Error("x"), apsRecibidos: 324, apsConocidos: 324, sinContactoNuevos: 0 }, U), "ceguera");
  });
  it("ceguera_sin_lista", () => {
    assert.equal(clasificarRonda({ error: null, apsConocidos: 324, sinContactoNuevos: 0 }, U), "ceguera");
  });
  it("ceguera_por_caida_de_lista: 324 a 150", () => {
    assert.equal(clasificarRonda({ error: null, apsRecibidos: 150, apsConocidos: 324, sinContactoNuevos: 0 }, U), "ceguera");
  });
  it("lista_justo_en_el_limite_no_es_ceguera", () => {
    assert.equal(clasificarRonda({ error: null, apsRecibidos: 162, apsConocidos: 324, sinContactoNuevos: 0 }, U), "normal");
  });
  it("sin_conocidos_no_hay_ceguera_por_caida", () => {
    assert.equal(clasificarRonda({ error: null, apsRecibidos: 10, apsConocidos: 0, sinContactoNuevos: 0 }, U), "normal");
  });
  it("duda_lista_completa_mitad_sin_contacto", () => {
    assert.equal(clasificarRonda({ error: null, apsRecibidos: 324, apsConocidos: 324, sinContactoNuevos: 170 }, U), "duda_cnmaestro");
  });
  it("exactamente_50_pct_no_es_duda", () => {
    assert.equal(clasificarRonda({ error: null, apsRecibidos: 324, apsConocidos: 324, sinContactoNuevos: 162 }, U), "normal");
  });
  it("normal", () => {
    assert.equal(clasificarRonda({ error: null, apsRecibidos: 324, apsConocidos: 324, sinContactoNuevos: 3 }, U), "normal");
  });
});

const ev = (i, torre, tipo, ts, extra = {}) => ({
  mac: `AP${i}`, torre, eventoId: `E${i}`,
  cambio: tipo === "cierra"
    ? { tipo, clase: "brusca", inicioTs: ts - 1, finTs: ts, referencia: 20, cierre: "recuperado", ...extra }
    : { tipo, clase: "brusca", inicioTs: ts, referencia: 20, ...extra },
});
const abre = (i, torre, ts, extra) => ev(i, torre, "abre", ts, extra);
const cierra = (i, torre, ts) => ev(i, torre, "cierra", ts);
const reabre = (i, torre, ts) => ev(i, torre, "reabre", ts);

function sim(total = 324) {
  const s = { estado: estadoInicialAgrupador(), out: [] };
  s.paso = (ts, cambios = [], extra) => {
    const r = agrupar(s.estado, cambios, ts, total, U, extra);
    s.estado = r.estado;
    s.out.push(...r.cambios);
    return r.cambios;
  };
  s.de = (tipo, alcance) => s.out.filter((c) => c.tipo === tipo && c.alcance === alcance);
  return s;
}

describe("incidentes de torre", () => {
  it("tres_ap_misma_torre_abre", () => {
    const s = sim();
    const c = s.paso(T0 + 60000, [abre(1, "T1", T0), abre(2, "T1", T0 + 20000), abre(3, "T1", T0 + 60000)]);
    assert.deepEqual(c, [{ tipo: "abre", alcance: "torre", clave: "T1", eventoIds: ["E1", "E2", "E3"] }]);
  });
  it("dos_no_abre", () => {
    const s = sim();
    assert.deepEqual(s.paso(T0, [abre(1, "T1", T0), abre(2, "T1", T0)]), []);
  });
  it("fuera_de_ventana_no_abre", () => {
    const s = sim();
    s.paso(T0, [abre(1, "T1", T0)]);
    s.paso(T0 + 90000, [abre(2, "T1", T0 + 90000)]);
    assert.deepEqual(s.paso(T0 + 180000, [abre(3, "T1", T0 + 180000)]), []);
    assert.deepEqual(s.estado.pendientes.map((p) => p.eventoId), ["E3"]);
  });
  it("torre_null_no_agrupa", () => {
    const s = sim();
    assert.deepEqual(s.paso(T0, [abre(1, null, T0), abre(2, null, T0), abre(3, null, T0), abre(4, null, T0)]), []);
  });
  it("gradual_no_abre_pero_suma", () => {
    const s = sim();
    assert.deepEqual(s.paso(T0, [abre(1, "T1", T0), abre(2, "T1", T0), abre(3, "T1", T0, { clase: "gradual" })]), []);
    const a = s.paso(T0 + 1000, [abre(4, "T1", T0 + 1000)]);
    assert.deepEqual(a, [{ tipo: "abre", alcance: "torre", clave: "T1", eventoIds: ["E1", "E2", "E4"] }]);
    const c = s.paso(T0 + 3000, [abre(6, "T1", T0 + 3000, { clase: "gradual" })]);
    assert.deepEqual(c, [{ tipo: "suma", alcance: "torre", clave: "T1", eventoIds: ["E6"] }]);
  });
  it("reclasifica_no_cambia_nada", () => {
    const s = sim();
    s.paso(T0, [abre(1, "T1", T0), abre(2, "T1", T0), abre(3, "T1", T0)]);
    const antes = JSON.stringify(s.estado);
    const c = s.paso(T0 + 1000, [{ mac: "AP1", torre: "T1", eventoId: "E1", cambio: { tipo: "reclasifica", clase: "gradual", inicioTs: T0, referencia: 20 } }]);
    assert.deepEqual(c, []);
    assert.deepEqual(s.estado.torres, JSON.parse(antes).torres);
  });
  it("evento_tardio_suma_y_la_recaida_no_duplica", () => {
    const s = sim();
    s.paso(T0, [abre(1, "T1", T0), abre(2, "T1", T0), abre(3, "T1", T0)]);
    const c = s.paso(T0 + 5 * MIN, [abre(4, "T1", T0 + 5 * MIN)]);
    assert.deepEqual(c, [{ tipo: "suma", alcance: "torre", clave: "T1", eventoIds: ["E4"] }]);
    assert.deepEqual(s.paso(T0 + 6 * MIN, [cierra(4, "T1", T0 + 6 * MIN), reabre(4, "T1", T0 + 6 * MIN)]), []);
    assert.deepEqual(s.estado.torres.T1.eventoIds, ["E1", "E2", "E3", "E4"]);
  });
  it("cierra_tras_15_min", () => {
    const s = sim();
    s.paso(T0, [abre(1, "T1", T0), abre(2, "T1", T0), abre(3, "T1", T0)]);
    const t = T0 + 5 * MIN;
    s.paso(t, [cierra(1, "T1", t), cierra(2, "T1", t), cierra(3, "T1", t)]);
    assert.deepEqual(s.paso(t + 14 * MIN), []);
    const c = s.paso(t + 15 * MIN);
    assert.deepEqual(c, [{ tipo: "cierra", alcance: "torre", clave: "T1", eventoIds: ["E1", "E2", "E3"] }]);
    assert.deepEqual(s.estado.torres, {});
  });
  it("no_cierra_con_un_ap_abierto", () => {
    const s = sim();
    s.paso(T0, [abre(1, "T1", T0), abre(2, "T1", T0), abre(3, "T1", T0)]);
    s.paso(T0 + MIN, [cierra(1, "T1", T0 + MIN), cierra(2, "T1", T0 + MIN)]);
    assert.deepEqual(s.paso(T0 + 60 * MIN), []);
  });
  it("recaida_antes_de_15_no_cierra", () => {
    const s = sim();
    s.paso(T0, [abre(1, "T1", T0), abre(2, "T1", T0), abre(3, "T1", T0)]);
    const t = T0 + 5 * MIN;
    s.paso(t, [cierra(1, "T1", t), cierra(2, "T1", t), cierra(3, "T1", t)]);
    s.paso(t + 10 * MIN, [reabre(2, "T1", t + 10 * MIN)]);
    assert.deepEqual(s.paso(t + 20 * MIN), []);
    s.paso(t + 21 * MIN, [cierra(2, "T1", t + 21 * MIN)]);
    assert.deepEqual(s.paso(t + 35 * MIN), []); // 14 min desde el ultimo cierre
    assert.equal(s.paso(t + 36 * MIN)[0].tipo, "cierra");
  });
  it("cierre_se_evalua_con_cambios_vacios", () => {
    const s = sim();
    s.paso(T0, [abre(1, "T1", T0), abre(2, "T1", T0), abre(3, "T1", T0)]);
    s.paso(T0 + MIN, [cierra(1, "T1", T0 + MIN), cierra(2, "T1", T0 + MIN), cierra(3, "T1", T0 + MIN)]);
    assert.equal(s.paso(T0 + 16 * MIN, []).length, 1);
  });
  it("no_muta_el_estado_y_es_json", () => {
    const s = sim();
    s.paso(T0, [abre(1, "T1", T0), abre(2, "T1", T0), abre(3, "T1", T0)]);
    const copia = JSON.stringify(s.estado);
    agrupar(s.estado, [abre(4, "T1", T0 + 1000)], T0 + 1000, 324, U);
    assert.equal(JSON.stringify(s.estado), copia);
    assert.deepEqual(JSON.parse(copia), s.estado);
  });
  it("alternante_un_incidente: Yrigoyen, 13 AP, 3 oleadas", () => {
    const s = sim();
    const t1 = Date.parse("2026-11-05T10:01:27Z");
    const t2 = Date.parse("2026-11-05T10:05:57Z");
    const t3 = Date.parse("2026-11-05T10:09:57Z");
    const A = [1, 2, 3, 4, 5, 6, 7];
    const B = [8, 9, 10, 11, 12, 13];
    s.paso(t1, A.map((i) => abre(i, "YRIGOYEN", t1)));
    s.paso(t1 + 2 * MIN, A.map((i) => cierra(i, "YRIGOYEN", t1 + 2 * MIN)));
    s.paso(t2, B.map((i) => abre(i, "YRIGOYEN", t2)));
    s.paso(t2 + 2 * MIN, B.map((i) => cierra(i, "YRIGOYEN", t2 + 2 * MIN)));
    s.paso(t3, B.map((i) => reabre(i, "YRIGOYEN", t3)));
    s.paso(t3 + 2 * MIN, B.map((i) => cierra(i, "YRIGOYEN", t3 + 2 * MIN)));
    assert.equal(s.de("abre", "torre").length, 1);
    assert.equal(s.de("cierra", "torre").length, 0);
    assert.equal(s.estado.torres.YRIGOYEN.eventoIds.length, 13);
    s.paso(t3 + 18 * MIN, []);
    assert.equal(s.de("cierra", "torre").length, 1);
    assert.equal(s.de("cierra", "torre")[0].eventoIds.length, 13);
    assert.deepEqual(s.estado.torres, {});
  });
});

describe("incidentes de red", () => {
  const caen = (n0, n, torres, ts) => Array.from({ length: n }, (_, k) => abre(n0 + k, torres[k % torres.length], ts));
  it("red_25_pct_en_mas_de_una_torre", () => {
    const s = sim(100);
    const c = s.paso(T0, caen(1, 26, ["A", "B"], T0));
    assert.equal(c.length, 1);
    assert.equal(c[0].tipo, "abre");
    assert.equal(c[0].alcance, "red");
    assert.equal(c[0].clave, "red");
    assert.equal(c[0].eventoIds.length, 26);
    assert.equal(s.de("abre", "torre").length, 0);
  });
  it("exactamente_25_pct_no_es_red", () => {
    const s = sim(100);
    s.paso(T0, caen(1, 25, ["A", "B"], T0));
    assert.equal(s.estado.red, null);
  });
  it("red_una_sola_torre_no_es_red", () => {
    const s = sim(100);
    s.paso(T0, caen(1, 40, ["A"], T0));
    assert.equal(s.estado.red, null);
    assert.equal(s.de("abre", "torre").length, 1);
  });
  it("sin_torre_cuenta_para_el_porcentaje_no_como_torre", () => {
    const s = sim(100);
    s.paso(T0, [...caen(1, 24, [null], T0), abre(100, "A", T0), abre(101, "A", T0)]);
    assert.equal(s.estado.red, null); // una sola torre
    s.paso(T0 + 1000, [abre(102, "B", T0 + 1000)]);
    assert.ok(s.estado.red);
  });
  it("red_absorbe_torres_abiertas_y_acepta_mas", () => {
    const s = sim(100);
    s.paso(T0, [abre(1, "A", T0), abre(2, "A", T0), abre(3, "A", T0)]);
    const c = s.paso(T0 + 30000, caen(10, 23, ["B", "C"], T0 + 30000));
    assert.deepEqual(c[0], { tipo: "cierra", alcance: "torre", clave: "A", eventoIds: ["E1", "E2", "E3"], motivo: "absorbido" });
    const abreRed = c.find((x) => x.tipo === "abre" && x.alcance === "red");
    assert.equal(abreRed.eventoIds.length, 26);
    assert.ok(abreRed.eventoIds.includes("E1"));
    assert.deepEqual(s.estado.torres, {});
    const d = s.paso(T0 + 10 * MIN, [abre(50, "A", T0 + 10 * MIN)]);
    assert.deepEqual(d, [{ tipo: "suma", alcance: "red", clave: "red", eventoIds: ["E50"] }]);
  });
  it("torre_abierta_hace_mas_de_60s_no_se_absorbe_y_no_hay_ids_repetidos", () => {
    const s = sim(100);
    s.paso(T0, [abre(1, "A", T0), abre(2, "A", T0), abre(3, "A", T0)]);
    const t = T0 + 10 * MIN;
    const c = s.paso(t, [abre(50, "A", t), ...caen(100, 26, ["B", "C"], t)]);
    assert.equal(c.filter((x) => x.tipo === "cierra").length, 0);
    assert.ok(s.estado.torres.A);
    assert.deepEqual(s.estado.torres.A.eventoIds, ["E1", "E2", "E3", "E50"]);
    assert.ok(s.estado.red);
    assert.ok(!s.estado.red.eventoIds.includes("E50"));
    const todos = [...s.estado.red.eventoIds, ...Object.values(s.estado.torres).flatMap((i) => i.eventoIds)];
    assert.equal(new Set(todos).size, todos.length);
    // evento nuevo de torre con incidente viejo: va a su torre; de torre sin incidente: a la red
    const d = s.paso(t + 1000, [abre(60, "A", t + 1000), abre(61, "D", t + 1000)]);
    assert.deepEqual(d, [
      { tipo: "suma", alcance: "torre", clave: "A", eventoIds: ["E60"] },
      { tipo: "suma", alcance: "red", clave: "red", eventoIds: ["E61"] },
    ]);
  });
  it("red_con_torre_absorbida_no_cierra_con_un_ap_abierto", () => {
    const s = sim(100);
    s.paso(T0, [abre(1, "A", T0), abre(2, "A", T0), abre(3, "A", T0)]);
    const t = T0 + 30000;
    s.paso(t, caen(10, 23, ["B", "C"], t));
    assert.equal(s.estado.red.eventoIds.length, 26);
    const cerrar = s.estado.red.eventoIds.filter((id) => id !== "E1");
    const t1 = t + MIN;
    s.paso(t1, cerrar.map((id) => cierra(Number(id.slice(1)), "A", t1)));
    assert.deepEqual(s.paso(t1 + 30 * MIN), []);
    assert.ok(s.estado.red);
    const t2 = t1 + 31 * MIN;
    s.paso(t2, [cierra(1, "A", t2)]);
    assert.deepEqual(s.paso(t2 + 14 * MIN), []);
    assert.equal(s.paso(t2 + 15 * MIN)[0].alcance, "red");
  });
  it("ultimoCierreTs_no_retrocede", () => {
    const s = sim();
    s.paso(T0, [abre(1, "T1", T0), abre(2, "T1", T0), abre(3, "T1", T0)]);
    const t = T0 + 20 * MIN;
    s.paso(t, [cierra(1, "T1", t), cierra(2, "T1", t - 5 * MIN)]);
    s.paso(t + MIN, [cierra(3, "T1", t - 10 * MIN)]);
    assert.equal(s.estado.torres.T1.ultimoCierreTs, t);
    assert.deepEqual(s.paso(t + 14 * MIN), []);
    assert.equal(s.paso(t + 15 * MIN).length, 1);
  });
  it("rotulo_cnmaestro_en_el_incidente_de_red", () => {
    const s = sim(100);
    const r = "Posible falla de cnMaestro o de su enlace";
    const c = s.paso(T0, caen(1, 30, ["A", "B"], T0), { rotulo: r });
    assert.equal(c.find((x) => x.tipo === "abre" && x.alcance === "red").rotulo, r);
    assert.equal(s.estado.red.rotulo, r);
  });
  it("red_cierra_tras_15_min", () => {
    const s = sim(100);
    s.paso(T0, caen(1, 30, ["A", "B"], T0));
    const t = T0 + MIN;
    s.paso(t, Array.from({ length: 30 }, (_, k) => cierra(1 + k, k % 2 ? "B" : "A", t)));
    const c = s.paso(t + 15 * MIN);
    assert.equal(c.length, 1);
    assert.equal(c[0].alcance, "red");
    assert.equal(c[0].tipo, "cierra");
    assert.equal(s.estado.red, null);
  });

describe("C1: sin contacto prolongado no retiene el incidente", () => {
  const prolongado = (i, torre, ts, activo = true) => ({ mac: `AP${i}`, torre, eventoId: `E${i}`, cambio: { tipo: "prolongado", activo, inicioTs: ts } });
  it("un_evento_prolongado_no_mantiene_abierto_su_incidente", () => {
    const s = sim();
    s.paso(T0, [abre(1, "T", T0), abre(2, "T", T0), abre(3, "T", T0)]);
    s.paso(T0 + MIN, [cierra(2, "T", T0 + MIN), cierra(3, "T", T0 + MIN)]);
    s.paso(T0 + 1440 * MIN, []);
    assert.equal(s.de("cierra", "torre").length, 0, "sin marca sigue abierto");
    s.paso(T0 + 1441 * MIN, [prolongado(1, "T", T0)]);
    s.paso(T0 + 1457 * MIN, []);
    assert.equal(s.de("cierra", "torre").length, 1);
    assert.equal(s.estado.torres.T, undefined);
  });
  it("si_el_ap_vuelve_deja_de_ser_prolongado_y_cuenta_otra_vez", () => {
    const s = sim();
    s.paso(T0, [abre(1, "T", T0), abre(2, "T", T0), abre(3, "T", T0)]);
    s.paso(T0 + MIN, [cierra(2, "T", T0 + MIN), cierra(3, "T", T0 + MIN), prolongado(1, "T", T0)]);
    s.paso(T0 + 2 * MIN, [prolongado(1, "T", T0, false)]);
    s.paso(T0 + 30 * MIN, []);
    assert.equal(s.de("cierra", "torre").length, 0);
  });
  it("cerrar_un_evento_prolongado_lo_saca_de_la_lista", () => {
    const s = sim();
    s.paso(T0, [abre(1, "T", T0), prolongado(1, "T", T0)]);
    assert.deepEqual(s.estado.prolongados, ["E1"]);
    s.paso(T0 + MIN, [cierra(1, "T", T0 + MIN)]);
    assert.deepEqual(s.estado.prolongados, []);
  });
});

describe("C3: eventos con inicio incierto", () => {
  const incierto = (i, torre, ts) => abre(i, torre, ts, { inicioIncierto: true, clase: "ap_sin_contacto" });
  it("tres_inciertos_de_una_torre_abren_un_incidente_rotulado_sin_ventana", () => {
    const s = sim();
    s.paso(T0, [incierto(1, "T", T0), incierto(2, "T", T0)]);
    const c = s.paso(T0 + 30 * MIN, [incierto(3, "T", T0 + 30 * MIN), incierto(4, "T", T0 + 30 * MIN)]);
    assert.deepEqual(c, [{ tipo: "abre", alcance: "torre", clave: "T", eventoIds: ["E1", "E2", "E3", "E4"], rotulo: "Ya estaban caídos al primer contacto" }]);
    assert.equal(s.estado.torres.T.rotulo, "Ya estaban caídos al primer contacto");
    assert.deepEqual(s.estado.inciertos, [], "los agrupados salen de la lista");
    const d = s.paso(T0 + 31 * MIN, [abre(5, "T", T0 + 31 * MIN)]);
    assert.deepEqual(d, [{ tipo: "suma", alcance: "torre", clave: "T", eventoIds: ["E5"] }], "una caída posterior se suma");
  });
  it("dos_inciertos_de_una_torre_no_abren", () => {
    const s = sim();
    assert.deepEqual(s.paso(T0, [incierto(1, "T", T0), incierto(2, "T", T0), incierto(3, "OTRA", T0)]), []);
    assert.deepEqual(s.estado.torres, {});
  });
  it("los_prolongados_no_cuentan_para_agrupar_inciertos", () => {
    const s = sim();
    const prol = (i) => ({ mac: `AP${i}`, torre: "T", eventoId: `E${i}`, cambio: { tipo: "prolongado", activo: true, inicioTs: T0 } });
    s.paso(T0, [incierto(1, "T", T0), incierto(2, "T", T0), prol(1), prol(2)]);
    assert.deepEqual(s.paso(T0 + MIN, [incierto(3, "T", T0 + MIN)]), []);
  });
  it("si_el_incidente_cierra_por_prolongados_no_se_reabre_con_los_mismos_ap", () => {
    const s = sim();
    s.paso(T0, [incierto(1, "T", T0), incierto(2, "T", T0), incierto(3, "T", T0)]);
    const prol = (i) => ({ mac: `AP${i}`, torre: "T", eventoId: `E${i}`, cambio: { tipo: "prolongado", activo: true, inicioTs: T0 } });
    s.paso(T0 + 1441 * MIN, [prol(1), prol(2), prol(3)]);
    s.paso(T0 + 1457 * MIN, []);
    assert.equal(s.de("cierra", "torre").length, 1);
    s.paso(T0 + 1458 * MIN, []);
    s.paso(T0 + 1459 * MIN, []);
    assert.equal(s.de("abre", "torre").length, 1, "no se abre otro con los mismos AP");
  });
  it("no_cuentan_para_abrir_un_incidente_de_red", () => {
    const s = sim(4);
    assert.deepEqual(s.paso(T0, [incierto(1, "A", T0), incierto(2, "B", T0)]), []);
    assert.equal(s.estado.red, null);
  });
  it("se_unen_si_la_torre_abre_uno_incluidos_los_que_ya_estaban_abiertos", () => {
    const s = sim();
    s.paso(T0, [incierto(1, "T", T0), incierto(2, "T", T0), incierto(9, "OTRA", T0)]);
    const c = s.paso(T0 + 10 * MIN, [abre(3, "T", T0 + 10 * MIN), abre(4, "T", T0 + 10 * MIN), abre(5, "T", T0 + 10 * MIN)]);
    const ap = c.find((x) => x.tipo === "abre");
    assert.deepEqual([...ap.eventoIds].sort(), ["E1", "E2", "E3", "E4", "E5"]);
    assert.ok(!s.estado.torres.T.eventoIds.includes("E9"));
  });
  it("uno_cerrado_antes_no_se_une", () => {
    const s = sim();
    s.paso(T0, [incierto(1, "T", T0), incierto(2, "T", T0)]);
    s.paso(T0 + MIN, [cierra(1, "T", T0 + MIN)]);
    const c = s.paso(T0 + 10 * MIN, [abre(3, "T", T0 + 10 * MIN), abre(4, "T", T0 + 10 * MIN), abre(5, "T", T0 + 10 * MIN)]);
    assert.deepEqual([...c.find((x) => x.tipo === "abre").eventoIds].sort(), ["E2", "E3", "E4", "E5"]);
  });
  it("uno_que_abre_con_el_incidente_ya_abierto_se_suma", () => {
    const s = sim();
    s.paso(T0, [abre(3, "T", T0), abre(4, "T", T0), abre(5, "T", T0)]);
    const c = s.paso(T0 + MIN, [incierto(1, "T", T0 + MIN)]);
    assert.deepEqual(c, [{ tipo: "suma", alcance: "torre", clave: "T", eventoIds: ["E1"] }]);
  });
  it("se_unen_al_incidente_de_red_si_su_torre_esta_en_la_ventana", () => {
    const s = sim(8);
    s.paso(T0, [incierto(1, "A", T0), incierto(9, "Z", T0)]);
    const c = s.paso(T0 + 10 * MIN, [abre(2, "A", T0 + 10 * MIN), abre(3, "B", T0 + 10 * MIN), abre(4, "B", T0 + 10 * MIN)]);
    const ap = c.find((x) => x.tipo === "abre" && x.alcance === "red");
    assert.ok(ap.eventoIds.includes("E1"));
    assert.ok(!ap.eventoIds.includes("E9"), "Z no está en la ventana");
  });
});
});

describe("incidente de torre con cualquier muestrasSinContacto permitido", () => {
  for (const muestrasSinContacto of [1, 2, 3, 4, 6, 10]) {
    it(`${muestrasSinContacto} muestras`, () => {
      const u = { ...U, muestrasSinContacto };
      const detectores = {};
      let agrupador = estadoInicialAgrupador();
      const abiertos = [];
      for (let i = 0; i < 26; i++) {
        const ts = T0 + i * 30000;
        const cambios = [];
        for (const mac of ["A", "B", "C"]) {
          const r = evaluar(detectores[mac] ?? estadoInicial(), { ts, clientes: i < 12 ? 20 : null, enLinea: i < 12, dnTime: null }, u);
          detectores[mac] = r.estado;
          for (const cambio of r.cambios) cambios.push({ mac, torre: "T1", eventoId: `${mac}|${cambio.inicioTs}`, cambio });
        }
        const g = agrupar(agrupador, cambios, ts, 324, u);
        agrupador = g.estado;
        abiertos.push(...g.cambios.filter((c) => c.tipo === "abre"));
      }
      assert.equal(abiertos.length, 1);
      assert.equal(abiertos[0].eventoIds.length, 3);
    });
  }
});
