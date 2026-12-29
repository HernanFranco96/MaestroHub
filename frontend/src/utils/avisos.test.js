import test from "node:test";
import assert from "node:assert/strict";
import {
  avisoSonido, contadorPestana, decidirAvisos, decidirContacto, PAUSA_CONTACTO_MS, deberiaSonar, TOPE_AVISADAS, tituloPestana, leerPreferenciasAviso, guardarPreferenciasAviso, textoAviso, sinReconocer,
} from "./avisos.js";

const v = (id, gravedad, eventoIds, extra = {}) => ({ id, gravedad, eventoIds, estado: "abierto", nombre: "AP-1", ...extra });

test("RF 1: la primera carga no avisa y marca todo como avisado", () => {
  const r = decidirAvisos({ previas: null, actuales: [v("a", "critica", ["e1"])], avisadas: new Set(), minimo: "alta" });
  assert.deepEqual(r.avisar, []);
  assert.ok(r.avisadas.has("e1"));
});
test("RF 1: después, una crítica nueva se avisa", () => {
  const previas = [v("a", "critica", ["e1"])];
  const r = decidirAvisos({ previas, actuales: [...previas, v("b", "critica", ["e2"])], avisadas: new Set(["e1"]), minimo: "alta" });
  assert.deepEqual(r.avisar.map((x) => x.id), ["b"]);
  assert.ok(r.avisadas.has("e2"));
});
test("RF 2: un evento ya avisado dentro de un incidente no vuelve a avisar", () => {
  const previas = [v("e1", "critica", ["e1"])];
  const r = decidirAvisos({ previas, actuales: [v("inc", "critica", ["e1"])], avisadas: new Set(["e1"]), minimo: "alta" });
  assert.deepEqual(r.avisar, []);
});
test("RF 2: un incidente que suma un evento nuevo y sube de media a crítica avisa", () => {
  const previas = [v("inc", "media", ["e1"])];
  const r = decidirAvisos({ previas, actuales: [v("inc", "critica", ["e1", "e2"])], avisadas: new Set(["e1"]), minimo: "alta" });
  assert.deepEqual(r.avisar.map((x) => x.id), ["inc"]);
});
test("sube de gravedad sin eventos nuevos: avisa si ahora alcanza el mínimo", () => {
  const previas = [v("a", "media", ["e1"])];
  const r = decidirAvisos({ previas, actuales: [v("a", "alta", ["e1"])], avisadas: new Set(["e1"]), minimo: "alta" });
  assert.equal(r.avisar.length, 1);
});
test("una info nunca avisa", () => {
  const r = decidirAvisos({ previas: [], actuales: [v("a", "info", ["e1"])], avisadas: new Set(), minimo: "media" });
  assert.deepEqual(r.avisar, []);
});
test("minimo crítica ignora una alta", () => {
  const r = decidirAvisos({ previas: [], actuales: [v("a", "alta", ["e1"])], avisadas: new Set(), minimo: "critica" });
  assert.deepEqual(r.avisar, []);
});
test("una vista cerrada no avisa", () => {
  const r = decidirAvisos({ previas: [], actuales: [v("a", "critica", ["e1"], { estado: "cerrado" })], avisadas: new Set(), minimo: "alta" });
  assert.deepEqual(r.avisar, []);
});
test("no muta el conjunto recibido", () => {
  const av = new Set();
  decidirAvisos({ previas: [], actuales: [v("a", "critica", ["e1"])], avisadas: av, minimo: "alta" });
  assert.equal(av.size, 0);
});

