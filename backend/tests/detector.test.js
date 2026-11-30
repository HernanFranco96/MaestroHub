import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { estadoInicial, evaluar } from "../src/comparador/detector.js";
import { mediana, banda } from "../src/comparador/estadistica.js";
import { umbrales as U } from "../src/config/umbrales.js";

const PASO = 30000;
const T0 = 1_700_000_000_000;

// Simulador: lleva estado y reloj; `dar` acepta numeros (clientes en linea), false (sin contacto), null (clientes null) o "hueco".
function sim() {
  const s = { estado: estadoInicial(), ts: T0, cambios: [] };
  s.dar = (...vals) => {
    for (const v of vals) {
      const m = { ts: s.ts, clientes: 0, offline: 0, nosta: 0, enLinea: true, lstUpd: s.ts, hueco: false };
      if (v === false) m.enLinea = false;
      else if (v === null) m.clientes = null;
      else if (v === "falsaNull") { m.enLinea = false; m.clientes = null; }
      else if (v === "hueco") m.hueco = true;
      else m.clientes = v;
      const r = evaluar(s.estado, m, U);
      s.estado = r.estado;
      s.cambios.push(...r.cambios);
      s.ts += PASO;
    }
    return s;
  };
  s.salta = (ms) => { s.ts += ms; return s; };
  s.rep = (v, n) => s.dar(...Array(n).fill(v));
  s.ultimo = () => s.cambios[s.cambios.length - 1];
  return s;
}
const base = (n = 10, v = 40) => sim().rep(v, n);

describe("estadistica", () => {
  it("mediana y banda", () => {
    assert.equal(mediana([3, 1, 2]), 2);
    assert.equal(mediana([1, 2, 3, 4]), 2.5);
    assert.equal(mediana([]), null);
    assert.deepEqual(banda([1, 2, 3, 4, 5]), { mediana: 3, q1: 2, q3: 4, n: 5 });
    assert.equal(banda([]).n, 0);
  });
});

