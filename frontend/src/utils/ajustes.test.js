import test from "node:test";
import assert from "node:assert/strict";
import { CAMPOS, agruparCampos, aFormulario, validarFormulario, erroresDeServidor, describirCambio, hayCambios } from "./ajustes.js";

const INICIAL = {
  caidaPct: 30, caidaMin: 5, ventana: 10, minMuestras: 5, ventanaGradual: 20, recuperaPct: 90, recuperaMuestras: 4,
  sinRecuperacionMs: 7200000, recaidaMs: 1800000, muestrasSinContacto: 2, incidenteTorreAps: 3, incidenteCierreMs: 900000,
  redPct: 25, dudaCnMaestroPct: 50, cegueraCaidaPct: 50, huecoReiniciaMs: 600000,
};
const config = (o = {}) => ({ umbrales: INICIAL, porModelo: {}, excluidos: [], ...o });
const conCampo = (clave, valor) => { const f = aFormulario(config()); f.campos[clave] = valor; return f; };

test("hay un campo por cada umbral editable, con etiqueta y explicación", () => {
  assert.deepEqual(CAMPOS.map((c) => c.clave).sort(), Object.keys(INICIAL).sort());
  for (const c of CAMPOS) {
    assert.ok(c.etiqueta.length > 3 && c.efecto.length > 20, c.clave);
    assert.doesNotMatch(c.efecto, /\bcausa\b|\bcausó\b/i);
  }
});

test("el formulario muestra minutos y no milisegundos", () => {
  const f = aFormulario(config({ excluidos: ["AA:BB:CC:DD:EE:FF", "00:11:22:33:44:55"], porModelo: { F300: { caidaPct: 40 }, X: { caidaMin: 8, caidaPct: 20 } } }));
  assert.equal(f.campos.sinRecuperacionMs, "120");
  assert.equal(f.campos.recaidaMs, "30");
  assert.equal(f.campos.incidenteCierreMs, "15");
  assert.equal(f.campos.huecoReiniciaMs, "10");
  assert.equal(f.campos.caidaPct, "30");
  assert.deepEqual(f.excluidos, ["AA:BB:CC:DD:EE:FF", "00:11:22:33:44:55"]);
  assert.deepEqual(f.modelos, [{ modelo: "F300", caidaPct: "40", caidaMin: "" }, { modelo: "X", caidaPct: "20", caidaMin: "8" }]);
});

test("el formulario inicial se convierte de vuelta al mismo cuerpo, en milisegundos", () => {
  const r = validarFormulario(aFormulario(config()));
  assert.deepEqual(r.errores, {});
  assert.deepEqual(r.cuerpo.umbrales, INICIAL);
  assert.deepEqual(r.cuerpo.porModelo, {});
  assert.deepEqual(r.cuerpo.excluidos, []);
});

test("minutos se envían como milisegundos", () => {
  const r = validarFormulario(conCampo("recaidaMs", "45"));
  assert.equal(r.cuerpo.umbrales.recaidaMs, 2700000);
});

test("rechaza vacíos, letras, decimales y negativos con mensaje junto al campo", () => {
  for (const malo of ["", " ", "abc", "1.5", "1,5", "-3", "1e2", "０"]) {
    const r = validarFormulario(conCampo("caidaPct", malo));
    assert.equal(r.cuerpo, null, JSON.stringify(malo));
    assert.match(r.errores["umbrales.caidaPct"], /número entero/);
  }
});

test("rechaza fuera de rango en las unidades que ve la persona", () => {
  assert.match(validarFormulario(conCampo("caidaPct", "0")).errores["umbrales.caidaPct"], /entre 1 y 100/);
  assert.match(validarFormulario(conCampo("recaidaMs", "361")).errores["umbrales.recaidaMs"], /entre 1 y 360 minutos/);
  assert.match(validarFormulario(conCampo("sinRecuperacionMs", "9")).errores["umbrales.sinRecuperacionMs"], /entre 10 y 1440 minutos/);
  assert.equal(validarFormulario(conCampo("huecoReiniciaMs", "60")).cuerpo.umbrales.huecoReiniciaMs, 3600000);
});

