// Aceptación: la grabación real del corte de luz de Yrigoyen (2026-11-05, confirmado por Hernán)
// pasa entera por normalizarRonda, los repos reales y el motor.
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { conectarMongoPrueba } from "./conectarMongo.js";
import { inicioSinRefinar } from "../src/motor/cambiosEvento.js";

const motivoSalto = await conectarMongoPrueba();
const { reproducir } = motivoSalto ? {} : await import("./reproducir.js");


// Resultado de revisar a mano el resto de la grabación (Tarea 10, paso 4). Son AP que ya estaban sin contacto
// en la primera ronda y no se recuperan, salvo dos. No se conoce su causa: la prueba solo congela lo observado.
// revisado: torre -> { eventos, estado, cierre, incidente }
const REVISADO = {
  "torre-27e9a1": { eventos: 6, estado: "abierto", incidente: true },
  "torre-3475ed": { eventos: 6, estado: "abierto", incidente: true },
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

  it("sys.dnTime en ms refina el inicio: seis eventos empiezan antes de ser detectados", () => {
    const refinados = r.eventos.filter((e) => e.inicioTs < inicioSinRefinar(e._id));
    assert.equal(refinados.length, 6);
    for (const e of refinados) {
      assert.equal(e.torre, "torre-Y");
      assert.ok(inicioSinRefinar(e._id) - e.inicioTs <= 300000, "dentro de la ventana de 5 min");
    }
  });

  it("revisado: el resto de la grabación son 17 AP sin contacto desde la primera ronda", () => {
    const otros = r.eventos.filter((e) => e.torre !== "torre-Y");
    assert.equal(r.eventos.length, 30);
    assert.equal(otros.length, 17);
    assert.ok(r.eventos.every((e) => e.clase === "ap_sin_contacto"));
    assert.ok(otros.every((e) => e.inicioTs === r.rondasTs[0] && e.episodios.length === 1));
    assert.deepEqual([...new Set(otros.map((e) => e.torre))].sort(), Object.keys(REVISADO).sort());
    for (const [torre, esperado] of Object.entries(REVISADO)) {
      const evs = r.eventosDe(torre);
      assert.equal(evs.length, esperado.eventos, torre);
      assert.ok(evs.every((e) => e.estado === esperado.estado && e.cierre === esperado.cierre), torre);
      assert.equal(evs.every((e) => e.incidenteId != null), esperado.incidente, torre);
    }
  });

  it("revisado: tres incidentes de torre, todos abiertos, y ninguno de red", () => {
    assert.deepEqual(r.incidentes.map((i) => [i.alcance, i.clave, i.estado, i.eventoIds.length]).sort(),
      [["torre", "torre-27e9a1", "abierto", 6], ["torre", "torre-3475ed", "abierto", 6], ["torre", "torre-Y", "abierto", 13]]);
  });

  it("revisado: alarmas, una por incidente y por AP suelto, sin una por cada AP de torre-Y", () => {
    const cuenta = (alcance, estado) => r.alarmas.filter((a) => a.alcance === alcance && a.estado === estado).length;
    // Cada suma a un incidente republica su alarma con la cantidad de AP al día: 3 aperturas y 6 actualizaciones.
    const delIncidente = r.alarmas.filter((a) => a.alcance === "torre");
    assert.equal(new Set(delIncidente.map((a) => a.id)).size, 3, "tres incidentes distintos");
    assert.equal(delIncidente.length, 9);
    assert.equal(r.alarmas.length, 16);
    assert.deepEqual(r.incidentes.map((i) => [i._id, i.eventoIds.length]).sort(),
      [...new Map(delIncidente.map((a) => [a.id, a.cantidadAps])).entries()].sort(), "la última alarma de cada incidente trae todos sus AP");
    assert.equal(cuenta("torre", "abierto"), 9);
    assert.equal(cuenta("ap", "abierto"), 5); // torre-be4d2f 2, torre-9b80c7 1, torre-e6f051 2
    assert.equal(cuenta("ap", "cerrado"), 2); // torre-e6f051 se recupera
    assert.equal(r.alarmas.filter((a) => a.alcance === "ap" && r.afectados.includes(a.clave)).length, 0);
  });

  it("costo de la ronda más cara, con eventos masivos", (t) => {
    const peor = r.rondas.reduce((a, b) => (b.ms > a.ms ? b : a));
    t.diagnostic(`ronda más lenta: #${peor.i}, ${peor.ms.toFixed(0)} ms, ${peor.llamadas} llamadas a repos, ${peor.operaciones} operaciones de Mongo`);
    assert.ok(peor.ms < 5000, "una ronda del motor debe caber con holgura en los 30 s del muestreo");
    assert.equal(r.rondas.length, 30);
  });
});
