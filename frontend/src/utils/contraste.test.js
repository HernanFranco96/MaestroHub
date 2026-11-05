import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { contraste } from "./contraste.js";

// Los valores se leen de tema.css: esa es la unica fuente.
const css = readFileSync(new URL("../tema.css", import.meta.url), "utf8");
const COLORES = Object.fromEntries([...css.matchAll(/--color-([\w-]+):\s*(#[0-9A-Fa-f]{6})/g)].map((m) => [m[1], m[2]]));

test("tema.css define todos los colores esperados", () => {
  for (const n of ["fondo", "tarjeta", "borde", "texto", "secundario", "normal", "critico", "critico-texto", "atencion", "sin-datos"]) {
    assert.match(COLORES[n] ?? "", /^#[0-9A-Fa-f]{6}$/, n);
  }
});
test("contraste conocido: negro sobre blanco es 21", () => {
  assert.equal(Math.round(contraste("#000000", "#FFFFFF")), 21);
  assert.equal(contraste("#FFFFFF", "#FFFFFF"), 1);
});
test("secundario #94A3B8 cumple 4.5 en fondo y tarjeta", () => {
  assert.equal(COLORES.secundario.toUpperCase(), "#94A3B8");
  assert.ok(contraste("#94A3B8", COLORES.fondo) >= 4.5);
  assert.ok(contraste("#94A3B8", COLORES.tarjeta) >= 4.5);
});
test("todo color de texto o estado del tema cumple 4.5 en fondo y tarjeta", () => {
  for (const nombre of ["texto", "secundario", "normal", "critico-texto", "atencion", "sin-datos"]) {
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