describe("detector por AP", () => {
  it("caida_brusca_abre", () => {
    const s = base().dar(28);
    assert.equal(s.cambios.length, 1);
    assert.deepEqual(s.cambios[0], { tipo: "abre", clase: "clientes_en_linea", inicioTs: T0 + 10 * PASO, referencia: 40 });
  });

  it("no_abre_bajo_pct", () => {
    assert.equal(base().dar(30).cambios.length, 0);
  });

  it("no_abre_bajo_minimo", () => {
    assert.equal(base(10, 10).dar(6).cambios.length, 0);
  });

  it("perdida_total", () => {
    const s = base(5, 5).dar(0);
    assert.equal(s.cambios.length, 1);
    assert.equal(s.cambios[0].clase, "clientes_en_linea");
    assert.equal(s.cambios[0].referencia, 5);
  });

  it("ap_sin_contacto", () => {
    const s = base();
    s.estado = evaluar(s.estado, { ts: s.ts, clientes: 2, enLinea: false, hueco: false }, U).estado;
    s.ts += PASO;
    const r = evaluar(s.estado, { ts: s.ts, clientes: 2, enLinea: false, hueco: false }, U);
    assert.equal(r.cambios.length, 1);
    assert.equal(r.cambios[0].tipo, "abre");
    assert.equal(r.cambios[0].clase, "ap_sin_contacto");
    assert.equal(r.cambios[0].inicioTs, T0 + 10 * PASO); // primera falsa
    assert.equal(r.cambios[0].referencia, 40);
  });

  it("una_sola_falsa_no_abre", () => {
    assert.equal(base().dar(false).cambios.length, 0);
    assert.equal(base().dar(false, 40, false).cambios.length, 0); // la racha se reinicia con una muestra en linea
  });

  it("ap_sin_contacto_sin_historia: offline desde las dos primeras muestras abre con referencia null", () => {
    const s = sim().dar(false, false);
    assert.deepEqual(s.cambios, [{ tipo: "abre", clase: "ap_sin_contacto", inicioTs: T0, referencia: null, inicioIncierto: true }]);
  });

  it("reclasifica", () => {
    const s = base().dar(16, false);
    assert.equal(s.cambios.length, 1); // 16 abrio; una falsa no reclasifica
    const inicio = s.cambios[0].inicioTs;
    s.dar(false);
    assert.equal(s.cambios.length, 2);
    assert.deepEqual(s.cambios[1], { tipo: "reclasifica", clase: "ap_sin_contacto", inicioTs: inicio, referencia: 40 });
  });

  it("reclasifica_serie_R4: 40 -> 16 (en linea) -> 0 (false) -> 0 (false)", () => {
    const s = base().dar(16);
    assert.equal(s.cambios.length, 1);
    s.dar(false);
    assert.equal(s.cambios.length, 1);
    s.dar(false);
    assert.equal(s.ultimo().tipo, "reclasifica");
    assert.equal(s.ultimo().inicioTs, s.cambios[0].inicioTs);
  });

  it("gradual", () => {
    const s = sim();
    for (let i = 0; i < 20; i++) s.dar(40 - i); // 40..21, saltos de 1
    assert.equal(s.cambios.length, 1);
    assert.equal(s.cambios[0].tipo, "abre");
    assert.equal(s.cambios[0].clase, "gradual");
    assert.equal(s.cambios[0].referencia, 38); // mediana de 40,39,38,37,36
  });

  it("no_gradual_si_rebota", () => {
    const s = sim();
    for (let i = 0; i < 12; i++) s.dar(40 - i);
    for (let i = 0; i < 8; i++) s.dar(30 + i);
    assert.equal(s.cambios.length, 0);
  });

  it("no_gradual_con_salto_brusco: el salto brusco abre un evento brusco, no gradual", () => {
    const s = base(5).dar(27);
    assert.equal(s.cambios[0].clase, "clientes_en_linea");
  });

  it("sin_referencia", () => {
    assert.equal(base(4).dar(0).cambios.length, 0);
  });

  it("referencia_con_5", () => {
    const s = base(5).dar(0);
    assert.equal(s.cambios.length, 1);
    assert.equal(s.cambios[0].tipo, "abre");
  });

  it("offline_no_alimenta", () => {
    // 4 validas con falsas intercaladas: nunca llega a 5 validas, asi que una caida no abre.
    const s = sim().dar(40, 40, false, 40, 40, false, 0);
    assert.equal(s.cambios.length, 0);
    assert.equal(s.estado.ventana.length, 5); // 4 validas mas el 0 final
  });

  it("cierra_con_4", () => {
    const s = base().dar(20);
    s.dar(36, 36, 36);
    assert.equal(s.cambios.length, 1);
    s.dar(36);
    assert.equal(s.cambios.length, 2);
    assert.equal(s.ultimo().tipo, "cierra");
    assert.equal(s.ultimo().cierre, "recuperado");
    assert.equal(s.ultimo().referencia, 40);
  });

  it("cierra_exige_seguidas: una muestra baja reinicia la cuenta", () => {
    const s = base().dar(20, 36, 36, 36, 30, 36, 36, 36);
    assert.equal(s.cambios.length, 1);
    s.dar(36);
    assert.equal(s.ultimo().tipo, "cierra");
  });

  it("referencia_fija", () => {
    const s = base().dar(20);
    for (let i = 0; i < 30; i++) s.dar(18 + (i % 3));
    assert.equal(s.estado.evento.referencia, 40);
    assert.equal(s.cambios.length, 1);
  });

  it("sin_recuperacion", () => {
    const s = base().dar(28);
    const n = U.sinRecuperacionMs / PASO;
    s.rep(28, n - 1);
    assert.equal(s.cambios.length, 1);
    s.dar(28);
    assert.equal(s.ultimo().tipo, "cierra");
    assert.equal(s.ultimo().cierre, "sin_recuperacion");
    // recalcula: sin reapertura y la nueva referencia sale de las muestras posteriores
    s.rep(28, 10).dar(18);
    assert.equal(s.ultimo().tipo, "abre"); // no "reabre": sin_recuperacion no reabre
    assert.equal(s.ultimo().referencia, 28);
  });

  it("ap_no_vuelve", () => {
    const s = base().dar(false, false);
    s.rep(false, (3 * 3600000) / PASO);
    assert.equal(s.cambios.length, 1);
    assert.ok(s.estado.evento);
  });

  it("sin_contacto_solo_tiene_sin_recuperacion_tras_volver_en_linea", () => {
    const s = base().dar(false, false);
    s.rep(false, 300);
    assert.equal(s.cambios.length, 1);
    s.rep(10, U.sinRecuperacionMs / PASO);
    assert.equal(s.cambios.length, 1);
    s.dar(10);
    assert.equal(s.ultimo().cierre, "sin_recuperacion");
  });

  it("ap_sin_contacto_vuelve: cierra tras 4 muestras al 90 % de la referencia", () => {
    const s = base().dar(false, false, 38, 38, 38);
    assert.equal(s.cambios.length, 1);
    s.dar(38);
    assert.equal(s.ultimo().tipo, "cierra");
    assert.equal(s.ultimo().cierre, "recuperado");
  });

  it("referencia_null_vuelve: cierra con 4 en linea sin importar los clientes", () => {
    const s = sim().dar(false, false, 0, 0, 0);
    assert.equal(s.cambios.length, 1);
    s.dar(0);
    assert.equal(s.ultimo().tipo, "cierra");
    assert.equal(s.ultimo().cierre, "recuperado");
    assert.equal(s.ultimo().referencia, null);
  });

  it("recaida_reabre", () => {
    const s = base().dar(20, 38, 38, 38, 38);
    assert.equal(s.ultimo().tipo, "cierra");
    const inicio = s.cambios[0].inicioTs;
    const fin = s.ultimo().finTs;
    s.salta(20 * 60000 - PASO);
    s.dar(20);
    assert.ok(s.ts - PASO - fin <= U.recaidaMs);
    assert.deepEqual(s.ultimo(), { tipo: "reabre", clase: "clientes_en_linea", inicioTs: inicio, referencia: 40 });
    // y un cierre posterior emite cierra de nuevo
    s.dar(38, 38, 38, 38);
    assert.equal(s.ultimo().tipo, "cierra");
    assert.equal(s.ultimo().referencia, 40);
  });

  it("recaida_tarde", () => {
    const s = base().dar(20, 38, 38, 38, 38);
    // 40 min despues de cerrar, con muestras normales entre medio
    s.rep(38, 80);
    s.dar(20);
    assert.equal(s.ultimo().tipo, "abre");
    assert.equal(s.ultimo().referencia, 38);
  });

  it("recaida_tarde_sin_muestras_intermedias: pasado recaidaMs ya no reabre", () => {
    const s = base().dar(20, 38, 38, 38, 38);
    s.rep(38, 5).salta(40 * 60000);
    s.dar(38, 38, 38, 38, 38, 20);
    assert.equal(s.ultimo().tipo, "abre");
  });

  it("recaida_sin_contacto_reabre", () => {
    const s = base().dar(20, 38, 38, 38, 38);
    s.dar(false, false);
    assert.equal(s.ultimo().tipo, "reabre");
    assert.equal(s.ultimo().clase, "ap_sin_contacto");
    assert.equal(s.ultimo().referencia, 40);
  });

  it("hueco_no_es_caida", () => {
    const s = base().dar("hueco", "hueco", "hueco");
    assert.equal(s.cambios.length, 0);
    assert.equal(s.estado.ventana.length, 10);
    // un hueco ni cuenta ni reinicia la racha de falsas
    assert.equal(base().dar(false, "hueco").cambios.length, 0);
    assert.equal(base().dar(false, "hueco", false).cambios[0].inicioTs, T0 + 10 * PASO);
  });

  it("hueco_largo_reinicia", () => {
    const s = base().salta(U.huecoReiniciaMs + PASO);
    s.dar(10); // con la ventana vieja seria caida; tras el hueco no
    assert.equal(s.cambios.length, 0);
    assert.equal(s.estado.ventana.length, 1);
    s.rep(10, 10);
    assert.equal(s.cambios.length, 0);
  });

  it("hueco_largo_con_evento_abierto: sigue abierto con referencia fija", () => {
    const s = base().dar(20).salta(U.huecoReiniciaMs + PASO);
    s.dar(20, 20, 20, 20, 20);
    assert.equal(s.cambios.length, 1);
    assert.equal(s.estado.evento.referencia, 40);
  });

  it("null_no_es_caida", () => {
    const s = base().dar(null, null, null);
    assert.equal(s.cambios.length, 0);
    assert.equal(s.estado.ventana.length, 10);
  });

  it("null_no_reinicia_racha_de_falsas", () => {
    const s = base().dar(false, null, false);
    assert.equal(s.cambios.length, 1);
    assert.equal(s.cambios[0].clase, "ap_sin_contacto");
    const m = { ts: s.ts, clientes: 5, enLinea: null, hueco: false };
    assert.deepEqual(evaluar(s.estado, m, U).cambios, []);
  });

  it("evaluar_no_muta_la_entrada", () => {
    const s = base().dar(20);
    const antes = JSON.stringify(s.estado);
    const r = evaluar(s.estado, { ts: s.ts, clientes: 38, enLinea: true, hueco: false }, U);
    assert.equal(JSON.stringify(s.estado), antes);
    assert.notEqual(r.estado, s.estado);
    const congelado = JSON.parse(antes);
    (function congelar(o) { Object.freeze(o); for (const v of Object.values(o)) if (v && typeof v === "object") congelar(v); })(congelado);
    assert.doesNotThrow(() => evaluar(congelado, { ts: s.ts, clientes: 38, enLinea: true, hueco: false }, U));
  });

  it("false_con_clientes_null_abre", () => {
    const s = base().dar("falsaNull");
    assert.equal(s.cambios.length, 0);
    s.dar("falsaNull");
    assert.deepEqual(s.cambios, [{ tipo: "abre", clase: "ap_sin_contacto", inicioTs: T0 + 10 * PASO, referencia: 40 }]);
  });

  it("corte_con_clientes_null_no_cierra_recuperado", () => {
    const s = base().dar(20, 38, 38, 38);
    s.dar("falsaNull", "falsaNull", "falsaNull", 38);
    assert.equal(s.cambios.some((c) => c.tipo === "cierra"), false);
    assert.equal(s.estado.evento.recup, 1);
  });

  it("recaida_con_ventana_llena_tras_sin_contacto_sin_referencia", () => {
    // (a) ap_sin_contacto con referencia null cierra; luego una caida total contra la mediana de la ventana reabre
    const s = sim().dar(false, false).rep(40, 14);
    assert.equal(s.ultimo().tipo, "cierra");
    s.dar(0);
    assert.deepEqual(s.ultimo(), { tipo: "reabre", clase: "clientes_en_linea", inicioTs: T0, referencia: 40 });
  });

  it("recaida_contra_mediana_si_la_original_era_baja", () => {
    // (b) la referencia original (10) no detecta 40 -> 12, la mediana de la ventana (40) si
    const s = base(10, 10).dar(0).rep(40, 14);
    assert.equal(s.ultimo().tipo, "cierra");
    assert.equal(s.ultimo().referencia, 10);
    s.dar(12);
    assert.equal(s.ultimo().tipo, "reabre");
    assert.equal(s.ultimo().referencia, 40);
  });

  it("no_gradual_con_salto_brusco_dentro_de_la_ventana", () => {
    // Ventana de 20: medianas 30 -> 20 (cumple caida), pero hay un salto 30 -> 20 de golpe, y ninguna muestra es brusca contra su mediana.
    const s = sim().rep(30, 5).dar(26, 24, 22, 22, 22).rep(30, 3).rep(20, 7);
    assert.equal(s.estado.gradual.length, 20);
    assert.equal(s.cambios.length, 0);
  });

  it("estado_serializable_y_reanudable", () => {
    const s = base().dar(20, 38);
    const restaurado = JSON.parse(JSON.stringify(s.estado));
    assert.deepEqual(restaurado, s.estado);
    const m = { ts: s.ts, clientes: 38, enLinea: true, hueco: false };
    assert.deepEqual(evaluar(restaurado, m, U), evaluar(s.estado, m, U));
  });
});

