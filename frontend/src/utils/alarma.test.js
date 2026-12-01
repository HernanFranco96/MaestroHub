import test from "node:test";
import assert from "node:assert/strict";
import {
  CAUSAS, MOTIVOS, clienteSeries, cuerpoReconocer, etiquetasCambio, filasClientes, guardarClasificacion, reconocerConClasificacion, clasificarIncidente, confirmarMotivo, accionSobreVista, pasosConfirmar, valoresCorreccion, enlaceDetalleVista, primerApDeVista,
  seriesAlarma, textoCompactada, textoMotivo, textoParcial, textoSinAlarma,
} from "./alarma.js";
import { METRICAS_AP } from "./metricas.js";

const T0 = 1_700_000_000_000;
const MIN = 60000;
const HORA = 60 * MIN;

const radio = (ts, extra = {}) => ({ ts, lstUpd: ts, dlRSSI: ts.map(() => -60), ulRSSI: ts.map(() => -62), dlSNR: ts.map(() => 28), ulSNR: ts.map(() => 26), ...extra });

function alarmaBase(clientes = []) {
  return {
    id: "e1", mac: "AA", inicioTs: T0, finTs: T0 + 90 * MIN, desde: T0 - 6 * HORA, hasta: T0 + 2.5 * HORA, clase: "clientes_en_linea",
    ap: { ts: [T0 - 60000, T0, T0 + 30000], clientes: [10, 0, 0], offline: [0, 10, 10], nosta: [], enLinea: [], hueco: [] },
    metricas: { ts: [T0 - 60000, T0], cpu: [10, 95], dlTPut: [1000, 0], ulTPut: [500, 0] },
    clientes, completo: { ap: true, clientes: true }, rondasDesde: T0 - 6 * HORA, rondasHasta: T0 + 30000,
  };
}

test("CAUSAS y MOTIVOS: claves y textos acordados", () => {
  assert.deepEqual(CAUSAS.map((c) => c.clave), ["corte_luz", "enlace", "radio_ap", "reinicio_manual", "clientes", "desconocida", "otra"]);
  assert.equal(CAUSAS.find((c) => c.clave === "enlace").etiqueta, "Enlace / backhaul");
  assert.equal(MOTIVOS.DEV_PING_TIMEOUT, "Comunicación perdida");
  assert.equal(textoMotivo("DEV_CFG_UPDATE"), "Cambio de configuración");
  assert.equal(textoMotivo("DEV_SW_REBOOT"), "Reinicio del cliente");
  assert.equal(textoMotivo("OTRO_X"), "OTRO_X");
  assert.equal(textoMotivo(null), "sin dato");
});

test("filasClientes: volvió con upTime posterior al inicio -> reiniciado y 'a los 74 min'", () => {
  const cli = {
    mac: "C1", cambios: [[T0 - 60000, true, null], [T0, false, "DEV_PING_TIMEOUT"], [T0 + 74 * MIN, true, null]],
    radio: radio([T0 - 30000, T0 + 75 * MIN]), upTime: [864000, 120],
  };
  const [f] = filasClientes(alarmaBase([cli]), null);
  assert.equal(f.mac, "C1");
  assert.equal(f.volvio, "a los 74 min");
  assert.equal(f.reiniciado, true);
  assert.equal(f.motivo, "Comunicación perdida");
  assert.equal(f.rssiAntes, -60);
  assert.equal(f.snrAntes, 28);
});

test("filasClientes: sin cambio de vuelta -> 'no'; upTime continuo -> no reiniciado; cliente caído antes del inicio no cuenta", () => {
  const sinVuelta = { mac: "C2", cambios: [[T0, false, "DEV_CFG_UPDATE"]], radio: radio([T0 - 30000]), upTime: [864000] };
  const volvioSinReinicio = {
    mac: "C3", cambios: [[T0, false, null], [T0 + 10 * MIN, true, null]], radio: radio([T0 - 30000, T0 + 11 * MIN]), upTime: [864000, 864000 + 41 * 60],
  };
  const previo = { mac: "C4", cambios: [[T0 - 3 * HORA, false, "DEV_PING_TIMEOUT"]], radio: radio([T0 - 4 * HORA]), upTime: [10] };
  const filas = filasClientes(alarmaBase([sinVuelta, volvioSinReinicio, previo]), null);
  assert.deepEqual(filas.map((f) => f.mac), ["C2", "C3"]);
  assert.equal(filas[0].volvio, "no");
  assert.equal(filas[0].reiniciado, false);
  assert.equal(filas[1].volvio, "a los 10 min");
  assert.equal(filas[1].reiniciado, false);
});