test("una gravedad que oscila en un umbral avisa una sola vez por la subida a crítica", () => {
  let estado = decidirAvisos({ previas: null, actuales: [v("a", "alta", ["e1"])], avisadas: new Set(), minimo: "alta" });
  let previas = [v("a", "alta", ["e1"])];
  let avisos = 0;
  for (const g of ["critica", "alta", "critica", "alta", "critica"]) {
    const actuales = [v("a", g, ["e1"])];
    estado = decidirAvisos({ previas, actuales, avisadas: estado.avisadas, maximas: estado.maximas, minimo: "alta" });
    avisos += estado.avisar.length;
    previas = actuales;
  }
  assert.equal(avisos, 1);
});
test("la gravedad máxima recordada no se muta y sube con lo visto", () => {
  const maximas = new Map([["a", 2]]);
  const r = decidirAvisos({ previas: [v("a", "alta", ["e1"])], actuales: [v("a", "critica", ["e1"])], avisadas: new Set(["e1"]), maximas, minimo: "alta" });
  assert.equal(r.avisar.length, 1);
  assert.equal(r.maximas.get("a"), 3);
  assert.equal(maximas.get("a"), 2);
});
test("contadorPestana: con la lectura fallida devuelve null (se conserva el último título)", () => {
  assert.equal(contadorPestana([v("a", "critica", [])], false), 1);
  assert.equal(contadorPestana([], false), 0);
  assert.equal(contadorPestana([], true), null);
});
test("avisoSonido: con el sonido activo y el audio sin arrancar avisa que está bloqueado", () => {
  assert.equal(avisoSonido({ sonido: true, estadoAudio: "suspended" }), "Sonido bloqueado: hacé clic en la página");
  assert.equal(avisoSonido({ sonido: true, estadoAudio: null }), "Sonido bloqueado: hacé clic en la página");
  assert.equal(avisoSonido({ sonido: true, estadoAudio: "running" }), null);
  assert.equal(avisoSonido({ sonido: false, estadoAudio: "suspended" }), null);
  assert.equal(avisoSonido({ sonido: true, estadoAudio: "sin_audio" }), null);
});

test("tituloPestana", () => {
  assert.equal(tituloPestana(0), "Vigía");
  assert.equal(tituloPestana(2), "(2) Alarmas · Vigía");
});
test("sinReconocer cuenta abiertas no info", () => {
  assert.equal(sinReconocer([v("a", "critica", []), v("b", "info", []), v("c", "alta", [], { estado: "reconocido" }), v("d", "media", [])]), 2);
  assert.equal(sinReconocer(null), 0);
});
test("textoAviso", () => {
  assert.equal(textoAviso(v("a", "critica", [], { nombre: "Torre Norte", clientesPerdidos: 262 })), "Crítica: Torre Norte · 262 clientes");
  assert.equal(textoAviso(v("a", "alta", [], { nombre: "X", clientesPerdidos: null })), "Alta: X");
});

const almacenRoto = { getItem() { throw new Error("x"); }, setItem() { throw new Error("x"); } };
test("RF 5-bis: preferencias con almacén que lanza → por defecto", () => {
  assert.deepEqual(leerPreferenciasAviso(almacenRoto), { sonido: false, minimo: "alta", contacto: false });
  assert.doesNotThrow(() => guardarPreferenciasAviso({ sonido: true, minimo: "critica" }, almacenRoto));
});
test("preferencias: ida y vuelta y valores inválidos", () => {
  const m = new Map();
  const alm = { getItem: (k) => m.get(k) ?? null, setItem: (k, x) => m.set(k, x) };
  guardarPreferenciasAviso({ sonido: true, minimo: "critica", contacto: false }, alm);
  assert.deepEqual(leerPreferenciasAviso(alm), { sonido: true, minimo: "critica", contacto: false });
  m.set("vigia-avisos", JSON.stringify({ sonido: "si", minimo: "info" }));
  assert.deepEqual(leerPreferenciasAviso(alm), { sonido: false, minimo: "alta", contacto: false });
  m.set("vigia-avisos", "{roto");
  assert.deepEqual(leerPreferenciasAviso(alm), { sonido: false, minimo: "alta", contacto: false });
});

test("poda: maximas solo guarda las alarmas activas de ahora", () => {
  const a = decidirAvisos({ previas: [], actuales: [v("a", "critica", ["e1"]), v("b", "alta", ["e2"])], avisadas: new Set(), minimo: "alta" });
  assert.deepEqual([...a.maximas.keys()].sort(), ["a", "b"]);
  const b = decidirAvisos({ previas: [v("a", "critica", ["e1"])], actuales: [v("b", "alta", ["e2"])], avisadas: a.avisadas, maximas: a.maximas, minimo: "alta" });
  assert.deepEqual([...b.maximas.keys()], ["b"]);
  // una cerrada tampoco cuenta
  const c = decidirAvisos({ previas: [], actuales: [v("z", "critica", ["e9"], { estado: "cerrado" })], avisadas: new Set(), minimo: "alta" });
  assert.equal(c.maximas.size, 0);
});

