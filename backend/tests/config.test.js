// Validación y lectura de la configuración editable: pura, sin base.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { validarConfig, configEfectiva, configPorDefecto, LIMITES } from "../src/config/ajustes.js";
import { umbrales } from "../src/config/umbrales.js";

const mudo = { info() {}, warn() {}, error() {}, debug() {} };
const campos = (r) => r.errores.map((e) => e.campo);
const MIN = 60000, H = 3600000;

describe("validarConfig", () => {
  it("acepta_un_cambio_valido", () => {
    const r = validarConfig({ umbrales: { caidaPct: 40 } });
    assert.equal(r.ok, true);
    assert.deepEqual(r.errores, []);
    assert.equal(r.valor.umbrales.caidaPct, 40);
  });

  it("rechaza_tipos", () => {
    for (const malo of ["30", 30.5, null, NaN, true, [30], {}, Infinity]) {
      const r = validarConfig({ umbrales: { caidaPct: malo } });
      assert.equal(r.ok, false, `caidaPct=${JSON.stringify(malo)}`);
      assert.deepEqual(campos(r), ["umbrales.caidaPct"]);
    }
    for (const malo of [null, "x", 5, [], [[]], "umbrales"]) assert.equal(validarConfig(malo).ok, false);
    assert.equal(validarConfig({ umbrales: "x" }).ok, false);
    assert.equal(validarConfig({ umbrales: [] }).ok, false);
    assert.equal(validarConfig({ excluidos: "AA:BB:CC:DD:EE:FF" }).ok, false);
    assert.equal(validarConfig({ porModelo: [] }).ok, false);
    const r = validarConfig({ umbrales: { caidaPct: "x" } });
    assert.match(r.errores[0].mensaje, /entero/);
  });

  it("rechaza_rangos", () => {
    const fuera = [
      ["caidaPct", 0], ["caidaPct", 101], ["caidaMin", 0], ["caidaMin", 101], ["ventana", 2], ["ventana", 21],
      ["ventanaGradual", 9], ["ventanaGradual", 41], ["recuperaMuestras", 0], ["recuperaMuestras", 21],
      ["sinRecuperacionMs", 10 * MIN - 1], ["sinRecuperacionMs", 24 * H + 1], ["recaidaMs", MIN - 1], ["recaidaMs", 6 * H + 1],
      ["muestrasSinContacto", 0], ["muestrasSinContacto", 11], ["incidenteTorreAps", 1], ["incidenteTorreAps", 51],
      ["incidenteCierreMs", MIN - 1], ["incidenteCierreMs", 2 * H + 1], ["redPct", 4], ["redPct", 101],
      ["dudaCnMaestroPct", 9], ["cegueraCaidaPct", 101], ["huecoReiniciaMs", MIN - 1], ["huecoReiniciaMs", H + 1],
    ];
    for (const [k, v] of fuera) assert.ok(campos(validarConfig({ umbrales: { [k]: v } })).includes(`umbrales.${k}`), `${k}=${v} debía rechazarse`);
    const dentro = [{ caidaPct: 1, recuperaPct: 100 }, { caidaPct: 100 }, { caidaMin: 100 }, { ventana: 20 }, { redPct: 5 }, { huecoReiniciaMs: H }, { sinRecuperacionMs: 24 * H }];
    for (const u of dentro) assert.equal(validarConfig({ umbrales: u }).ok, true, `${JSON.stringify(u)} debía aceptarse`);
  });

  it("rechaza_recuperaPct_que_no_supera_lo_que_queda_tras_la_caida", () => {
    // Con caidaPct 30 queda el 70 %: recuperar al 60 % nunca cerraría el evento; el 90 % sí.
    const mal = validarConfig({ umbrales: { caidaPct: 30, recuperaPct: 60 } });
    assert.equal(mal.ok, false);
    assert.deepEqual(campos(mal), ["umbrales.recuperaPct"]);
    assert.equal(validarConfig({ umbrales: { caidaPct: 30, recuperaPct: 70 } }).ok, false, "igual a lo que queda: rechazado");
    assert.equal(validarConfig({ umbrales: { caidaPct: 30, recuperaPct: 71 } }).ok, true);
    assert.equal(validarConfig({ umbrales: { caidaPct: 30, recuperaPct: 90 } }).ok, true);
    assert.equal(validarConfig({ umbrales: { recuperaPct: 101 } }).ok, false);
    // La relación se evalúa sobre el resultado fusionado.
    assert.deepEqual(campos(validarConfig({ umbrales: { caidaPct: 15 } })), []);
    const base = { ...configPorDefecto(), umbrales: { ...umbrales, recuperaPct: 96 } };
    assert.deepEqual(campos(validarConfig({ umbrales: { caidaPct: 3 } }, base)), ["umbrales.recuperaPct"]);
  });

  it("minMuestras_no_supera_la_ventana", () => {
    assert.equal(validarConfig({ umbrales: { ventana: 4 } }).ok, false, "minMuestras 5 > ventana 4");
    assert.equal(validarConfig({ umbrales: { ventana: 4, minMuestras: 4 } }).ok, true);
    assert.equal(validarConfig({ umbrales: { minMuestras: 1 } }).ok, false);
    assert.equal(validarConfig({ umbrales: { minMuestras: 11 } }).ok, false);
  });

  it("rechaza_claves_desconocidas", () => {
    const r = validarConfig({ umbrales: { inventado: 1, incidenteVentanaMs: 60000 }, otra: 1 });
    assert.equal(r.ok, false);
    assert.deepEqual(campos(r).sort(), ["otra", "umbrales.incidenteVentanaMs", "umbrales.inventado"]);
    assert.ok(r.errores.every((e) => typeof e.mensaje === "string" && e.mensaje));
    assert.deepEqual(campos(validarConfig({ porModelo: { F300: { otra: 1 } } })), ["porModelo.F300.otra"]);
    assert.equal(validarConfig(JSON.parse('{"umbrales":{"__proto__":{"x":1}}}')).ok, false);
  });

  it("excluidos_son_mac", () => {
    const r = validarConfig({ excluidos: ["aa:bb:cc:dd:ee:ff", "AA:BB:CC:DD:EE:FF", " 00:11:22:33:44:55 "] });
    assert.equal(r.ok, true);
    assert.deepEqual(r.valor.excluidos, ["AA:BB:CC:DD:EE:FF", "00:11:22:33:44:55"], "mayúsculas, sin repetidas, en orden");
    for (const malo of ["", "AA:BB", "ZZ:BB:CC:DD:EE:FF", "AA-BB-CC-DD-EE-FF", "AA:BB:CC:DD:EE:FF:00", 5, null]) {
      const e = validarConfig({ excluidos: [malo] });
      assert.equal(e.ok, false, JSON.stringify(malo));
      assert.deepEqual(campos(e), ["excluidos[0]"]);
    }
    const mac = (i) => `AA:00:00:00:${String(i >> 8).padStart(2, "0")}:${(i & 255).toString(16).padStart(2, "0")}`;
    const muchos = Array.from({ length: 501 }, (_, i) => mac(i));
    assert.equal(validarConfig({ excluidos: muchos }).ok, false);
    assert.equal(validarConfig({ excluidos: muchos.slice(0, 500) }).ok, true);
  });

  it("porModelo_valida_nombre_y_los_dos_umbrales", () => {
    const r = validarConfig({ porModelo: { "ePMP 3000": { caidaPct: 50, caidaMin: 10 }, F300: { caidaMin: 2 } } });
    assert.equal(r.ok, true);
    assert.deepEqual(r.valor.porModelo, { "ePMP 3000": { caidaPct: 50, caidaMin: 10 }, F300: { caidaMin: 2 } });
    assert.deepEqual(campos(validarConfig({ porModelo: { F300: { caidaPct: 0 } } })), ["porModelo.F300.caidaPct"]);
    assert.deepEqual(campos(validarConfig({ porModelo: { F300: 5 } })), ["porModelo.F300"]);
    assert.equal(validarConfig({ porModelo: { "": { caidaPct: 5 } } }).ok, false);
    assert.equal(validarConfig({ porModelo: JSON.parse('{"__proto__":{"caidaPct":5}}') }).ok, false);
  });

  it("merge_profundo", () => {
    const base = { ...configPorDefecto(), umbrales: { ...umbrales, caidaPct: 40 }, excluidos: ["AA:BB:CC:DD:EE:FF"], porModelo: { F300: { caidaPct: 50 } } };
    const r = validarConfig({ umbrales: { redPct: 30 } }, base);
    assert.equal(r.ok, true);
    assert.equal(r.valor.umbrales.redPct, 30);
    assert.equal(r.valor.umbrales.caidaPct, 40, "no borra los demás umbrales");
    assert.equal(r.valor.umbrales.ventana, umbrales.ventana);
    assert.deepEqual(r.valor.excluidos, ["AA:BB:CC:DD:EE:FF"]);
    assert.deepEqual(r.valor.porModelo, { F300: { caidaPct: 50 } });
    assert.equal("incidenteVentanaMs" in r.valor.umbrales, false, "el interno no se edita ni se expone");
    // porModelo y excluidos, cuando vienen, reemplazan la lista completa.
    assert.deepEqual(validarConfig({ excluidos: [] }, base).valor.excluidos, []);
    assert.equal(Object.keys(validarConfig({ porModelo: {} }, base).valor.porModelo).length, 0);
  });
});