test("filasClientes: sin datos de clientes en la alarma usa la evidencia; 'no' solo si el episodio cerró sin regreso", () => {
  const clientes = [{ mac: "C9", motivoCaida: "DEV_CFG_UPDATE", volvioS: 300 }, { mac: "C8", motivoCaida: null, volvioS: null }, { mac: "C7", motivoCaida: null }];
  const cerrado = { episodios: [{ inicioTs: T0, finTs: T0 + HORA, evidencia: { clientes } }] };
  assert.deepEqual(filasClientes(alarmaBase([]), cerrado).map((f) => [f.mac, f.motivo, f.volvio, f.rssiAntes, f.reiniciado]), [
    ["C9", "Cambio de configuración", "a los 5 min", null, false],
    ["C8", "sin dato", "no", null, false],
    ["C7", "sin dato", "sin dato", null, false],
  ]);
  const abierto = { episodios: [{ inicioTs: T0, evidencia: { clientes } }] };
  const a = { ...alarmaBase([]), finTs: null };
  assert.deepEqual(filasClientes(a, abierto).map((f) => f.volvio), ["a los 5 min", "todavía no", "todavía no"]);
  assert.deepEqual(filasClientes(null, null), []);
});

test("seriesAlarma: mediana de SNR de los clientes en línea por instante", () => {
  const a = { mac: "A", cambios: [[T0 - 60000, true, null], [T0, false, null]], radio: radio([T0 - 60000], { dlSNR: [30] }), upTime: [1] };
  const b = { mac: "B", cambios: [[T0 - 60000, true, null]], radio: radio([T0 - 60000], { dlSNR: [20] }), upTime: [1] };
  const s = seriesAlarma(alarmaBase([a, b]));
  assert.equal(s.clientes.length, 3);
  assert.deepEqual(s.snrMediana.map((f) => f.dlSNR), [25, 20, 20]);
  assert.equal(s.metricas.length, METRICAS_AP.length + 1);
  const cpu = s.metricas.find((m) => m.metrica.id === "cpu");
  assert.equal(cpu.actual, "95 %");
});

test("seriesAlarma: clientes sin radio -> snrMediana todo null, sin lanzar", () => {
  const sinRadio = { mac: "X", cambios: [[T0, false, null]] };
  for (const clientes of [[sinRadio], [], undefined]) {
    const s = seriesAlarma({ ...alarmaBase(clientes) });
    assert.equal(s.snrMediana.length, 3);
    assert.ok(s.snrMediana.every((f) => f.dlSNR === null && f.ulSNR === null));
  }
  const vacia = seriesAlarma({ id: "z", inicioTs: T0, ap: { ts: [] }, metricas: { ts: [] }, clientes: [] });
  assert.deepEqual(vacia.clientes, []);
});

test("seriesAlarma: un hueco en la serie del AP corta la línea, no es cero", () => {
  const a = alarmaBase([]);
  a.ap = { ts: [T0, T0 + 10 * MIN], clientes: [5, 5], offline: [0, 0] };
  const s = seriesAlarma(a);
  assert.equal(s.clientes.length, 3);
  assert.equal(s.clientes[1].valores, null);
});

test("clienteSeries: curvas de señal; cliente sin radio o inexistente -> filas vacías", () => {
  const cli = { mac: "C1", cambios: [], radio: radio([T0, T0 + 5 * MIN], { dlRSSI: [-60, -61] }), upTime: [1, 2] };
  const sinRadio = { mac: "C2", cambios: [[T0, false, null]] };
  const a = alarmaBase([cli, sinRadio]);
  const filas = clienteSeries(a, "C1");
  assert.equal(filas.length, 2);
  assert.deepEqual(filas.map((f) => f.dlRSSI), [-60, -61]);
  assert.deepEqual(clienteSeries(a, "C2"), []);
  assert.deepEqual(clienteSeries(a, "nadie"), []);
  assert.deepEqual(clienteSeries(null, "C1"), []);
});

