// Lista de AP: búsqueda por texto. Sin reloj, base ni red.
import { motivoFrecuente } from "./pedido.js";

export const MAX_FILAS_APS = 200;

const norm = (v) => (typeof v === "string" ? v.toLowerCase() : "");

// Cada palabra del texto tiene que aparecer en el nombre, la MAC, la IP, la torre, la red o el modelo.
export function filtrarAps(lista, texto) {
  const palabras = norm(texto).split(/\s+/).filter(Boolean);
  if (!Array.isArray(lista)) return [];
  if (!palabras.length) return lista;
  return lista.filter((a) => {
    const pajar = [a.nombre, a.mac, a.ip, a.torre, a.red, a.modelo].map(norm).join("\n");
    return palabras.every((p) => pajar.includes(p));
  });
}

// ---- Vista operativa de APs (bloque 4): filtros y orden sobre los campos de /api/aps ----
const RANGO_ESTADO = { alarma: 0, sin_contacto: 1, en_linea: 2, sin_datos: 3 };
const colador = new Intl.Collator("es", { numeric: true, sensitivity: "base" });
const nombreAp = (a) => (typeof a.nombre === "string" && a.nombre !== "" ? a.nombre : null);
const esNum = (v) => typeof v === "number" && Number.isFinite(v);

// Texto: cada palabra en nombre, MAC o IP. Red, torre y estado: coincidencia exacta; vacío = sin filtro.
export function filtrarApsNoc(aps, { q = "", red = "", torre = "", estado = "" } = {}) {
  if (!Array.isArray(aps)) return [];
  const palabras = norm(q).split(/\s+/).filter(Boolean);
  return aps.filter((a) => {
    if (red && a.red !== red) return false;
    if (torre && a.torre !== torre) return false;
    if (estado && a.estado !== estado) return false;
    if (!palabras.length) return true;
    const pajar = [a.nombre, a.mac, a.ip].map(norm).join("\n");
    return palabras.every((p) => pajar.includes(p));
  });
}

// Compara dos valores de una columna; los vacíos van siempre al final, sea cual sea el sentido.
function comparar(a, b, columna, signo) {
  if (columna === "estado") return signo * ((RANGO_ESTADO[a.estado] ?? 9) - (RANGO_ESTADO[b.estado] ?? 9));
  const va = columna === "nombre" ? nombreAp(a) : a[columna];
  const vb = columna === "nombre" ? nombreAp(b) : b[columna];
  const ea = va == null || va === "";
  const eb = vb == null || vb === "";
  if (ea || eb) return ea === eb ? 0 : ea ? 1 : -1;
  if (esNum(va) && esNum(vb)) return signo * (va - vb);
  return signo * colador.compare(String(va), String(vb));
}

// Sin columna: con alarma activa, después sin contacto, y el resto por nombre. No muta la entrada.
export function ordenarApsNoc(aps, { columna = null, sentido = "asc" } = {}) {
  if (!Array.isArray(aps)) return [];
  const porNombre = (a, b) => comparar(a, b, "nombre", 1) || colador.compare(String(a.mac ?? ""), String(b.mac ?? ""));
  if (!columna) {
    const grupo = (a) => (a.estado === "alarma" ? 0 : a.estado === "sin_contacto" ? 1 : 2);
    return [...aps].sort((a, b) => grupo(a) - grupo(b) || porNombre(a, b));
  }
  const signo = sentido === "desc" ? -1 : 1;
  return [...aps].sort((a, b) => comparar(a, b, columna, signo) || porNombre(a, b));
}

// ---- Estado de la pantalla APs en la URL, paginado y cabecera de la ficha (Task 5) ----
export const ESTADOS_AP = [
  { clave: "alarma", texto: "Con alarma" },
  { clave: "sin_contacto", texto: "Sin contacto" },
  { clave: "en_linea", texto: "En línea" },
  { clave: "sin_datos", texto: "Sin datos" },
];
// Cuántos AP hay en cada estado (lo desconocido cuenta como sin datos, igual que se muestra).
export function contarPorEstado(aps) {
  const n = Object.fromEntries(ESTADOS_AP.map((e) => [e.clave, 0]));
  for (const a of Array.isArray(aps) ? aps : []) n[a.estado in n ? a.estado : "sin_datos"] += 1;
  return n;
}
// Columnas de la tabla de APs: una sola definición (clave, encabezado y si es numérica) para la URL, el orden y la página.
export const COLUMNAS_APS = [
  { clave: "nombre", texto: "AP" },
  { clave: "estado", texto: "Estado" },
  { clave: "clientes", texto: "Clientes", num: true },
  { clave: "alarmas7d", texto: "Alarmas 7 d", num: true },
  { clave: "torre", texto: "Torre" },
  { clave: "red", texto: "Red" },
  { clave: "modelo", texto: "Modelo" },
  { clave: "firmware", texto: "Firmware" },
  { clave: "ip", texto: "IP" },
];
export const FILAS_POR_PAGINA = 100;
const CLAVES_ESTADO = new Set(ESTADOS_AP.map((e) => e.clave));
const CLAVES_COLUMNA = new Set(COLUMNAS_APS.map((c) => c.clave));
// Cantidades: lo primero que se quiere ver es el AP con más.
const DESC_PRIMERO = new Set(["clientes", "alarmas7d"]);

