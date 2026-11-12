import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { ventanaAlarma } from "../src/alarmas/ventana.js";

const T = 1793883476131;
const H = 3600000;

describe("ventanaAlarma", () => {
  it("recuperado: desde 6 h antes del inicio hasta 1 h después del fin", () => {
    assert.deepEqual(ventanaAlarma({ inicioTs: T, finTs: T + 600000, cierre: "recuperado" }), { desde: T - 21600000, hasta: T + 600000 + 3600000 });
  });

  it("sin finTs (sigue abierto): hasta 24 h después del inicio", () => {
    assert.deepEqual(ventanaAlarma({ inicioTs: T }), { desde: T - 21600000, hasta: T + 86400000 });
  });

  it("cerrado sin_recuperacion: hasta 24 h después del inicio aunque tenga finTs", () => {
    assert.deepEqual(ventanaAlarma({ inicioTs: T, finTs: T + 2 * H, cierre: "sin_recuperacion" }), { desde: T - 21600000, hasta: T + 86400000 });
  });

  it("con episodios: el inicio es el del primero", () => {
    const evento = { inicioTs: T + H, finTs: T + 3 * H, cierre: "recuperado", episodios: [{ inicioTs: T, finTs: T + H }, { inicioTs: T + 2 * H, finTs: T + 3 * H }] };
    assert.deepEqual(ventanaAlarma(evento), { desde: T - 6 * H, hasta: T + 4 * H });
  });

  it("episodios sin inicioTs: usa el del evento", () => {
    assert.deepEqual(ventanaAlarma({ inicioTs: T, episodios: [{}] }), { desde: T - 6 * H, hasta: T + 24 * H });
  });
});
