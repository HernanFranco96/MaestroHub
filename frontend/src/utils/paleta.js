// Buscador rápido (Ctrl+K): pantallas, torres y AP que coinciden con el texto. Puro: sin red ni navegador.
import { urlDeEstadoAps } from "./aps.js";

export const TOPE_TORRES = 5;
export const TOPE_APS = 8;

// Sin mayúsculas ni tildes. En la MAC tampoco cuentan los separadores.
const norm = (v) => (typeof v === "string" ? v.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase() : "");
const sinSeparadores = (v) => norm(v).replace(/[:.-]/g, "");
const colador = new Intl.Collator("es", { numeric: true, sensitivity: "base" });

// -> [{ clave, grupo, texto, detalle, a }]. Sin texto, solo las pantallas. Cada palabra tiene que aparecer.
export function resultadosPaleta(texto, { aps = [], paginas = [] } = {}) {
  const palabras = norm(texto).split(/\s+/).filter(Boolean);
  const coincide = (...campos) => {
    const pajar = campos.map(norm).join("\n");
    return palabras.every((p) => pajar.includes(p));
  };
  const deP = paginas.filter((p) => coincide(p.texto)).map((p) => ({ clave: `p:${p.a}`, grupo: "Pantallas", texto: p.texto, detalle: null, a: p.a }));
  if (!palabras.length) return deP;

  const lista = Array.isArray(aps) ? aps : [];
  const porTorre = new Map();
  for (const a of lista) if (a.torre) porTorre.set(a.torre, (porTorre.get(a.torre) ?? 0) + 1);
  const torres = [...porTorre].filter(([t]) => coincide(t)).sort((x, y) => colador.compare(x[0], y[0])).slice(0, TOPE_TORRES)
    .map(([t, n]) => ({ clave: `t:${t}`, grupo: "Torres", texto: t, detalle: `${n} AP`, a: `/aps?${urlDeEstadoAps({ torre: t })}` }));

  const mac = palabras.length === 1 ? sinSeparadores(texto).trim() : "";
  const deAps = lista
    .filter((a) => coincide(a.nombre, a.mac, a.ip) || (mac.length >= 4 && sinSeparadores(a.mac).includes(mac)))
    .sort((x, y) => colador.compare(x.nombre ?? x.mac, y.nombre ?? y.mac)).slice(0, TOPE_APS)
    .map((a) => ({ clave: `a:${a.mac}`, grupo: "AP", texto: a.nombre || a.mac, detalle: [a.torre, a.ip].filter(Boolean).join(" · ") || null, a: `/ap/${encodeURIComponent(a.mac)}` }));
  return [...deP, ...torres, ...deAps];
}

// Flechas: da la vuelta en los extremos. Sin resultados queda en 0.
export const moverActivo = (actual, paso, total) => (total > 0 ? (actual + paso + total) % total : 0);