test("textoParcial", () => {
  assert.equal(textoParcial({ completo: { clientes: false }, rondasDesde: null }), "Sin señal de clientes");
  assert.match(textoParcial({ completo: { clientes: false }, rondasDesde: T0, desde: T0 - 6 * HORA }), /^Datos de clientes desde \d\d:\d\d$/);
  assert.equal(textoParcial({ completo: { clientes: false }, rondasDesde: T0 - 6 * HORA + 30000, desde: T0 - 6 * HORA }), null);
  assert.equal(textoParcial({ completo: { clientes: true }, rondasDesde: T0 }), null);
  assert.equal(textoParcial(null), null);
});

test("cuerpoReconocer: sin causa elegida NO manda la clave causa", () => {
  assert.deepEqual(cuerpoReconocer({ causa: "", nota: "  " }), {});
  assert.deepEqual(cuerpoReconocer({ causa: "", nota: " hola " }), { nota: "hola" });
  assert.ok(!("causa" in cuerpoReconocer({ causa: "", nota: "x" })));
  assert.deepEqual(cuerpoReconocer({ causa: "enlace", nota: "" }), { causa: "enlace" });
  assert.deepEqual(cuerpoReconocer({ causa: "enlace", nota: "n" }), { causa: "enlace", nota: "n" });
});

test("reconocerConClasificacion y guardarClasificacion: cuerpo, método y traducción de errores", async () => {
  const llamadas = [];
  const respuesta = (status, json) => ({ ok: status < 400, status, json: async () => json });
  const pedir = (r) => async (url, op) => { llamadas.push([url, op.method, op.body]); return r; };
  let r = await reconocerConClasificacion("/api/eventos/e1/reconocer", { causa: "", nota: "" }, pedir(respuesta(200, {})));
  assert.deepEqual(r, { ok: true, mensaje: null, recargar: false });
  assert.deepEqual(llamadas[0], ["/api/eventos/e1/reconocer", "POST", "{}"]);
  r = await reconocerConClasificacion("/api/eventos/e1/reconocer", { causa: "enlace", nota: "" }, pedir(respuesta(409, { error: "evento_cerrado" })));
  assert.equal(r.ok, false);
  assert.equal(r.recargar, true);
  assert.match(r.mensaje, /cerrado/);
  r = await guardarClasificacion("e1", { causa: null, nota: "" }, pedir(respuesta(200, {})));
  assert.equal(r.ok, true);
  assert.deepEqual(llamadas.at(-1), ["/api/alarmas/e1/clasificacion", "PUT", JSON.stringify({ causa: null, nota: null })]);
  r = await guardarClasificacion("e1", { causa: "enlace", nota: "n" }, async () => { throw new Error("red"); });
  assert.equal(r.ok, false);
  assert.match(r.mensaje, /conectar/);
});

test("etiquetasCambio: fuera de lo normal, reinicio del AP, sin contacto; sin datos no lanza", () => {
  const evidencia = {
    valores: [{ campo: "cpu", serie: [{ ts: T0 - 1000, valor: 90 }], ultimo: 90, antiguedadS: 5, banda: { mediana: 20, q1: 15, q3: 25 }, estado: "fuera" }],
    cambiosDiscretos: [{ campo: "rebCnt", antes: 3, despues: 4, ts: T0 }, { campo: "rfFreq", antes: 5180, despues: 5200, ts: T0 - 5 * MIN }],
  };
  const e = etiquetasCambio(evidencia, { ...alarmaBase([]), clase: "ap_sin_contacto" });
  assert.ok(e.some((x) => x.tono === "critico" && /reinici/i.test(x.texto)));
  assert.ok(e.some((x) => x.tono === "critico" && /sin contacto/i.test(x.texto)));
  assert.ok(e.some((x) => x.tono === "atencion" && /CPU/.test(x.texto)));
  assert.ok(e.some((x) => /Frecuencia/.test(x.texto)));
  assert.deepEqual(etiquetasCambio(null, null), []);
  assert.deepEqual(etiquetasCambio(null, alarmaBase([])), []);
});

test("etiquetasCambio: toma también los cambios discretos de las métricas guardadas", () => {
  const a = alarmaBase([]);
  a.metricas = { ts: [T0 - 2 * MIN, T0 - MIN, T0], rfFreq: [5180, 5180, 5200], rebCnt: [1, 1, 1] };
  const e = etiquetasCambio(null, a);
  assert.equal(e.length, 1);
  assert.match(e[0].texto, /Frecuencia.*5180.*5200/);
});

