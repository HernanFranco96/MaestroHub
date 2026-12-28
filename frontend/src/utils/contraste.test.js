import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { contraste } from "./contraste.js";

// Los valores se leen de tema.css: esa es la unica fuente (bloque claro @theme y bloque oscuro [data-tema="oscuro"]).
const css = readFileSync(new URL("../tema.css", import.meta.url), "utf8");
const leer = (bloque) =>
  Object.fromEntries([...(bloque ?? "").matchAll(/--color-([\w-]+):\s*(#[0-9A-Fa-f]{6})/g)].map((m) => [m[1], m[2]]));
const CLARO = leer(css.match(/@theme static\s*\{[^}]*\}/)?.[0]);
const OSCURO = leer(css.match(/\[data-tema="oscuro"\]\s*\{[^}]*\}/)?.[0]);
const TEMAS = { claro: CLARO, oscuro: OSCURO };
const COLORES = CLARO;

const GRAVEDADES = ["g-critica", "g-alta", "g-media", "g-info"];
const NOMBRES = [
  "fondo", "tarjeta", "borde", "texto", "secundario", "lateral", "lateral-texto", "acento",
  "critico", "critico-texto", "critico-fondo", "atencion", "atencion-texto", "atencion-fondo",
  "normal", "normal-texto", "normal-fondo", "sin-datos",
  "m-clientes", "m-cpu", "m-trafico", "m-canal", "m-retrans", "m-senal",
  ...GRAVEDADES, ...GRAVEDADES.map((g) => `${g}-texto`), ...GRAVEDADES.map((g) => `${g}-fondo`),
  ...Array.from({ length: 8 }, (_, i) => `alarma-${i + 1}`),
];

test("tema.css define todos los colores esperados en ambos temas", () => {
  for (const [tema, colores] of Object.entries(TEMAS)) {
    for (const n of NOMBRES) assert.match(colores[n] ?? "", /^#[0-9A-Fa-f]{6}$/, `${tema}: ${n}`);
  }
});
test("tema.css fija los valores del estilo B", () => {
  const esperado = {
    fondo: "#F1F5F9", tarjeta: "#FFFFFF", borde: "#D8E0EA", texto: "#0F172A", secundario: "#475569",
    lateral: "#0F172A", "lateral-texto": "#CBD5E1", acento: "#2563EB", critico: "#DC2626", "critico-texto": "#991B1B",
    "critico-fondo": "#FEE2E2", atencion: "#D97706", "atencion-fondo": "#FEF3C7", normal: "#16A34A",
    "normal-fondo": "#DCFCE7", "sin-datos": "#5B6B80", "m-clientes": "#2563EB", "m-cpu": "#7C3AED",
    "m-trafico": "#059669", "m-canal": "#DB2777", "m-retrans": "#D97706", "m-senal": "#0891B2",
  };
  for (const [n, v] of Object.entries(esperado)) assert.equal(COLORES[n]?.toUpperCase(), v, n);
});
test("tema oscuro fija fondo, tarjeta, borde, texto, secundario y lateral", () => {
  const esperado = {
    fondo: "#0A0F1C", tarjeta: "#141C2E", borde: "#2B374D", texto: "#F1F5F9", secundario: "#94A3B8", lateral: "#020617",
  };
  for (const [n, v] of Object.entries(esperado)) assert.equal(OSCURO[n]?.toUpperCase(), v, n);
});
test("contraste conocido: negro sobre blanco es 21", () => {
  assert.equal(Math.round(contraste("#000000", "#FFFFFF")), 21);
  assert.equal(contraste("#FFFFFF", "#FFFFFF"), 1);
});

for (const [tema, C] of Object.entries(TEMAS)) {
  test(`${tema}: todo color de texto cumple 4.5 sobre fondo y tarjeta`, () => {
    const nombres = ["texto", "secundario", "acento", "critico-texto", "atencion-texto", "normal-texto", "sin-datos"];
    for (const nombre of nombres) {
      for (const sup of ["fondo", "tarjeta"]) {
        const c = contraste(C[nombre], C[sup]);
        assert.ok(c >= 4.5, `${nombre} sobre ${sup}: ${c.toFixed(2)}`);
      }
    }
  });
  test(`${tema}: pares de texto sobre su fondo de etiqueta o lateral cumplen 4.5`, () => {
    const pares = [
      ["lateral-texto", "lateral"], ["critico-texto", "critico-fondo"], ["atencion-texto", "atencion-fondo"],
      ["normal-texto", "normal-fondo"], ["texto", "critico-fondo"], ["texto", "atencion-fondo"], ["texto", "normal-fondo"],
    ];
    for (const [t, f] of pares) {
      const c = contraste(C[t], C[f]);
      assert.ok(c >= 4.5, `${t} sobre ${f}: ${c.toFixed(2)}`);
    }
  });
  test(`${tema}: texto de gravedad cumple 4.5 sobre la tarjeta y sobre su fondo`, () => {
    for (const g of GRAVEDADES) {
      const sobreTarjeta = contraste(C[`${g}-texto`], C.tarjeta);
      assert.ok(sobreTarjeta >= 4.5, `${g}-texto sobre tarjeta: ${sobreTarjeta.toFixed(2)}`);
      const sobreFondo = contraste(C[`${g}-texto`], C[`${g}-fondo`]);
      assert.ok(sobreFondo >= 4.5, `${g}-texto sobre ${g}-fondo: ${sobreFondo.toFixed(2)}`);
    }
  });
  test(`${tema}: colores de relleno, borde e ícono (críticos, estado, métricas) cumplen 3:1 sobre tarjeta`, () => {
    for (const n of ["critico", "atencion", "normal", "acento", "m-clientes", "m-cpu", "m-trafico", "m-canal", "m-retrans", "m-senal", ...GRAVEDADES]) {
      const c = contraste(C[n], C.tarjeta);
      assert.ok(c >= 3, `${n} sobre tarjeta: ${c.toFixed(2)}`);
    }
  });
  test(`${tema}: los 8 colores de alarma de Comparar cumplen 3:1 sobre la tarjeta y son todos distintos`, () => {
    const nombres = Array.from({ length: 8 }, (_, i) => `alarma-${i + 1}`);
    for (const n of nombres) {
      const c = contraste(C[n], C.tarjeta);
      assert.ok(c >= 3, `${n} sobre tarjeta: ${c?.toFixed?.(2)}`);
    }
    assert.equal(new Set(nombres.map((n) => C[n].toUpperCase())).size, 8);
  });
}

test("claro: texto blanco sobre el acento (botón Entrar) y sobre el lateral cumple 4.5", () => {
  assert.ok(contraste("#FFFFFF", CLARO.acento) >= 4.5);
  assert.ok(contraste("#FFFFFF", CLARO.lateral) >= 4.5);
});
test("oscuro: texto blanco sobre el lateral cumple 4.5 y el texto de fondo sobre el acento también", () => {
  assert.ok(contraste("#FFFFFF", OSCURO.lateral) >= 4.5);
  // En oscuro el acento es claro (para leerse como texto): el botón lleva texto oscuro encima.
  assert.ok(contraste(OSCURO.fondo, OSCURO.acento) >= 4.5);
});
test("sobre-acento (texto de los botones de acento) cumple 4.5 sobre el acento en ambos temas", () => {
  for (const [tema, C] of Object.entries(TEMAS)) {
    assert.match(C["sobre-acento"] ?? "", /^#[0-9A-Fa-f]{6}$/, `${tema}: sobre-acento`);
    const c = contraste(C["sobre-acento"], C.acento);
    assert.ok(c >= 4.5, `${tema}: sobre-acento sobre acento: ${c.toFixed(2)}`);
  }
});
test("index.css pone color-scheme: dark en el tema oscuro, después del :root claro (si no, el claro gana por orden)", () => {
  const base = readFileSync(new URL("../index.css", import.meta.url), "utf8");
  const iClaro = base.search(/:root\s*\{[^}]*color-scheme:\s*light/);
  const iOscuro = base.search(/\[data-tema="oscuro"\]\s*\{[^}]*color-scheme:\s*dark/);
  assert.ok(iClaro >= 0, "falta color-scheme: light en :root");
  assert.ok(iOscuro > iClaro, "falta [data-tema=oscuro] { color-scheme: dark } después de :root");
});

test("mapa de calor: el número se lee (4.5) sobre los tres tonos en ambos temas", () => {
  const base = readFileSync(new URL("../index.css", import.meta.url), "utf8");
  const partes = [...base.matchAll(/\.calor-\d \{ background-color: color-mix\(in srgb, var\(--color-m-clientes\) (\d+)%/g)].map((m) => Number(m[1]) / 100);
  assert.equal(partes.length, 3);
  const canales = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  for (const [tema, C] of Object.entries(TEMAS)) {
    for (const p of partes) {
      const [a, b] = [canales(C["m-clientes"]), canales(C.tarjeta)];
      const mezcla = `#${a.map((x, i) => Math.round(x * p + b[i] * (1 - p)).toString(16).padStart(2, "0")).join("")}`;
      const c = contraste(C.texto, mezcla);
      assert.ok(c >= 4.5, `${tema}: texto sobre calor ${p}: ${c.toFixed(2)}`);
    }
  }
});

test("tema.css usa @theme static: sin eso el build pierde los colores 2 a 8 de Comparar en el tema claro", () => {
  assert.match(css, /^@theme static \{/m);
});
