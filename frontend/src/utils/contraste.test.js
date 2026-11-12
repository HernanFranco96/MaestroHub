import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { contraste } from "./contraste.js";

// Los valores se leen de tema.css: esa es la unica fuente.
const css = readFileSync(new URL("../tema.css", import.meta.url), "utf8");
const COLORES = Object.fromEntries([...css.matchAll(/--color-([\w-]+):\s*(#[0-9A-Fa-f]{6})/g)].map((m) => [m[1], m[2]]));

const NOMBRES = [
  "fondo", "tarjeta", "borde", "texto", "secundario", "lateral", "lateral-texto", "acento",
  "critico", "critico-texto", "critico-fondo", "atencion", "atencion-texto", "atencion-fondo",
  "normal", "normal-texto", "normal-fondo", "sin-datos",
  "m-clientes", "m-cpu", "m-trafico", "m-canal", "m-retrans", "m-senal",
];

test("tema.css define todos los colores esperados", () => {
  for (const n of NOMBRES) assert.match(COLORES[n] ?? "", /^#[0-9A-Fa-f]{6}$/, n);
});
test("tema.css fija los valores del estilo B", () => {
  const esperado = {
    fondo: "#F8FAFC", tarjeta: "#FFFFFF", borde: "#E2E8F0", texto: "#0F172A", secundario: "#475569",
    lateral: "#0F172A", "lateral-texto": "#CBD5E1", acento: "#2563EB", critico: "#DC2626", "critico-texto": "#991B1B",
    "critico-fondo": "#FEE2E2", atencion: "#D97706", "atencion-fondo": "#FEF3C7", normal: "#16A34A",
    "normal-fondo": "#DCFCE7", "sin-datos": "#64748B", "m-clientes": "#2563EB", "m-cpu": "#7C3AED",
    "m-trafico": "#059669", "m-canal": "#DB2777", "m-retrans": "#D97706", "m-senal": "#0891B2",
  };
  for (const [n, v] of Object.entries(esperado)) assert.equal(COLORES[n]?.toUpperCase(), v, n);
});
test("contraste conocido: negro sobre blanco es 21", () => {
  assert.equal(Math.round(contraste("#000000", "#FFFFFF")), 21);
  assert.equal(contraste("#FFFFFF", "#FFFFFF"), 1);
});
test("todo color de texto cumple 4.5 sobre fondo y tarjeta", () => {
  for (const nombre of ["texto", "secundario", "acento", "critico-texto", "atencion-texto", "normal-texto", "sin-datos"]) {
    for (const sup of ["fondo", "tarjeta"]) {
      const c = contraste(COLORES[nombre], COLORES[sup]);
      assert.ok(c >= 4.5, `${nombre} sobre ${sup}: ${c.toFixed(2)}`);
    }
  }
});
test("pares de texto sobre su fondo de etiqueta o lateral cumplen 4.5", () => {
  const pares = [
    ["lateral-texto", "lateral"], ["critico-texto", "critico-fondo"], ["atencion-texto", "atencion-fondo"],
    ["normal-texto", "normal-fondo"], ["texto", "critico-fondo"], ["texto", "atencion-fondo"], ["texto", "normal-fondo"],
  ];
  for (const [t, f] of pares) {
    const c = contraste(COLORES[t], COLORES[f]);
    assert.ok(c >= 4.5, `${t} sobre ${f}: ${c.toFixed(2)}`);
  }
});
test("texto blanco sobre el acento (botón Entrar) y sobre el lateral cumple 4.5", () => {
  assert.ok(contraste("#FFFFFF", COLORES.acento) >= 4.5);
  assert.ok(contraste("#FFFFFF", COLORES.lateral) >= 4.5);
});
test("colores de relleno, borde e ícono (críticos, estado, métricas) cumplen 3:1 sobre tarjeta", () => {
  for (const n of ["critico", "atencion", "normal", "acento", "m-clientes", "m-cpu", "m-trafico", "m-canal", "m-retrans", "m-senal"]) {
    const c = contraste(COLORES[n], COLORES.tarjeta);
    assert.ok(c >= 3, `${n} sobre tarjeta: ${c.toFixed(2)}`);
  }
});
test("los 8 colores de alarma de Comparar cumplen 3:1 sobre la tarjeta y son todos distintos", () => {
  const nombres = Array.from({ length: 8 }, (_, i) => `alarma-${i + 1}`);
  for (const n of nombres) {
    const c = contraste(COLORES[n], COLORES.tarjeta);
    assert.ok(c >= 3, `${n} sobre tarjeta: ${c?.toFixed?.(2)}`);
  }
  assert.equal(new Set(nombres.map((n) => COLORES[n].toUpperCase())).size, 8);
});