test("filasClientes: un cliente que cae 50 min después de la recuperación no figura; con episodio elegido solo los de ese episodio", () => {
  const e1 = { inicioTs: T0, finTs: T0 + 10 * MIN };
  const e2 = { inicioTs: T0 + 60 * MIN, finTs: T0 + 70 * MIN };
  const a = { ...alarmaBase([
    { mac: "A", cambios: [[T0, false, null], [T0 + 5 * MIN, true, null]] },
    { mac: "B", cambios: [[T0 + 60 * MIN, false, null]] },
    { mac: "F", cambios: [[T0 + 50 * MIN, false, null]] },
  ]), finTs: T0 + 70 * MIN };
  assert.deepEqual(filasClientes(a, null, e1).map((f) => f.mac), ["A"]);
  assert.deepEqual(filasClientes(a, null, e2).map((f) => f.mac), ["B"]);
});

test("filasClientes: 'todavía no' con la alarma abierta y 'sin dato' si cerró con clientes incompletos", () => {
  const cli = { mac: "A", cambios: [[T0, false, null]] };
  assert.equal(filasClientes({ ...alarmaBase([cli]), finTs: null }, null)[0].volvio, "todavía no");
  assert.equal(filasClientes({ ...alarmaBase([cli]), completo: { ap: true, clientes: false } }, null)[0].volvio, "sin dato");
});

test("filasClientes: reiniciado solo mira filas cercanas al regreso", () => {
  const cli = {
    mac: "R", cambios: [[T0, false, null], [T0 + 10 * MIN, true, null]], radio: radio([T0 - 30000, T0 + 200 * MIN]), upTime: [864000, 60],
  };
  assert.equal(filasClientes(alarmaBase([cli]), null)[0].reiniciado, false);
});

test("etiquetasCambio: sin alarma usa la clase del evento", () => {
  assert.ok(etiquetasCambio(null, null, "ap_sin_contacto").some((x) => /sin contacto/i.test(x.texto)));
});

test("clienteSeries: sin dato de señal mientras el cliente está fuera de línea", () => {
  const cli = { mac: "C1", cambios: [[T0 - MIN, true, null], [T0, false, null], [T0 + 6 * MIN, true, null]], radio: radio([T0 - MIN, T0 + 3 * MIN, T0 + 6 * MIN]), upTime: [1, 1, 1] };
  assert.deepEqual(clienteSeries(alarmaBase([cli]), "C1").map((f) => f.dlRSSI), [-60, null, -60]);
});

test("seriesAlarma: la fila de SNR dice 'sin dato' si no hay medianas antes del inicio", () => {
  const s = seriesAlarma(alarmaBase([]));
  assert.equal(s.metricas.at(-1).actual, "sin dato");
});

test("textoSinAlarma: reciente se está armando; con más de 25 h, sin línea de tiempo guardada", () => {
  const ahora = T0 + 100 * HORA;
  assert.match(textoSinAlarma(ahora - 10 * MIN, ahora), /se está armando/);
  assert.match(textoSinAlarma(ahora - 25 * HORA, ahora), /se está armando/); // justo 25 h: todavía reciente
  assert.equal(textoSinAlarma(ahora - 25 * HORA - 1, ahora), "Sin línea de tiempo guardada para este evento");
  assert.match(textoSinAlarma(null, ahora), /se está armando/); // sin inicio no se afirma nada
});

test("textoCompactada: solo para las alarmas viejas a las que se les borró el detalle", () => {
  assert.equal(textoCompactada({ compactada: true }), "Alarma de más de 90 días: la línea de tiempo y el detalle de clientes ya no se guardan. Queda el resumen.");
  assert.equal(textoCompactada({ compactada: false }), null);
  assert.equal(textoCompactada({}), null);
  assert.equal(textoCompactada(null), null);
});