describe("configEfectiva", () => {
  it("config_invalida_guardada_usa_defecto", () => {
    const avisos = [];
    const logger = { ...mudo, warn: (...a) => avisos.push(a) };
    const doc = {
      _id: "actual",
      umbrales: { caidaPct: "mucho", caidaMin: 8, ventana: 999, redPct: 40, inventado: 5, incidenteVentanaMs: 1 },
      porModelo: [{ modelo: "F300", caidaPct: 40 }, { modelo: "Malo", caidaPct: -5 }, { caidaPct: 3 }, null, "x"],
      excluidos: ["aa:bb:cc:dd:ee:ff", "no es mac", 7],
    };
    const c = configEfectiva(doc, logger);
    assert.equal(c.umbrales.caidaPct, umbrales.caidaPct, "inválido: vuelve al valor inicial");
    assert.equal(c.umbrales.ventana, umbrales.ventana);
    assert.equal(c.umbrales.caidaMin, 8, "válido: se conserva");
    assert.equal(c.umbrales.redPct, 40);
    assert.equal(c.umbrales.incidenteVentanaMs, umbrales.incidenteVentanaMs, "el interno siempre es el fijo");
    assert.equal("inventado" in c.umbrales, false);
    assert.deepEqual(c.porModelo, { F300: { caidaPct: 40 } });
    assert.deepEqual(c.excluidos, ["AA:BB:CC:DD:EE:FF"]);
    assert.ok(avisos.length >= 1);
  });

  it("sin_documento_o_basura_da_los_valores_iniciales_y_nunca_lanza", () => {
    for (const doc of [null, undefined, 5, "x", [], { umbrales: 5, porModelo: "x", excluidos: {} }]) {
      const c = configEfectiva(doc, mudo);
      assert.deepEqual(c.umbrales, { ...umbrales });
      assert.deepEqual(c.porModelo, {});
      assert.deepEqual(c.excluidos, []);
    }
  });

  it("relacion_rota_en_lo_guardado_vuelve_a_los_iniciales_de_esos_campos", () => {
    const c = configEfectiva({ umbrales: { caidaPct: 30, recuperaPct: 60, ventana: 3, minMuestras: 9 } }, mudo);
    const { incidenteVentanaMs: _interno, ...editables } = c.umbrales;
    assert.equal(validarConfig({ umbrales: editables }).ok, true);
    assert.equal(c.umbrales.recuperaPct, umbrales.recuperaPct);
  });

  it("LIMITES_cubre_todas_las_claves_editables", () => {
    const esperadas = Object.keys(umbrales).filter((k) => k !== "incidenteVentanaMs").sort();
    assert.deepEqual(Object.keys(LIMITES).sort(), esperadas);
  });
});