describe("ventanas ajustables en caliente", () => {
  it("bajar_ventana_recorta_el_buffer_y_la_mediana_usa_solo_esas_muestras", () => {
    const s = sim().rep(10, 7).rep(40, 3);
    assert.equal(s.estado.ventana.length, 10);
    const u3 = { ...U, ventana: 3, minMuestras: 3 };
    const m = (ts, c) => ({ ts, clientes: c, offline: 0, nosta: c, enLinea: true, lstUpd: ts, hueco: false });
    let r = evaluar(s.estado, m(s.ts, 40), u3);
    assert.equal(r.estado.ventana.length, 3, "recortado hasta el tamaño nuevo");
    assert.deepEqual(r.estado.ventana.map((x) => x.c), [40, 40, 40]);
    r = evaluar(r.estado, m(s.ts + PASO, 20), u3);
    assert.equal(r.cambios.length, 1, "la referencia es 40 (solo esas 3), no 10");
    assert.equal(r.cambios[0].referencia, 40);
  });

  it("bajar_ventanaGradual_recorta_el_buffer_gradual", () => {
    const s = sim().rep(30, 20);
    assert.equal(s.estado.gradual.length, 20);
    const r = evaluar(s.estado, { ts: s.ts, clientes: 30, offline: 0, nosta: 30, enLinea: true, lstUpd: s.ts, hueco: false }, { ...U, ventanaGradual: 5 });
    assert.equal(r.estado.gradual.length, 5);
  });
});