test("poda: avisadas tiene tope y descarta las más viejas", () => {
  let avisadas = new Set();
  for (let i = 0; i < TOPE_AVISADAS + 50; i++) {
    avisadas = decidirAvisos({ previas: null, actuales: [v(`a${i}`, "alta", [`e${i}`])], avisadas, minimo: "alta" }).avisadas;
  }
  assert.equal(avisadas.size, TOPE_AVISADAS);
  assert.ok(!avisadas.has("e0"));
  assert.ok(avisadas.has(`e${TOPE_AVISADAS + 49}`));
});

test("poda: una alarma que sigue activa no vuelve a avisar", () => {
  const act = [v("a", "critica", ["e1"])];
  const r1 = decidirAvisos({ previas: null, actuales: act, avisadas: new Set(), minimo: "alta" });
  const r2 = decidirAvisos({ previas: act, actuales: act, avisadas: r1.avisadas, maximas: r1.maximas, minimo: "alta" });
  assert.deepEqual(r2.avisar, []);
});

test("deberiaSonar: hay una abierta que alcanza el mínimo (no info, no reconocida, no cerrada)", () => {
  assert.equal(deberiaSonar([v("a", "critica", [])], "alta"), true);
  assert.equal(deberiaSonar([v("a", "media", [])], "alta"), false);
  assert.equal(deberiaSonar([v("a", "info", [])], "media"), false);
  assert.equal(deberiaSonar([v("a", "critica", [], { estado: "reconocido" })], "alta"), false);
  assert.equal(deberiaSonar([], "alta"), false);
  assert.equal(deberiaSonar(null, "alta"), false);
});

test("avisoSonido: sin una alarma que deba sonar no avisa del bloqueo", () => {
  assert.equal(avisoSonido({ sonido: true, estadoAudio: "suspended", hayAlarma: false }), null);
  assert.match(avisoSonido({ sonido: true, estadoAudio: "suspended", hayAlarma: true }), /Sonido bloqueado/);
});

test("poda: una alarma activa de larga vida no vuelve a sonar aunque entren más de TOPE eventos después", () => {
  const larga = v("larga", "critica", ["e-larga"]);
  let r = decidirAvisos({ previas: null, actuales: [larga], avisadas: new Set(), minimo: "alta" });
  for (let i = 0; i < TOPE_AVISADAS + 50; i++) {
    r = decidirAvisos({ previas: [larga], actuales: [larga, v(`x${i}`, "alta", [`e${i}`])], avisadas: r.avisadas, maximas: r.maximas, minimo: "alta" });
  }
  assert.ok(r.avisadas.has("e-larga"));
  const otra = decidirAvisos({ previas: [larga], actuales: [larga], avisadas: r.avisadas, maximas: r.maximas, minimo: "alta" });
  assert.deepEqual(otra.avisar, []);
});

test("decidirDestacadas: marca nuevas y empeoradas sin mirar la gravedad mínima, y nada en la primera carga", async () => {
  const { decidirDestacadas } = await import("./avisos.js");
  const v = (id, gravedad, eventoIds) => ({ id, gravedad, eventoIds, estado: "abierto" });
  const a = v("a", "media", ["e1"]);
  assert.deepEqual(decidirDestacadas({ previas: null, actuales: [a], avisadas: new Set(), maximas: new Map() }), []);
  const datos = { previas: [a], avisadas: new Set(["e1"]), maximas: new Map([["a", 1]]) };
  assert.deepEqual(decidirDestacadas({ ...datos, actuales: [a] }), []);
  assert.deepEqual(decidirDestacadas({ ...datos, actuales: [v("a", "critica", ["e1"]), v("b", "media", ["e2"]), v("c", "info", ["e3"])] }),
    [{ id: "a", tipo: "empeoro" }, { id: "b", tipo: "nueva" }]);
});