test("clasificarIncidente y confirmarMotivo: evento una llamada; incidente abierto reconoce con causa; reconocida solo clasifica", async () => {
  const llamadas = [];
  const pedir = async (url, op) => { llamadas.push([url, op.method, op.body]); return { ok: true, status: 200, json: async () => ({}) }; };
  let r = await clasificarIncidente("i1", { causa: "radio_ap", nota: "" }, pedir);
  assert.equal(r.ok, true);
  assert.deepEqual(llamadas.at(-1), ["/api/incidentes/i1/clasificacion", "PUT", JSON.stringify({ causa: "radio_ap", nota: null })]);

  llamadas.length = 0;
  r = await confirmarMotivo({ id: "e1", alcance: "ap", estado: "abierto", causaSugerida: "radio_ap", eventoIds: ["e1"] }, pedir);
  assert.equal(r.ok, true);
  assert.deepEqual(llamadas, [["/api/eventos/e1/reconocer", "POST", JSON.stringify({ causa: "radio_ap" })]]);

  llamadas.length = 0;
  await confirmarMotivo({ id: "i1", alcance: "torre", estado: "abierto", causaSugerida: "radio_ap", eventoIds: ["e1", "e2"] }, pedir);
  assert.deepEqual(llamadas.map((l) => [l[0], l[1]]), [["/api/incidentes/i1/reconocer", "POST"]]); // una sola llamada, con la causa

  llamadas.length = 0;
  await confirmarMotivo({ id: "e1", alcance: "ap", estado: "reconocido", causaSugerida: "radio_ap", eventoIds: ["e1"] }, pedir);
  assert.deepEqual(llamadas.map((l) => [l[0], l[1]]), [["/api/alarmas/e1/clasificacion", "PUT"]]);

  // si reconocer falla, se informa el error
  llamadas.length = 0;
  const falla = async (url, op) => { llamadas.push([url, op.method]); return { ok: false, status: 409, json: async () => ({ error: "incidente_cerrado" }) }; };
  r = await confirmarMotivo({ id: "i1", alcance: "red", estado: "abierto", causaSugerida: "radio_ap", eventoIds: [] }, falla);
  assert.equal(r.ok, false);
  assert.equal(llamadas.length, 1);
});

test("decisión de Confirmar/Corregir según alcance y estado: reconocer solo si está abierta, cerrada solo clasifica", async () => {
  const v = (alcance, estado) => ({ id: "x1", alcance, estado, causaSugerida: "radio_ap", eventoIds: ["e1"] });
  assert.equal(accionSobreVista(v("ap", "abierto")), "reconocer");
  assert.equal(accionSobreVista(v("ap", "reconocido")), "clasificar");
  assert.equal(accionSobreVista(v("ap", "cerrado")), "clasificar");
  assert.equal(accionSobreVista(v("torre", "abierto")), "reconocer");
  assert.equal(accionSobreVista(v("torre", "reconocido")), "clasificar");
  assert.equal(accionSobreVista(v("red", "cerrado")), "clasificar");
  assert.deepEqual(pasosConfirmar(v("ap", "abierto")), ["reconocer_con_causa"]);
  assert.deepEqual(pasosConfirmar(v("torre", "abierto")), ["reconocer_con_causa"]);
  for (const e of ["reconocido", "cerrado"]) for (const a of ["ap", "torre"]) assert.deepEqual(pasosConfirmar(v(a, e)), ["clasificar"]);

  // llamadas reales para evento y incidente cerrados: solo PUT, nunca reconocer
  const llamadas = [];
  const pedir = async (url, op) => { llamadas.push([url, op.method]); return { ok: true, status: 200, json: async () => ({}) }; };
  await confirmarMotivo(v("torre", "abierto"), pedir);
  assert.deepEqual(llamadas, [["/api/incidentes/x1/reconocer", "POST"]]);
  llamadas.length = 0;
  await confirmarMotivo(v("ap", "cerrado"), pedir);
  await confirmarMotivo(v("torre", "cerrado"), pedir);
  assert.deepEqual(llamadas.map((l) => l.slice(0, 2)), [["/api/alarmas/e1/clasificacion", "PUT"], ["/api/incidentes/x1/clasificacion", "PUT"]]);
});

test("Confirmar motivo sobre una alarma ya reconocida o cerrada no manda `nota` (el backend conserva la del operador)", async () => {
  const cuerpos = [];
  const pedir = async (url, op) => { cuerpos.push(JSON.parse(op.body)); return { ok: true, status: 200, json: async () => ({}) }; };
  await confirmarMotivo({ id: "e1", alcance: "ap", estado: "reconocido", causaSugerida: "radio_ap", eventoIds: ["e1"] }, pedir);
  await confirmarMotivo({ id: "i1", alcance: "torre", estado: "cerrado", causaSugerida: "radio_ap", eventoIds: ["e1"] }, pedir);
  assert.deepEqual(cuerpos, [{ causa: "radio_ap" }, { causa: "radio_ap" }]);
  assert.ok(cuerpos.every((c) => !("nota" in c)));
});