describe("C3: inicio al primer contacto o tras un hueco", () => {
  const falsa = (ts, dnTime) => ({ ts, clientes: 0, enLinea: false, hueco: false, ...(dnTime !== undefined ? { dnTime } : {}) });
  const viva = (ts, c = 20) => ({ ts, clientes: c, enLinea: true, hueco: false });
  function correr(muestras) {
    let estado = estadoInicial();
    const cambios = [];
    for (const m of muestras) {
      const r = evaluar(estado, m, U);
      estado = r.estado;
      cambios.push(...r.cambios);
    }
    return { estado, cambios };
  }

  it("primer_contacto_con_dnTime: incierto y con el dnTime como inicio real", () => {
    const dn = T0 - 3600000;
    const [abre] = correr([falsa(T0, dn), falsa(T0 + PASO, dn)]).cambios;
    assert.equal(abre.tipo, "abre");
    assert.equal(abre.inicioTs, T0, "la identidad del evento sigue siendo la primera muestra");
    assert.equal(abre.inicioReal, dn);
    assert.equal(abre.inicioIncierto, true);
  });

  it("primer_contacto_sin_dnTime: incierto, sin inicio real", () => {
    const [abre] = correr([falsa(T0), falsa(T0 + PASO)]).cambios;
    assert.equal(abre.inicioIncierto, true);
    assert.equal(abre.inicioReal, undefined);
  });

  it("dnTime_en_segundos_se_acepta; basura_y_futuro_no", () => {
    assert.equal(correr([falsa(T0, Math.floor((T0 - 60000) / 1000)), falsa(T0 + PASO, Math.floor((T0 - 60000) / 1000))]).cambios[0].inicioReal, Math.floor((T0 - 60000) / 1000) * 1000);
    for (const malo of [T0 + 5000, 0, 12345, Number.NaN, null]) {
      const [abre] = correr([falsa(T0, malo), falsa(T0 + PASO, malo)]).cambios;
      assert.equal(abre.inicioReal, undefined, String(malo));
      assert.equal(abre.inicioIncierto, true, "sin dnTime utilizable sigue siendo incierto");
    }
  });

  it("caida_vista: no es incierto y usa el dnTime si cae entre la última viva y la primera falsa", () => {
    const m = [];
    for (let i = 0; i < 6; i++) m.push(viva(T0 + i * PASO));
    const t = T0 + 6 * PASO;
    const [abre] = correr([...m, falsa(t, t - 14000), falsa(t + PASO, t - 14000)]).cambios;
    assert.equal(abre.inicioTs, t);
    assert.equal(abre.inicioReal, t - 14000);
    assert.equal(abre.inicioIncierto, undefined);
  });

  it("caida_vista_con_dnTime_viejo: no se usa y tampoco es incierto", () => {
    const m = [];
    for (let i = 0; i < 6; i++) m.push(viva(T0 + i * PASO));
    const t = T0 + 6 * PASO;
    const viejo = T0 - 3600000; // anterior a verlo en línea: es de una caída previa
    const [abre] = correr([...m, falsa(t, viejo), falsa(t + PASO, viejo)]).cambios;
    assert.equal(abre.inicioReal, undefined);
    assert.equal(abre.inicioIncierto, undefined);
  });

  it("tras_un_hueco_largo: incierto; el dnTime vale si es posterior a la última viva", () => {
    const t = T0 + 5 * PASO + U.huecoReiniciaMs + 1;
    const m = [];
    for (let i = 0; i < 6; i++) m.push(viva(T0 + i * PASO));
    const enHueco = T0 + 6 * PASO + 60000;
    const [abre] = correr([...m, falsa(t, enHueco), falsa(t + PASO, enHueco)]).cambios;
    assert.equal(abre.inicioIncierto, true);
    assert.equal(abre.inicioReal, enHueco);
    const [abre2] = correr([...m, falsa(t, T0 - 1000), falsa(t + PASO, T0 - 1000)]).cambios;
    assert.equal(abre2.inicioIncierto, true);
    assert.equal(abre2.inicioReal, undefined, "anterior a la última vez que se lo vio en línea");
  });

  it("hueco_corto: no es incierto", () => {
    const m = [];
    for (let i = 0; i < 6; i++) m.push(viva(T0 + i * PASO));
    const t = T0 + 5 * PASO + U.huecoReiniciaMs;
    const [abre] = correr([...m, falsa(t), falsa(t + PASO)]).cambios;
    assert.equal(abre.inicioIncierto, undefined);
  });
});