// URL → { q, red, torre, estado, columna, sentido, pagina }. Lo desconocido cae en el valor por defecto.
export function estadoApsDeUrl(search) {
  const p = new URLSearchParams(search);
  const columna = CLAVES_COLUMNA.has(p.get("orden")) ? p.get("orden") : null;
  const pagina = Number(p.get("pagina"));
  return {
    q: p.get("q") ?? "",
    red: p.get("red") ?? "",
    torre: p.get("torre") ?? "",
    estado: CLAVES_ESTADO.has(p.get("estado")) ? p.get("estado") : "",
    columna,
    sentido: columna && p.get("sentido") === "desc" ? "desc" : "asc",
    pagina: Number.isInteger(pagina) && pagina >= 1 ? pagina : 1,
  };
}

// Estado → query (sin «?»). Lo que vale por defecto no se escribe.
export function urlDeEstadoAps({ q, red, torre, estado, columna, sentido, pagina }) {
  const u = new URLSearchParams();
  if (q) u.set("q", q);
  if (red) u.set("red", red);
  if (torre) u.set("torre", torre);
  if (estado) u.set("estado", estado);
  if (columna) {
    u.set("orden", columna);
    if (sentido === "desc") u.set("sentido", "desc");
  }
  if (pagina > 1) u.set("pagina", String(pagina));
  return u.toString();
}

// Clic en un encabezado: la misma columna invierte el sentido; otra arranca en su sentido natural.
export function ordenSiguiente({ columna, sentido }, nueva) {
  if (columna === nueva) return { columna, sentido: sentido === "desc" ? "asc" : "desc" };
  return { columna: nueva, sentido: DESC_PRIMERO.has(nueva) ? "desc" : "asc" };
}

export const sortAria = ({ columna, sentido }, col) => (columna !== col ? "none" : sentido === "desc" ? "descending" : "ascending");

// Página pedida acotada a las que hay: { filas, pagina, paginas, desde, hasta, total } (desde/hasta 1-based, 0 si vacía).
export function paginarAps(lista, pagina, tam = FILAS_POR_PAGINA) {
  const l = Array.isArray(lista) ? lista : [];
  const paginas = Math.max(1, Math.ceil(l.length / tam));
  const p = Math.min(Math.max(1, Number.isInteger(pagina) ? pagina : 1), paginas);
  const filas = l.slice((p - 1) * tam, p * tam);
  const desde = filas.length ? (p - 1) * tam + 1 : 0;
  return { filas, pagina: p, paginas, desde, hasta: desde ? desde + filas.length - 1 : 0, total: l.length };
}

// Valores distintos de un campo para un selector; con `red` solo los de esa red (las torres de la red elegida).
export function opcionesFiltro(aps, campo, { red = "" } = {}) {
  const l = (Array.isArray(aps) ? aps : []).filter((a) => !red || a.red === red);
  return [...new Set(l.map((a) => a[campo]).filter((v) => typeof v === "string" && v !== ""))].sort(colador.compare);
}

// Cabecera de la ficha a partir de las alarmas agrupadas del AP (últimos 7 días). Las prolongadas no cuentan, como en
// los reportes. El estado no sale de acá: una alarma activa puede haber empezado antes (ver estadoCabeceraAp).
export function resumenCabeceraAp(alarmas) {
  const al = (Array.isArray(alarmas) ? alarmas : []).filter((a) => a && a.prolongado !== true);
  const ultima = al.reduce((m, a) => (Number.isFinite(a.inicioTs) && (!m || a.inicioTs > m.inicioTs) ? a : m), null);
  return {
    alarmas: al.length,
    motivo: motivoFrecuente(al),
    ultima: ultima ? { id: ultima.id, inicioTs: ultima.inicioTs } : null,
  };
}

// Estado y clientes de la cabecera de la ficha: la misma fila de /api/aps que muestra la lista APs (una sola fuente y la
// misma precedencia alarma > sin_contacto > en_linea > sin_datos). Si el AP no está ahí (todavía cargando, error o lista
// negra), se usa la última muestra de la ficha (`local` = estadoActual de utils/ap.js); sin alarma, porque no se sabe.
export function estadoCabeceraAp({ aps, mac, local, clientesLocal = null }) {
  const m = String(mac ?? "").toUpperCase();
  const fila = (Array.isArray(aps) ? aps : []).find((a) => String(a?.mac ?? "").toUpperCase() === m);
  if (fila) {
    const estado = fila.alarmaActiva === true ? "alarma" : CLAVES_ESTADO.has(fila.estado) ? fila.estado : "sin_datos";
    return { estado, clientes: esNum(fila.clientes) ? fila.clientes : null, fuente: "aps" };
  }
  const estado = local?.texto === "En línea" ? "en_linea" : local?.texto === "Sin contacto" ? "sin_contacto" : "sin_datos";
  return { estado, clientes: estado === "en_linea" && esNum(clientesLocal) ? clientesLocal : null, fuente: "local" };
}
