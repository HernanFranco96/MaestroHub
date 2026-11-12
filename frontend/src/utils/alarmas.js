// Funciones puras de la lista de alarmas: query de la URL y de la API, selección para comparar y textos del total.
// Sin reloj, base ni red.
export const POR_PAGINA = 50; // igual que el backend
export const MIN_COMPARAR = 2;
export const MAX_COMPARAR = 8;
// Orden de la API (rutas/alarmas.js).
export const CLAVES_FILTRO = ["desde", "hasta", "red", "torre", "mac", "clase", "causa", "estado"];
const CLAVES = [...CLAVES_FILTRO, "pagina"];

const vacio = (v) => v === undefined || v === null || v === "";

// "?clave=valor&..." con solo las claves con valor, en el orden de la API; la página 1 no se escribe. "" si no hay ninguna.
export function queryAlarmas(filtros = {}) {
  const q = new URLSearchParams();
  for (const k of CLAVES) {
    const v = filtros[k];
    if (vacio(v) || (k === "pagina" && Number(v) === 1)) continue;
    q.set(k, String(v));
  }
  const s = q.toString();
  return s ? `?${s}` : "";
}

function dia(texto) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(texto ?? "");
  if (!m) return null;
  const [a, mes, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const f = new Date(a, mes - 1, d);
  return f.getFullYear() === a && f.getMonth() === mes - 1 && f.getDate() === d ? [a, mes, d] : null;
}

// Query para GET /api/alarmas: las fechas "AAAA-MM-DD" pasan a ms (hora local; desde = inicio del día, hasta = fin del día).
// Una fecha inválida se ignora.
export function queryApi(filtros = {}) {
  const f = { ...filtros, desde: "", hasta: "" };
  const d = dia(filtros.desde);
  const h = dia(filtros.hasta);
  if (d) f.desde = new Date(d[0], d[1] - 1, d[2]).getTime();
  if (h) f.hasta = new Date(h[0], h[1] - 1, h[2] + 1).getTime() - 1;
  return queryAlarmas(f);
}

export const filtrosActivos = (filtros = {}) => CLAVES_FILTRO.filter((k) => !vacio(filtros[k])).length;

// /comparar?ids=a,b: ids codificados, como máximo 8.
export function urlComparar(ids) {
  const lista = (ids ?? []).slice(0, MAX_COMPARAR);
  return lista.length ? `/comparar?ids=${lista.map(encodeURIComponent).join(",")}` : "/comparar";
}

// Por qué no se puede comparar con N elegidas; null si se puede.
export function motivoComparar(n) {
  if (n < MIN_COMPARAR) return `Elegí entre ${MIN_COMPARAR} y ${MAX_COMPARAR} alarmas para comparar.`;
  if (n > MAX_COMPARAR) return `Se comparan hasta ${MAX_COMPARAR} alarmas; quitá ${n - MAX_COMPARAR}.`;
  return null;
}

export const alternarId = (ids, id) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]);

export const paginasDe = (total) => (Number.isFinite(total) ? Math.max(1, Math.ceil(total / POR_PAGINA)) : null);

// Total con el conteo vencido (null): "Más de N" mientras haya otra página, y el número exacto en la última.
export function textoTotal(total, filas, pagina) {
  const n = Number.isFinite(total) ? total : (pagina - 1) * POR_PAGINA + filas;
  if (n === 0) return "Sin alarmas";
  const palabra = n === 1 ? "alarma" : "alarmas";
  return !Number.isFinite(total) && filas >= POR_PAGINA ? `Más de ${n} ${palabra}` : `${n} ${palabra}`;
}
