// Aceptación: la grabación real del corte de luz de Yrigoyen (2026-11-05, confirmado por Hernán)
// pasa entera por normalizarRonda, los repos reales y el motor.
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { conectarMongoPrueba } from "./conectarMongo.js";
import { inicioSinRefinar } from "../src/motor/cambiosEvento.js";

const motivoSalto = await conectarMongoPrueba();
const { reproducir } = motivoSalto ? {} : await import("./reproducir.js");


// Resultado de revisar a mano el resto de la grabación (Tarea 10, paso 4, revisado otra vez con inicio incierto). Son
// AP que ya estaban sin contacto en la primera ronda y no se recuperan, salvo dos. Como no se los vio caer no forman
// incidente, aunque sean 6 por torre. No se conoce su causa: la prueba solo congela lo observado.
// revisado: torre -> { eventos, estado, cierre, incidente }
const REVISADO = {
  "torre-27e9a1": { eventos: 6, estado: "abierto", incidente: false },
  "torre-3475ed": { eventos: 6, estado: "abierto", incidente: false },
  "torre-be4d2f": { eventos: 2, estado: "abierto", incidente: false },
  "torre-9b80c7": { eventos: 1, estado: "abierto", incidente: false },
  "torre-e6f051": { eventos: 2, estado: "cerrado", cierre: "recuperado", incidente: false },
};

describe("aceptación con grabación real", { skip: motivoSalto }, () => {
  let r;
  before(async () => { r = await reproducir("yrigoyen-2026-11-05.json.gz"); });
  after(async () => { await mongoose.disconnect(); });

  it("corte de luz en torre-Y", () => {
    const inc = r.incidentes.filter((i) => i.clave === "torre-Y");
    assert.equal(inc.length, 1);
    assert.equal(inc[0].eventoIds.length, 13);
    assert.ok(r.eventosDe("torre-Y").every((e) => e.episodios.at(-1).clase === "ap_sin_contacto"));
    assert.ok(r.eventosDe("torre-Y").some((e) => e.episodios.length >= 2));
    assert.equal(r.rondasCeguera, 0);
  });

  it("los 13 eventos de torre-Y son los 13 AP afectados", () => {
    assert.deepEqual(r.eventosDe("torre-Y").map((e) => e.mac).sort(), [...r.afectados].sort());
  });

  it("el motor no registra errores en la grabación", () => {
    assert.deepEqual(r.errores, []);
  });

  it("sys.dnTime da el inicio: los seis que se vio caer empiezan segundos antes de ser detectados", () => {
    const vistos = r.eventos.filter((e) => e.inicioIncierto !== true);
    assert.equal(vistos.length, 6);
    for (const e of vistos) {
      assert.equal(e.torre, "torre-Y");
      const adelanto = inicioSinRefinar(e._id) - e.inicioTs;
      assert.ok(adelanto > 0 && adelanto <= 30000, `entre la última muestra en línea y la primera sin contacto: ${adelanto}`);
    }
  });

  it("C3: los 24 AP ya caídos en la primera ronda son inciertos y su inicio sale del dnTime, antes de la grabación", () => {
    const inciertos = r.eventos.filter((e) => e.inicioIncierto === true);
    assert.equal(inciertos.length, 24);
    assert.ok(inciertos.every((e) => e.inicioTs < r.rondasTs[0] && inicioSinRefinar(e._id) === r.rondasTs[0]));
    assert.equal(r.eventosDe("torre-Y").filter((e) => e.inicioIncierto === true).length, 7);
  });

  it("C3: el incidente de torre-Y arranca en la caída que se vio, no en el dnTime de los ya caídos", () => {
    const [inc] = r.incidentes;
    assert.ok(inc.inicioTs > r.rondasTs[0], "después de la primera ronda");
    assert.equal(inc.inicioTs, Math.min(...r.eventosDe("torre-Y").filter((e) => e.inicioIncierto !== true).map((e) => e.inicioTs)));
  });

  it("revisado: el resto de la grabación son 17 AP sin contacto desde la primera ronda", () => {
    const otros = r.eventos.filter((e) => e.torre !== "torre-Y");
    assert.equal(r.eventos.length, 30);
    assert.equal(otros.length, 17);
    assert.ok(r.eventos.every((e) => e.clase === "ap_sin_contacto"));
    assert.ok(otros.every((e) => e.inicioIncierto === true && e.inicioTs < r.rondasTs[0] && e.episodios.length === 1));
    assert.deepEqual([...new Set(otros.map((e) => e.torre))].sort(), Object.keys(REVISADO).sort());
    for (const [torre, esperado] of Object.entries(REVISADO)) {
      const evs = r.eventosDe(torre);
      assert.equal(evs.length, esperado.eventos, torre);
      assert.ok(evs.every((e) => e.estado === esperado.estado && e.cierre === esperado.cierre), torre);
      assert.equal(evs.every((e) => e.incidenteId != null), esperado.incidente, torre);
    }
  });

  it("revisado: un solo incidente de torre, abierto, y ninguno de red", () => {
    assert.deepEqual(r.incidentes.map((i) => [i.alcance, i.clave, i.estado, i.eventoIds.length]),
      [["torre", "torre-Y", "abierto", 13]]);
  });

  it("revisado: alarmas, una por incidente y por AP suelto; las de los ya caídos de torre-Y se retiran al abrir el incidente", () => {
    const cuenta = (alcance, estado) => r.alarmas.filter((a) => a.alcance === alcance && a.estado === estado && a.retirada !== true).length;
    // Cada suma al incidente republica su alarma con la cantidad de AP al día: 1 apertura y 3 actualizaciones.
    const delIncidente = r.alarmas.filter((a) => a.alcance === "torre");
    assert.equal(new Set(delIncidente.map((a) => a.id)).size, 1, "un solo incidente");
    assert.equal(delIncidente.length, 4);
    assert.equal(r.alarmas.length, 37);
    assert.deepEqual(r.incidentes.map((i) => [i._id, i.eventoIds.length]).sort(),
      [...new Map(delIncidente.map((a) => [a.id, a.cantidadAps])).entries()].sort(), "la última alarma del incidente trae todos sus AP");
    assert.equal(cuenta("torre", "abierto"), 4);
    assert.equal(cuenta("ap", "abierto"), 24); // los 24 ya caídos en la primera ronda: 17 de otras torres y 7 de torre-Y
    assert.equal(cuenta("ap", "cerrado"), 2); // torre-e6f051 se recupera
    const deY = r.alarmas.filter((a) => a.alcance === "ap" && r.afectados.includes(a.clave));
    assert.equal(deY.filter((a) => a.retirada === true).length, 7);
    assert.equal(deY.filter((a) => a.retirada !== true).length, 7, "cada AP de torre-Y ya caído: una alarma propia y su retiro; los otros seis, ninguna");
    assert.ok(new Set(deY.map((a) => a.clave)).size === 7);
    const iRetiro = r.alarmas.findLastIndex((a) => a.retirada === true);
    assert.equal(r.alarmas.slice(iRetiro).filter((a) => a.alcance === "ap" && r.afectados.includes(a.clave) && a.retirada !== true).length, 0, "tras retirarlas ninguna vuelve");
  });

  it("costo de la ronda más cara, con eventos masivos", (t) => {
    const peor = r.rondas.reduce((a, b) => (b.ms > a.ms ? b : a));
    t.diagnostic(`ronda más lenta: #${peor.i}, ${peor.ms.toFixed(0)} ms, ${peor.llamadas} llamadas a repos, ${peor.operaciones} operaciones de Mongo`);
    assert.ok(peor.ms < 5000, "una ronda del motor debe caber con holgura en los 30 s del muestreo");
    assert.equal(r.rondas.length, 30);
  });
});