describe("I3 y M4: lo que lleva el cierre", () => {
  const falsa = (ts) => ({ ts, clientes: 0, enLinea: false, hueco: false });
  const viva = (ts, c, dnTime) => ({ ts, clientes: c, enLinea: true, hueco: false, ...(dnTime ? { dnTime } : {}) });
  const correr = (muestras) => {
    let estado = estadoInicial();
    const cambios = [];
    for (const m of muestras) { const r = evaluar(estado, m, U); estado = r.estado; cambios.push(...r.cambios); }
    return cambios;
  };
  it("cierra_lleva_la_primera_muestra_en_linea_de_la_vuelta_y_los_clientes", () => {
    const t = T0 + 2 * PASO;
    const c = correr([falsa(T0), falsa(T0 + PASO), viva(t, 3, t - 19000), viva(t + PASO, 3), viva(t + 2 * PASO, 3), viva(t + 3 * PASO, 4)]).at(-1);
    assert.equal(c.tipo, "cierra");
    assert.equal(c.enLineaDesde, t);
    assert.equal(c.vueltaTs, t - 19000, "cnMaestro marca la vuelta entre la última falsa y la primera en línea");
    assert.equal(c.clientesAlCierre, 4);
  });
  it("una_falsa_en_medio_reinicia_la_vuelta", () => {
    const t = T0 + 2 * PASO;
    const c = correr([falsa(T0), falsa(T0 + PASO), viva(t, 3), falsa(t + PASO), viva(t + 2 * PASO, 3), viva(t + 3 * PASO, 3), viva(t + 4 * PASO, 3), viva(t + 5 * PASO, 3)]).at(-1);
    assert.equal(c.enLineaDesde, t + 2 * PASO);
    assert.equal(c.vueltaTs, t + 2 * PASO);
  });
  it("un_dnTime_viejo_o_futuro_no_es_la_vuelta", () => {
    const t = T0 + 2 * PASO;
    for (const dn of [T0 - 3600000, t + 5000]) {
      const c = correr([falsa(T0), falsa(T0 + PASO), viva(t, 3, dn), viva(t + PASO, 3), viva(t + 2 * PASO, 3), viva(t + 3 * PASO, 3)]).at(-1);
      assert.equal(c.vueltaTs, t, String(dn));
    }
  });
});

