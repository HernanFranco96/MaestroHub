// Lista negra de Ajustes (config.excluidos): buscador de AP, agregar y quitar. Todo puro.
import { MAX_EXCLUIDOS } from "./ajustes.js";

const MAC_RE = /^[0-9A-F]{2}(:[0-9A-F]{2}){5}$/;
const comparar = (a, b) => a.localeCompare(b, "es");
const sinSeparadores = (t) => t.replace(/[\s:-]/g, "").toLowerCase();

// Una MAC escrita a mano: sin espacios, en mayúsculas y con ":" (acepta "-"). null si no es una MAC.
export function normalizarMac(texto) {
  if (typeof texto !== "string") return null;
  const mac = texto.trim().toUpperCase().replaceAll("-", ":");
  return MAC_RE.test(mac) ? mac : null;
}

// Lo que se puede buscar: los AP de /api/aps más los que ya están en la lista (que /api/aps ya no devuelve), con el
// nombre que dio GET /api/config si lo hay. [{ mac, nombre }] por nombre (o MAC).
export function opcionesListaNegra(aps, lista, nombres = {}) {
  const porMac = new Map();
  for (const a of aps ?? []) {
    if (typeof a?.mac !== "string") continue;
    const mac = a.mac.toUpperCase();
    porMac.set(mac, { mac, nombre: a.nombre ?? null });
  }
  for (const mac of lista ?? []) if (!porMac.has(mac)) porMac.set(mac, { mac, nombre: nombres?.[mac] ?? null });
  return [...porMac.values()].sort((a, b) => comparar(a.nombre ?? a.mac, b.nombre ?? b.mac));
}

// Resultados del buscador: por nombre o MAC (sin distinguir mayúsculas ni separadores), hasta `max`; los que ya están
// en la lista van marcados. Una MAC válida que no es de ningún AP conocido se ofrece primero, como escrita a mano.
export function resultadosBusqueda(opciones, lista, texto, max = 20) {
  const t = (texto ?? "").trim().toLowerCase();
  if (!t) return [];
  const sep = sinSeparadores(t);
  const enLista = new Set(lista);
  const salida = opciones
    .filter((o) => (o.nombre ?? "").toLowerCase().includes(t) || (sep && sinSeparadores(o.mac).includes(sep)))
    .slice(0, max)
    .map((o) => ({ ...o, enLista: enLista.has(o.mac) }));
  const mac = normalizarMac(texto);
  if (mac && !opciones.some((o) => o.mac === mac)) salida.unshift({ mac, nombre: null, enLista: enLista.has(mac), aMano: true });
  return salida;
}

// -> { lista, error }. Sin duplicados y con el mismo tope que el servidor.
export function agregarMac(lista, texto) {
  const mac = normalizarMac(texto);
  if (!mac) return { lista, error: "No es una MAC válida (formato AA:BB:CC:DD:EE:FF)." };
  if (lista.includes(mac)) return { lista, error: "Ese AP ya está en la lista negra." };
  if (lista.length >= MAX_EXCLUIDOS) return { lista, error: `Como máximo ${MAX_EXCLUIDOS} equipos.` };
  return { lista: [...lista, mac], error: null };
}

export const quitarMac = (lista, mac) => lista.filter((m) => m !== mac);

// Filas de la lista elegida: [{ mac, nombre }] en el orden de la lista; sin nombre conocido, null.
export function nombresLista(lista, opciones) {
  const nombre = new Map(opciones.map((o) => [o.mac, o.nombre]));
  return lista.map((mac) => ({ mac, nombre: nombre.get(mac) ?? null }));
}