test("recuperaPct debe superar lo que queda tras la caída", () => {
  const f = aFormulario(config());
  f.campos.caidaPct = "30";
  f.campos.recuperaPct = "60";
  assert.match(validarFormulario(f).errores["umbrales.recuperaPct"], /mayor que 70/);
  f.campos.recuperaPct = "90";
  assert.deepEqual(validarFormulario(f).errores, {});
});

test("minMuestras no supera la ventana", () => {
  const f = aFormulario(config());
  f.campos.ventana = "4";
  assert.match(validarFormulario(f).errores["umbrales.minMuestras"], /valor normal [(]4[)]/);
});

test("lista negra: mayúsculas y sin repetir", () => {
  const f = aFormulario(config());
  f.excluidos = ["aa:bb:cc:dd:ee:ff", "00:11:22:33:44:55", "AA:BB:CC:DD:EE:FF", " 11:22:33:44:55:66 "];
  const r = validarFormulario(f);
  assert.deepEqual(r.errores, {});
  assert.deepEqual(r.cuerpo.excluidos, ["AA:BB:CC:DD:EE:FF", "00:11:22:33:44:55", "11:22:33:44:55:66"]);
});

test("lista negra: señala cuáles no son MAC", () => {
  const f = aFormulario(config());
  f.excluidos = ["AA:BB:CC:DD:EE:FF", "hola", "AA:BB"];
  const r = validarFormulario(f);
  assert.equal(r.cuerpo, null);
  assert.match(r.errores.excluidos, /HOLA/);
  assert.match(r.errores.excluidos, /AA:BB/);
  assert.match(r.errores.excluidos, /no son MAC/);
});

test("lista negra: más de 500 se rechaza", () => {
  const f = aFormulario(config());
  f.excluidos = Array.from({ length: 501 }, (_, i) => `AA:00:00:00:${String(i >> 8).padStart(2, "0")}:${(i & 255).toString(16).padStart(2, "0")}`);
  assert.match(validarFormulario(f).errores.excluidos, /500/);
});

test("modelos: filas vacías se ignoran; nombre y valores se validan", () => {
  const f = aFormulario(config());
  f.modelos = [{ modelo: "", caidaPct: "", caidaMin: "" }, { modelo: " Force 300 ", caidaPct: "50", caidaMin: "" }];
  const r = validarFormulario(f);
  assert.deepEqual(r.cuerpo.porModelo, { "Force 300": { caidaPct: 50 } });
  f.modelos = [{ modelo: "A", caidaPct: "", caidaMin: "" }];
  assert.match(validarFormulario(f).errores["modelo.0.caidaPct"], /al menos uno/);
  f.modelos = [{ modelo: "", caidaPct: "5", caidaMin: "" }];
  assert.match(validarFormulario(f).errores["modelo.0.modelo"], /nombre/);
  f.modelos = [{ modelo: "A", caidaPct: "0", caidaMin: "x" }];
  const e = validarFormulario(f).errores;
  assert.match(e["modelo.0.caidaPct"], /entre 1 y 100/);
  assert.match(e["modelo.0.caidaMin"], /número entero/);
  f.modelos = [{ modelo: "A", caidaPct: "5", caidaMin: "" }, { modelo: "A", caidaPct: "6", caidaMin: "" }];
  assert.match(validarFormulario(f).errores["modelo.1.modelo"], /repetido/);
});