test("valoresCorreccion: preselección y nota vigente", () => {
  const ev = (estado, extra = {}) => ({ id: "e1", alcance: "ap", estado, causaSugerida: "radio_ap", causa: null, eventoIds: ["e1"], ...extra });
  // abierta: preselecciona la sugerida, sin aviso
  assert.deepEqual(valoresCorreccion(ev("abierto"), null), { causaInicial: "radio_ap", actual: { causa: "radio_ap", nota: "" }, avisoNota: null });
  // reconocida con clasificación guardada: conserva causa y nota
  const v = valoresCorreccion(ev("reconocido"), { clasificacion: { causa: "enlace", nota: "cable roto" } });
  assert.deepEqual(v, { causaInicial: "enlace", actual: { causa: "enlace", nota: "cable roto" }, avisoNota: null });
  // reconocida sin clasificación: la sugerida y nota vacía
  assert.equal(valoresCorreccion(ev("cerrado"), { clasificacion: null }).causaInicial, "radio_ap");
  // la causa de la vista gana a la sugerida
  assert.equal(valoresCorreccion(ev("abierto", { causa: "corte_luz" }), null).causaInicial, "corte_luz");
  // evento ya clasificable cuya alarma no se pudo leer: avisa
  assert.match(valoresCorreccion(ev("reconocido"), null).avisoNota, /nota anterior/);
  // incidente: nunca lee la alarma, sin aviso
  assert.equal(valoresCorreccion({ id: "i1", alcance: "torre", estado: "reconocido", causaSugerida: "enlace" }, null).avisoNota, null);
});

test("valoresCorreccion: el aviso de la nota depende del fallo de lectura", () => {
  const rec = { id: "e1", alcance: "ap", estado: "reconocido", eventoIds: ["e1"] };
  assert.match(valoresCorreccion(rec, null, { tipo: "red" }).avisoNota, /conectar con el servidor/);
  assert.match(valoresCorreccion(rec, null, { tipo: "sin_sesion" }).avisoNota, /sesión venció/);
  assert.match(valoresCorreccion(rec, null, { tipo: "servidor" }).avisoNota, /servidor no pudo/);
  assert.match(valoresCorreccion(rec, null).avisoNota, /No se pudo cargar la nota anterior/);
  // 404: la alarma todavía no se armó, no hay nota que perder
  assert.equal(valoresCorreccion(rec, null, { tipo: "no_encontrado" }).avisoNota, null);
});

test("enlaceDetalleVista: incidente a su pantalla, evento a la de su alarma", () => {
  assert.equal(enlaceDetalleVista({ id: "torre|T 1|5", alcance: "torre", eventoIds: ["e1"] }), "/incidentes/torre%7CT%201%7C5");
  assert.equal(enlaceDetalleVista({ id: "e|1", alcance: "ap", eventoIds: ["e|1"] }), "/alarmas/e%7C1");
  assert.equal(enlaceDetalleVista({ id: "e2", alcance: "ap" }), "/alarmas/e2");
});

test("primerApDeVista: nombre, MAC y evento salen del mismo AP", () => {
  const vista = {
    aps: [{ eventoId: "e7", mac: "BB", nombre: "AP-B" }, { eventoId: "e1", mac: "AA", nombre: "AP-A" }],
    macs: ["AA", "BB"], eventoIds: ["e1", "e7"], // listas en otro orden: no se mezclan con aps
  };
  assert.deepEqual(primerApDeVista(vista), { nombre: "AP-B", mac: "BB", eventoId: "e7" });
  assert.deepEqual(primerApDeVista({ macs: ["AA"], eventoIds: ["e1"] }), { nombre: null, mac: "AA", eventoId: "e1" });
  assert.deepEqual(primerApDeVista({ aps: [{ mac: "AA" }] }), { nombre: null, mac: "AA", eventoId: null });
  assert.equal(primerApDeVista({ aps: [], macs: [], eventoIds: [] }), null);
  assert.equal(primerApDeVista(null), null);
});

test("mismaRuta compara decodificado y tolera codificaciones rotas", async () => {
  const { mismaRuta } = await import("./alarma.js");
  assert.equal(mismaRuta("/alarmas/AA%3ABB%7C1", "/alarmas/AA:BB|1"), true);
  assert.equal(mismaRuta("/alarmas/a", "/alarmas/b"), false);
  assert.equal(mismaRuta("/alarmas/%E0%A4%A", "/alarmas/%E0%A4%A"), true);
  assert.equal(mismaRuta("/alarmas/%E0%A4%A", "/alarmas/x"), false);
});
