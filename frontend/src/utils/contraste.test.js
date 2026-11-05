import test from "node:test";
import assert from "node:assert/strict";
import { contraste } from "./contraste.js";
import { COLORES } from "./colores.js";

test("contraste conocido: negro sobre blanco es 21", () => {
  assert.equal(Math.round(contraste("#000000", "#FFFFFF")), 21);
  assert.equal(contraste("#FFFFFF", "#FFFFFF"), 1);
});
test("secundario #94A3B8 cumple 4.5 en fondo y tarjeta", () => {
  assert.ok(contraste("#94A3B8", "#0F172A") >= 4.5);
  assert.ok(contraste("#94A3B8", "#1B2336") >= 4.5);
});
test("todo color de texto o estado del tema cumple 4.5 en fondo y tarjeta", () => {
  for (const nombre of ["texto", "secundario", "normal", "criticoTexto", "atencion", "sinDatos"]) {
    for (const sup of ["fondo", "tarjeta"]) {
      const c = contraste(COLORES[nombre], COLORES[sup]);
      assert.ok(c >= 4.5, `${nombre} sobre ${sup}: ${c.toFixed(2)}`);
    }
  }
});
test("el critico #EF4444 cumple 3:1 como relleno o icono (no para texto)", () => {
  assert.ok(contraste(COLORES.critico, COLORES.fondo) >= 3);
  assert.ok(contraste(COLORES.critico, COLORES.tarjeta) >= 3);
});