test("preferencias: lo guardado antes de existir el aviso de contacto sigue la elección de sonido", () => {
  const alm = (o) => ({ getItem: () => JSON.stringify(o) });
  assert.equal(leerPreferenciasAviso(alm({ sonido: true, minimo: "alta" })).contacto, true);
  assert.equal(leerPreferenciasAviso(alm({ sonido: false, minimo: "alta" })).contacto, false);
  assert.equal(leerPreferenciasAviso(alm({ sonido: false, minimo: "alta", contacto: true })).contacto, true);
});

// Corre decidirContacto cada 5 s entre dos segundos; lecturas(s) da el segundo de la última lectura (o null). Devuelve cuándo avisó.
const correr = (lecturas, hasta, { desde = 0, paso = 5 } = {}) => {
  let estado = null;
  const avisos = [];
  for (let s = desde; s <= hasta; s += paso) {
    const u = lecturas(s);
    const r = decidirContacto(estado, u == null ? null : u * 1000, s * 1000);
    estado = r.estado;
    if (r.avisar) avisos.push(s);
  }
  return { avisos, estado };
};
const cada30 = (s) => Math.floor(s / 30) * 30;
test("contacto: con lecturas cada 30 s no avisa", () => {
  assert.deepEqual(correr(cada30, 3600), { avisos: [], estado: { desde: null, perdido: false, avisado: false, ultimoAviso: null } });
});
test("contacto: avisa una sola vez por pérdida, pasados los 90 s y el margen", () => {
  const r = correr((s) => Math.min(cada30(s), 60), 7200);
  assert.deepEqual(r.avisos, [170]); // 60 + 90 = 150 todavía es «demorado»; 155 empieza a contar; 170 confirma
  assert.equal(r.estado.perdido, true);
});
test("contacto: una lectura demorada menos de 90 s no avisa", () => {
  assert.deepEqual(correr((s) => (s < 145 ? Math.min(cada30(s), 60) : cada30(s)), 600).avisos, []);
});
test("contacto: al volver se rearma y avisa la pérdida siguiente", () => {
  const r = correr((s) => (s < 1000 ? Math.min(cada30(s), 60) : Math.min(cada30(s), 1200)), 3000);
  assert.deepEqual(r.avisos, [170, 1310]);
});
test("contacto: si va y viene suena como máximo una vez cada 5 minutos, y la pérdida que sigue no se calla", () => {
  // Una lectura buena cada 150 s: se pierde y vuelve todo el tiempo.
  const { avisos } = correr((s) => Math.floor(s / 150) * 150, 3600);
  assert.ok(avisos.length > 1);
  for (let i = 1; i < avisos.length; i += 1) assert.ok((avisos[i] - avisos[i - 1]) * 1000 >= PAUSA_CONTACTO_MS);
  // Vuelve un momento y se corta para siempre dentro de la pausa: avisa al terminar la pausa.
  assert.deepEqual(correr((s) => (s < 200 ? Math.min(cada30(s), 60) : Math.min(cada30(s), 210)), 3000).avisos, [170, 470]);
});
test("contacto: si ya estaba perdido al abrir la página no suena, pero sí la próxima vez", () => {
  const r = correr((s) => (s < 1000 ? 0 : Math.min(cada30(s), 1200)), 3000, { desde: 500 });
  assert.deepEqual(r.avisos, [1310]);
});
test("contacto: al volver de la suspensión no suena si la lectura nueva llega enseguida", () => {
  let r = decidirContacto(null, 0, 1000);
  r = decidirContacto(r.estado, 0, 3600000); // despierta con la última lectura de hace una hora
  assert.equal(r.avisar, false);
  r = decidirContacto(r.estado, 3590000, 3605000);
  assert.deepEqual([r.avisar, r.estado.perdido], [false, false]);
});
test("contacto: servidor recién arrancado sin ninguna lectura buena avisa a los 90 s, no antes", () => {
  assert.deepEqual(correr(() => null, 600).avisos, [90]);
  assert.deepEqual(correr((s) => (s < 60 ? null : cada30(s)), 600).avisos, []);
});