describe("I7: cerrado por el operador", () => {
  const falsa = (ts) => ({ ts, clientes: 0, enLinea: false, hueco: false });
  const viva = (ts, c = 20) => ({ ts, clientes: c, enLinea: true, hueco: false });
  it("no_abre_nada_hasta_verlo_en_linea", () => {
    let e = { ...estadoInicial(), cerradoOperador: true, ultimoTs: T0 };
    for (let i = 1; i < 6; i++) {
      const r = evaluar(e, falsa(T0 + i * PASO), U);
      assert.deepEqual(r.cambios, []);
      e = r.estado;
    }
    assert.equal(e.falsas, 5);
    e = evaluar(e, viva(T0 + 6 * PASO), U).estado;
    assert.equal(e.cerradoOperador, false);
    e = evaluar(e, falsa(T0 + 7 * PASO), U).estado;
    const r = evaluar(e, falsa(T0 + 8 * PASO), U);
    assert.equal(r.cambios[0].tipo, "abre");
    assert.equal(r.cambios[0].inicioIncierto, undefined, "se lo vio en línea justo antes");
  });
});

// Pérdida lenta (horas): bloques de 5 min y ventanas de 1–6 h. El análisis del 30/11 (14 días, 310 AP) encontró solo
// este tipo de caso sin alarma: AP118-TPP-Aguas, 11 → 6 en ~6,5 h.
describe("pérdida lenta", () => {
  const MIN = 60000;
  const muestras = (min) => Math.round((min * MIN) / PASO);
  // `n` muestras bajando de `desde` a `hasta` en escalones de a 1 (nunca un salto brusco)
  const bajar = (s, desde, hasta, n) => { for (let i = 0; i < n; i++) s.dar(Math.round(desde - ((desde - hasta) * (i + 1)) / n)); return s; };

  it("baja_lenta_en_2_horas_abre_gradual_con_la_referencia_previa", () => {
    const s = sim().rep(30, muestras(60));
    bajar(s, 30, 18, muestras(120));
    s.rep(18, muestras(30));
    const abiertos = s.cambios.filter((c) => c.tipo === "abre");
    assert.equal(abiertos.length, 1);
    assert.equal(abiertos[0].clase, "gradual");
    assert.equal(abiertos[0].referencia, 30);
    assert.ok(abiertos[0].inicioTs >= T0 && abiertos[0].inicioTs < T0 + 180 * MIN, "el inicio cae dentro de la baja");
  });

  it("con_un_salto_brusco_abre_el_evento_brusco_y_no_el_lento", () => {
    const s = sim().rep(30, muestras(60));
    bajar(s, 30, 27, muestras(30));
    s.dar(15);
    assert.equal(s.cambios[0].clase, "clientes_en_linea");
    assert.equal(s.cambios.filter((c) => c.clase === "gradual").length, 0);
  });

  it("baja_chica_no_abre_nada", () => {
    const s = sim().rep(30, muestras(60));
    bajar(s, 30, 24, muestras(120)); // 20 %: por debajo del 30 %
    s.rep(24, muestras(60));
    assert.equal(s.cambios.length, 0);
  });

  it("un_hueco_largo_reinicia_la_historia_lenta", () => {
    const s = sim().rep(30, muestras(60));
    s.salta(2 * 60 * MIN);
    s.rep(18, muestras(90));
    assert.equal(s.cambios.length, 0);
  });

  it("el_estado_lento_queda_acotado", () => {
    const s = sim().rep(30, muestras(10 * 60));
    assert.ok(s.estado.lenta.length <= 80, `bloques guardados: ${s.estado.lenta.length}`);
  });

  it("un_estado_viejo_sin_campos_lentos_sigue_funcionando", () => {
    const s = sim().rep(30, 5);
    delete s.estado.lenta;
    delete s.estado.lentaAbierto;
    s.rep(30, 5);
    assert.ok(Array.isArray(s.estado.lenta));
  });
});
