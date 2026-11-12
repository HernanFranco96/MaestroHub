import test from "node:test";
import assert from "node:assert/strict";
import {
  agruparAlarmas, avisoCeguera, estabilizarFilas, gravedadEfectiva, filaVista, filtrarYOrdenar, opcionesFiltro, reconocer,
  enlaceAlarma, resumenVista, rutaAlarma, rutaReconocer, textoCelda,
} from "./ahora.js";
import { fusionarFoto } from "./fusion.js";

const fila = (mac, gravedad, torre = "T1", red = "r1", nombre = mac) => ({ mac, nombre, torre, red, gravedad, valores: [], estados: [] });

test("textoCelda: valor, sin datos y sin contacto con simbolo propio", () => {
  assert.equal(textoCelda(12, "normal").texto, "12");
  assert.equal(textoCelda(0, "normal").texto, "0");
  assert.equal(textoCelda(null, "sin_datos").texto, "—");
  assert.equal(textoCelda(null, "sin_datos").etiqueta, "sin datos");
  assert.equal(textoCelda(0, "sin_contacto").texto, "S/C");
  assert.equal(textoCelda(0, "sin_contacto").etiqueta, "sin contacto");
  assert.equal(textoCelda(7, "evento").texto, "7!");
  assert.match(textoCelda(7, "evento").etiqueta, /evento/);
  assert.equal(textoCelda(NaN, "normal").texto, "—");
});

test("filtrarYOrdenar: gravedad descendente, luego nombre; por defecto oculta gravedad 0", () => {
  const filas = [fila("c", 0, "T1", "r1", "Charly"), fila("a", 2, "T1", "r1", "Beta"), fila("b", 3, "T2", "r2", "Alfa"), fila("d", 2, "T1", "r2", "Alfa")];
  assert.deepEqual(filtrarYOrdenar(filas, {}).map((f) => f.mac), ["b", "d", "a"]);
  assert.deepEqual(filtrarYOrdenar(filas, { verTodos: true }).map((f) => f.mac), ["b", "d", "a", "c"]);
});
test("filtrarYOrdenar filtra por torre y red, y no muta", () => {
  const filas = [fila("a", 2, "T1", "r1"), fila("b", 3, "T2", "r2"), fila("c", 1, "T1", "r2")];
  const copia = structuredClone(filas);
  assert.deepEqual(filtrarYOrdenar(filas, { torre: "T1" }).map((f) => f.mac), ["a", "c"]);
  assert.deepEqual(filtrarYOrdenar(filas, { red: "r2" }).map((f) => f.mac), ["b", "c"]);
  assert.deepEqual(filtrarYOrdenar(filas, { torre: "T1", red: "r2" }).map((f) => f.mac), ["c"]);
  assert.deepEqual(filas, copia);
});
test("opcionesFiltro: valores unicos, ordenados, sin nulos", () => {
  const o = opcionesFiltro([fila("a", 0, "T2", "r1"), fila("b", 0, "T1", null), fila("c", 0, null, "r1")]);
  assert.deepEqual(o, { torres: ["T1", "T2"], redes: ["r1"] });
});