describe("I3: confirmación con la grabación real", { skip: motivoSalto }, () => {
  let r;
  before(async () => { await conectarMongoPrueba(); r = await reproducir("yrigoyen-2026-11-05.json.gz"); });
  after(async () => { await mongoose.disconnect(); });
  const ronda = (i) => r.rondasTs[i];
  const posterior = (sufijo) => r.eventos.find((e) => e.mac.endsWith(sufijo)).episodios[0].evidencia.posterior;

  it("E0:0C vuelve en la ronda 7 con nosta 4 y dropCount 141: esa es la métrica, 8 s antes de la ronda", () => {
    const p = posterior("E0:0C");
    assert.equal(p.nosta, 4);
    assert.equal(p.metricas.dropCount, 141);
    assert.ok(p.lstUpd > ronda(6) && p.lstUpd < ronda(7), `lstUpd a ${(p.lstUpd - ronda(7)) / 1000} s de la ronda 7`);
  });

  it("3B:19 no toma la marca con los valores viejos: 9 y 113, poco después de la ronda 7", () => {
    const p = posterior("3B:19");
    assert.equal(p.nosta, 9);
    assert.equal(p.metricas.dropCount, 113);
    assert.ok(p.lstUpd > ronda(7) && p.lstUpd < ronda(8));
  });
});

describe("I1: clientes afectados con la grabación real", { skip: motivoSalto }, () => {
  let r;
  before(async () => { await conectarMongoPrueba(); r = await reproducir("yrigoyen-2026-11-05.json.gz"); });
  after(async () => { await mongoose.disconnect(); });
  const clientes = (sufijo) => r.eventos.find((e) => e.mac.endsWith(sufijo)).episodios[0].evidencia.clientes;

  it("el_primer_episodio_ya_no_se_queda_con_los_de_la_apertura", () => {
    assert.ok(clientes("F1:A8").length >= 24, `F1:A8 ${clientes("F1:A8").length}`);
    assert.ok(clientes("E9:D0").length >= 41, `E9:D0 ${clientes("E9:D0").length}`);
    assert.ok(clientes("24:16").length >= 46, `24:16 ${clientes("24:16").length}`);
  });

  it("cada_cliente_tiene_su_vuelta_calculada_al_cerrar", () => {
    for (const c of clientes("24:16")) assert.ok(c.volvioS === null || c.volvioS > 0, c.mac);
    assert.ok(clientes("24:16").some((c) => c.volvioS > 0));
  });
});