test("errores del servidor se ubican junto al campo, con minutos", () => {
  const f = aFormulario(config({ porModelo: { F300: { caidaPct: 40 } } }));
  const e = erroresDeServidor([
    { campo: "umbrales.recaidaMs", mensaje: "Debe estar entre 60000 y 21600000." },
    { campo: "umbrales.caidaPct", mensaje: "Debe estar entre 1 y 100." },
    { campo: "porModelo.F300.caidaPct", mensaje: "Debe estar entre 1 y 100." },
    { campo: "excluidos[2]", mensaje: "No es una MAC válida." },
    { campo: "otra", mensaje: "Clave desconocida." },
  ], f);
  assert.match(e["umbrales.recaidaMs"], /1 y 360 minutos/);
  assert.equal(e["umbrales.caidaPct"], "Debe estar entre 1 y 100.");
  assert.equal(e["modelo.0.caidaPct"], "Debe estar entre 1 y 100.");
  assert.match(e.excluidos, /MAC/);
  assert.match(e.general, /Clave desconocida/);
});

test("describirCambio dice qué cambió, con etiquetas y unidades", () => {
  const l = describirCambio({
    antes: { umbrales: { caidaPct: 30, recaidaMs: 1800000 }, excluidos: ["AA:BB:CC:DD:EE:FF"] },
    despues: { umbrales: { caidaPct: 40, recaidaMs: 3600000 }, excluidos: ["AA:BB:CC:DD:EE:FF", "00:11:22:33:44:55", "11:22:33:44:55:66"], porModelo: [{ modelo: "F300", caidaPct: 50 }] },
  });
  assert.ok(l.some((x) => /30 % a 40 %/.test(x) && /Caída/i.test(x)), l.join("|"));
  assert.ok(l.some((x) => /30 min a 60 min/.test(x)), l.join("|"));
  assert.ok(l.some((x) => /Lista negra/.test(x) && /2 agregados/.test(x)));
  assert.ok(l.some((x) => /por modelo/i.test(x) && /F300/.test(x)));
  assert.deepEqual(describirCambio({ antes: null, despues: undefined }), ["Sin detalle del cambio."]);
});

test("agruparCampos reparte todos los umbrales en las secciones de la spec y en el orden esperado", () => {
  const g = agruparCampos();
  assert.deepEqual(g.map((s) => s.titulo), ["Caídas bruscas", "Pérdida progresiva", "Recuperación", "Sin contacto", "Torres y red"]);
  assert.deepEqual(g.filter((s) => s.plegada).map((s) => s.titulo), ["Sin contacto", "Torres y red"]);
  assert.match(g[1].nota, /bloques de 5 min/);
  assert.deepEqual(g.flatMap((s) => s.campos.map((c) => c.clave)).sort(), CAMPOS.map((c) => c.clave).sort());
});
test("agruparCampos pone en «Otros» el umbral que ninguna sección nombra", () => {
  const extra = { clave: "nuevo", etiqueta: "Nuevo", unidad: "%", min: 1, max: 9, escala: 1, efecto: "x" };
  const g = agruparCampos([...CAMPOS, extra]);
  assert.equal(g.at(-1).titulo, "Otros");
  assert.deepEqual(g.at(-1).campos.map((c) => c.clave), ["nuevo"]);
  assert.equal(agruparCampos(CAMPOS).some((s) => s.titulo === "Otros"), false);
});

test("hayCambios: igual a lo guardado no; un campo, un modelo o la lista negra sí; volver atrás deja de contar", () => {
  const config = { umbrales: { caidaPct: 40 }, porModelo: {}, excluidos: [] };
  const f = aFormulario(config);
  assert.equal(hayCambios(f, config), false);
  const editado = { ...f, campos: { ...f.campos, caidaPct: "41" } };
  assert.equal(hayCambios(editado, config), true);
  assert.equal(hayCambios({ ...editado, campos: { ...editado.campos, caidaPct: "40" } }, config), false);
  assert.equal(hayCambios({ ...f, excluidos: ["AA:BB:CC:DD:EE:FF"] }, config), true);
  assert.equal(hayCambios({ ...f, modelos: [{ modelo: "X", caidaPct: "", caidaMin: "" }] }, config), true);
});