// 600000 es inicio de un tramo de 5 min alineado al reloj.
const T0 = 600000;
test("filaVista: celdas de 5 min con el minimo de clientes y el peor estado, y el ultimo paso aparte", () => {
  // 12 pasos: de T0-60000 a T0+270000 (dos tramos: antes de T0 y desde T0)... luego un paso en el tramo siguiente
  const pasos = [T0 - 60000, T0 - 30000, T0, T0 + 30000, T0 + 60000, T0 + 300000];
  const valores = [9, 5, 9, 8, 7, 3];
  const estados = ["normal", "evento", "normal", "normal", "normal", "sin_contacto"];
  const v = filaVista({ ...fila("m", 3), valores, estados }, pasos, true);
  assert.equal(v.celdas.length, 3);
  assert.equal(v.celdas[0].texto, "5!");
  assert.equal(v.celdas[1].texto, "7");
  assert.equal(v.celdas[2].texto, "S/C");
  assert.equal(v.ultimo.texto, "S/C");
  assert.equal(v.mac, "m");
});
test("filaVista: tramo con nulos usa el minimo de los numeros, y sin datos si todo es nulo", () => {
  const pasos = [T0, T0 + 30000, T0 + 300000, T0 + 330000];
  const f = { ...fila("m", 1), valores: [null, 4, null, null], estados: ["sin_datos", "normal", "sin_datos", "sin_datos"] };
  const v = filaVista(f, pasos, true);
  assert.equal(v.celdas[0].texto, "4");
  assert.equal(v.celdas[1].texto, "—");
});
test("filaVista: sin vigencia todas las celdas son sin datos aunque haya valores", () => {
  const f = { ...fila("m", 3), valores: [5, 6], estados: ["normal", "evento"] };
  const v = filaVista(f, [T0, T0 + 30000], false);
  assert.ok(v.celdas.every((c) => c.simbolo === "sin_datos"));
  assert.equal(v.ultimo.texto, "—");
});
test("filaVista: el titulo de cada celda incluye valor y hora", () => {
  const v = filaVista({ ...fila("m", 1), valores: [5], estados: ["normal"] }, [T0], true);
  assert.match(v.celdas[0].titulo, /^\d\d:\d\d: 5 clientes$/);
  assert.match(v.ultimo.titulo, /5 clientes/);
});
test("estabilizarFilas: reutiliza el mismo objeto cuando la fila no cambio", () => {
  const f = { ...fila("m", 1), valores: [5], estados: ["normal"] };
  const a = filaVista(f, [T0], true);
  const previas = new Map([[a.mac, a]]);
  const igual = estabilizarFilas(previas, [filaVista(f, [T0], true)]);
  assert.equal(igual[0], a);
  const otra = estabilizarFilas(previas, [filaVista({ ...f, valores: [6] }, [T0], true)]);
  assert.notEqual(otra[0], a);
  assert.equal(otra[0].ultimo.texto, "6");
});

test("agruparAlarmas: incidentes y eventos de AP aparte, mas nuevos primero", () => {
  const l = [
    { id: "a|1|1", alcance: "ap", inicioTs: 10 },
    { id: "torre|T1|5", alcance: "torre", inicioTs: 5, eventoIds: [] },
    { id: "red|x|9", alcance: "red", inicioTs: 9, eventoIds: [] },
    { id: "b|1|20", alcance: "ap", inicioTs: 20 },
  ];
  const g = agruparAlarmas(l);
  assert.deepEqual(g.incidentes.map((a) => a.id), ["red|x|9", "torre|T1|5"]);
  assert.deepEqual(g.eventos.map((a) => a.id), ["b|1|20", "a|1|1"]);
  assert.deepEqual(agruparAlarmas(null), { incidentes: [], eventos: [] });
});

test("rutas: ids codificados, evento o incidente", () => {
  const ev = { id: "aa:bb|1700", alcance: "ap" };
  const inc = { id: "torre|T 1|1700", alcance: "torre", eventoIds: [] };
  assert.equal(rutaAlarma(ev), "/eventos/aa%3Abb%7C1700");
  assert.equal(rutaAlarma(inc), "/incidentes/torre%7CT%201%7C1700");
  assert.equal(enlaceAlarma(ev), "/alarmas/aa%3Abb%7C1700");
  assert.equal(enlaceAlarma(inc), "/incidentes/torre%7CT%201%7C1700");
  assert.equal(rutaReconocer(ev), "/api/eventos/aa%3Abb%7C1700/reconocer");
  assert.equal(rutaReconocer(inc), "/api/incidentes/torre%7CT%201%7C1700/reconocer");
});

const resp = (status) => async () => ({ ok: status >= 200 && status < 300, status });
test("reconocer: exito, conflicto, no encontrado, error y red", async () => {
  const ev = { id: "a|1", alcance: "ap" };
  assert.deepEqual(await reconocer(ev, resp(200)), { ok: true, mensaje: null });
  const c409 = await reconocer(ev, resp(409));
  assert.equal(c409.ok, false);
  assert.match(c409.mensaje, /cerrada/);
  assert.match((await reconocer(ev, resp(404))).mensaje, /ya no existe/i);
  assert.match((await reconocer(ev, resp(500))).mensaje, /500/);
  const r = await reconocer(ev, async () => { throw new Error("x"); });
  assert.equal(r.ok, false);
  assert.match(r.mensaje, /conectar/);
});
test("reconocer: llama por POST a la ruta codificada", async () => {
  let visto;
  await reconocer({ id: "a|1", alcance: "ap" }, async (url, opc) => { visto = [url, opc.method]; return { ok: true, status: 200 }; });
  assert.deepEqual(visto, ["/api/eventos/a%7C1/reconocer", "POST"]);
});

test("avisoCeguera: nada si no hay ceguera ni error vigente", () => {
  assert.equal(avisoCeguera({ ceguera: false, ultimaTs: 100 }, { ultimoError: null }), null);
  assert.equal(avisoCeguera(null, null), null);
});
test("avisoCeguera: certificado con texto especifico", () => {
  const a = avisoCeguera({ ceguera: false, ultimaTs: 100 }, { ultimoError: { tipo: "certificado", mensaje: "x", ts: 200 } });
  assert.equal(a.texto, "El certificado de cnMaestro no coincide. No se están tomando muestras.");
  assert.equal(a.tipo, "certificado");
});
test("avisoCeguera: un error anterior a la ultima muestra buena ya no se avisa", () => {
  assert.equal(avisoCeguera({ ceguera: false, ultimaTs: 300 }, { ultimoError: { tipo: "http", ts: 200 } }), null);
});
test("avisoCeguera: ceguera sin error y otros tipos de error", () => {
  assert.match(avisoCeguera({ ceguera: true, ultimaTs: 1 }, null).texto, /No se están tomando muestras/);
  assert.match(avisoCeguera({ ceguera: false, ultimaTs: 1 }, { ultimoError: { tipo: "login", ts: 5 } }).texto, /inicio de sesión/);
  assert.match(avisoCeguera({ ceguera: false, ultimaTs: 1 }, { ultimoError: { tipo: "inventado", ts: 5 } }).texto, /No se están tomando muestras/);
});

test("resumenVista: sin vigencia nunca muestra cifras", () => {
  const r = { aps: 324, apsEnLinea: 300, apsSinContacto: 24, clientes: 5000 };
  assert.deepEqual(resumenVista(r, true).map((x) => x.valor), ["324", "300", "24", "5000"]);
  assert.ok(resumenVista(r, false).every((x) => x.valor === "sin datos"));
  assert.ok(resumenVista(null, true).every((x) => x.valor === "sin datos"));
});

test("avisoCeguera: el tipo que trae la ronda manda sobre salud", () => {
  const a = avisoCeguera({ ceguera: true, errorTipo: "certificado", ultimaTs: 1 }, null);
  assert.equal(a.texto, "El certificado de cnMaestro no coincide. No se están tomando muestras.");
  const b = avisoCeguera({ ceguera: true, errorTipo: "timeout", ultimaTs: 1 }, { ultimoError: { tipo: "certificado", ts: 5 } });
  assert.match(b.texto, /no respondió a tiempo/);
});
test("filtrarYOrdenar: una fila cuyo ultimo estado es evento o sin contacto cuenta como con gravedad", () => {
  const conUltimo = (mac, estado, gravedad = 0) => ({ ...fila(mac, gravedad), valores: [5], estados: [estado] });
  const filas = [conUltimo("n", "normal"), conUltimo("e", "evento"), conUltimo("s", "sin_contacto"), conUltimo("g", "normal", 1)];
  assert.deepEqual(filtrarYOrdenar(filas, {}).map((f) => f.mac), ["s", "e", "g"]);
  assert.equal(filaVista(conUltimo("s", "sin_contacto"), [T0], true).gravedad, 3);
  assert.equal(filaVista(conUltimo("e", "evento"), [T0], true).gravedad, 2);
});
test("filaVista: un AP excluido se marca y cambia la fila estabilizada", () => {
  const pasos = [T0, T0 + 30000];
  const normal = filaVista({ ...fila("m", 0), valores: [5, 5], estados: ["normal", "normal"] }, pasos, true);
  const excl = filaVista({ ...fila("m", 0), excluido: true, valores: [5, 5], estados: ["normal", "normal"] }, pasos, true);
  assert.equal(normal.excluido, undefined);
  assert.equal(excl.excluido, true);
  assert.equal(estabilizarFilas(new Map([["m", normal]]), [excl])[0], excl, "no reutiliza la fila sin marca");
});

test("I4: aviso de lista corta al recargar", () => {
  const foto = { salud: { ultimaExitosaTs: 1000, ultimoError: { tipo: "lista_corta", mensaje: "x", ts: 2000 } }, alarmas: [] };
  const { ronda } = fusionarFoto(foto, []);
  assert.equal(ronda.ceguera, true);
  assert.equal(avisoCeguera(ronda, foto.salud).texto, "cnMaestro devolvió muy pocos AP. No se están tomando muestras.");
});

test("M3: un AP excluido no sube en gravedad aunque esté sin contacto", () => {
  assert.equal(gravedadEfectiva({ gravedad: 0, excluido: true, estados: ["sin_contacto"] }), 0);
  assert.equal(gravedadEfectiva({ gravedad: 0, estados: ["sin_contacto"] }), 3);
});
