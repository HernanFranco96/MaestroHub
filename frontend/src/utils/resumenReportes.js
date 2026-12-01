// Ayudas puras de la pestaña «Resumen» de Reportes: estado de la URL, rangos, enlaces a Alarmas, repartos y los datos de
// entrada del pedido a campo. Sin reloj ni red: `ahora` y `pedir` entran por parámetro.
import { rangoPeriodo } from "./periodo.js";
import { partesBA } from "./zonaBA.js";
import { fechaInput, fechasARango } from "./reportes.js";

export const PERIODOS = [
  { clave: "hoy", texto: "Hoy" },
  { clave: "7d", texto: "7 días" },
  { clave: "30d", texto: "30 días" },
  { clave: "personalizado", texto: "Personalizado" },
];
export const PERIODO_DEFECTO = "7d";
export const TOPE_VISIBLE = 15;
const CLAVES_PERIODO = new Set(PERIODOS.map((p) => p.clave));

// URL de la página → estado. `vista=avanzado` abre el análisis (también una `torre` sin vista: es un parámetro del análisis);
// un período desconocido cae en 7 días.
export function estadoDeUrl(search) {
  const p = new URLSearchParams(search);
  const periodo = CLAVES_PERIODO.has(p.get("periodo")) ? p.get("periodo") : PERIODO_DEFECTO;
  return {
    vista: p.get("vista") === "avanzado" || (!p.get("vista") && p.get("torre")) ? "avanzado" : "resumen",
    periodo,
    desde: periodo === "personalizado" ? p.get("desde") ?? "" : "",
    hasta: periodo === "personalizado" ? p.get("hasta") ?? "" : "",
    red: p.get("red") || "",
  };
}

// Estado → query de la página (sin «?»). Lo que vale por defecto no se escribe. `extra`: parámetros ajenos a conservar
// (por ejemplo `torre` del análisis avanzado).
export function urlDeEstado(estado, extra = {}) {
  const q = new URLSearchParams();
  if (estado.vista === "avanzado") q.set("vista", "avanzado");
  if (estado.periodo && estado.periodo !== PERIODO_DEFECTO) q.set("periodo", estado.periodo);
  if (estado.periodo === "personalizado") {
    if (estado.desde) q.set("desde", estado.desde);
    if (estado.hasta) q.set("hasta", estado.hasta);
  }
  if (estado.red) q.set("red", estado.red);
  for (const [k, v] of Object.entries(extra)) if (v) q.set(k, v);
  return q.toString();
}

// { desde, hasta } en ms (hora local, días completos) o { error }. Personalizado: máximo 90 días, como el análisis.
export function rangoDeEstado(estado, ahora) {
  if (estado.periodo === "personalizado") return fechasARango(estado.desde, estado.hasta);
  return rangoPeriodo(estado.periodo, ahora);
}

export function urlResumen({ desde, hasta, red }) {
  const q = new URLSearchParams({ desde: String(desde), hasta: String(hasta) });
  if (red) q.set("red", red);
  return `/api/reportes/resumen?${q}`;
}

// Alarmas filtradas: la página toma las fechas como AAAA-MM-DD (hora local).
export function enlaceAlarmas({ torre, mac, desde, hasta, red }) {
  const q = new URLSearchParams();
  if (mac) q.set("mac", mac); else if (torre) q.set("torre", torre);
  q.set("desde", fechaInput(desde));
  q.set("hasta", fechaInput(hasta));
  if (red) q.set("red", red);
  return `/alarmas?${q}`;
}

// Top N con «ver todas»: { filas, ocultas }.
export function filasVisibles(lista, todas, tope = TOPE_VISIBLE) {
  const l = Array.isArray(lista) ? lista : [];
  return todas ? { filas: l, ocultas: 0 } : { filas: l.slice(0, tope), ocultas: Math.max(0, l.length - tope) };
}

// Porcentaje entero de n sobre total («0» con total 0), para el ancho de una barra y el texto.
export const porcentaje = (n, total) => (total > 0 ? Math.round((n / total) * 100) : 0);

// Reparto con etiqueta, cantidad, % del total y ancho relativo al mayor (la barra más larga ocupa todo).
export function filasReparto(items, campo, etiqueta, total) {
  const l = Array.isArray(items) ? items : [];
  const max = Math.max(0, ...l.map((i) => i.n));
  return l.map((i) => ({ clave: i[campo], etiqueta: etiqueta(i[campo]) ?? String(i[campo]), n: i.n, pct: porcentaje(i.n, total), ancho: porcentaje(i.n, max) }));
}

// 24 barras: alto relativo a la hora con más alarmas; rótulo cada 3 h.
export function filasHoras(horas) {
  const h = Array.from({ length: 24 }, (_, i) => (Array.isArray(horas) && Number.isFinite(horas[i]) ? horas[i] : 0));
  const max = Math.max(0, ...h);
  return h.map((n, hora) => ({ hora, n, alto: porcentaje(n, max), rotulo: hora % 3 === 0 ? `${hora} h` : "" }));
}

// Lista de redes para el selector, sin repetir y ordenada.
export const redesDeAps = (aps) => [...new Set((Array.isArray(aps) ? aps : []).map((a) => a.red).filter(Boolean))]
  .sort((a, b) => a.localeCompare(b, "es"));

// URL de /api/alarmas agrupada para el pedido (misma red que el resumen, para que los números coincidan).
export function urlAlarmasPedido({ mac, torre, desde, hasta, red }, pagina = 1) {
  const q = new URLSearchParams({ agrupar: "1" });
  if (mac) q.set("mac", mac); else q.set("torre", torre);
  q.set("desde", String(desde));
  q.set("hasta", String(hasta));
  if (red) q.set("red", red);
  if (pagina > 1) q.set("pagina", String(pagina));
  return `/api/alarmas?${q}`;
}

export const MAX_PAGINAS_PEDIDO = 10;
const POR_PAGINA_API = 50;

// Todas las alarmas del filtro (la API pagina de a 50), hasta MAX_PAGINAS_PEDIDO. Las prolongadas no cuentan en los
// reportes, así que tampoco en el pedido.
// `tope`: true si se cortó en MAX_PAGINAS_PEDIDO páginas y quedaban más alarmas (el pedido está incompleto).
export async function cargarAlarmasPedidoConTope(filtro, pedir, signal) {
  const filas = [];
  let tope = true;
  for (let pagina = 1; pagina <= MAX_PAGINAS_PEDIDO; pagina++) {
    const r = await pedir(urlAlarmasPedido(filtro, pagina), signal);
    const lote = Array.isArray(r?.filas) ? r.filas : [];
    filas.push(...lote);
    const total = Number.isFinite(r?.total) ? r.total : null;
    if (lote.length < POR_PAGINA_API || (total !== null && filas.length >= total)) { tope = false; break; }
  }
  return { alarmas: filas.filter((a) => a.prolongado !== true), tope };
}

export const cargarAlarmasPedido = async (filtro, pedir, signal) => (await cargarAlarmasPedidoConTope(filtro, pedir, signal)).alarmas;

export const AVISO_TOPE_PEDIDO = `El período tiene más de ${MAX_PAGINAS_PEDIDO * POR_PAGINA_API} alarmas: el pedido incluye solo las ${MAX_PAGINAS_PEDIDO * POR_PAGINA_API} más recientes. Acotá el período para verlas todas.`;
export const AVISO_TRUNCADO = "El período tiene más de 5.000 alarmas: el resumen cuenta solo una parte. Acotá el período para ver todo.";
export const NOTA_PROLONGADAS = "Los reportes no cuentan las alarmas prolongadas, por eso pueden diferir de la pantalla Alarmas.";

// «dd/mm/aaaa» en hora de Buenos Aires (los períodos son días completos de allá, como en rangoPeriodo).
export const fechaConAnio = (ts) => { const { a, m, d } = partesBA(ts); return `${dos(d)}/${dos(m)}/${a}`; };

const clave = (mac) => String(mac ?? "").toUpperCase();
const lista = (v) => (Array.isArray(v) ? v : []);
// Las alarmas guardan la MAC como venga y el texto del pedido compara MACs exactas: todo se iguala a mayúsculas.
const normalizar = (alarmas) => lista(alarmas).map((a) => ({
  ...a, macs: lista(a.macs).map(clave), aps: lista(a.aps).map((x) => ({ ...x, mac: clave(x.mac) })),
}));

// Entrada de textoPedidoAp: identidad de /api/aps (ip, modelo, firmware, torre, red) y, si el AP no está ahí, lo que
// trae la fila del ranking.
export function entradaPedidoAp({ fila, aps, alarmas, periodo, origen }) {
  const id = lista(aps).find((a) => clave(a.mac) === clave(fila.mac));
  const ap = id ? { ...id, mac: clave(id.mac), nombre: id.nombre || fila.nombre } : { mac: clave(fila.mac), nombre: fila.nombre, torre: fila.torre ?? null };
  return { ap, alarmas: normalizar(alarmas), periodo, origen };
}

// Entrada de textoPedidoTorre: los AP de las alarmas de la torre con su identidad. Un AP que /api/aps no trae está en la
// lista negra (o ya no existe): no se lista.
export function entradaPedidoTorre({ torre, aps, alarmas, periodo, origen }) {
  const porMac = new Map(lista(aps).map((a) => [clave(a.mac), a]));
  const al = normalizar(alarmas);
  const macs = new Set(al.flatMap((a) => a.macs).filter((m) => porMac.has(m)));
  return { torre, aps: [...macs].map((m) => ({ ...porMac.get(m), mac: m })), alarmas: al, periodo, origen };
}

// «4.100» como el resto de la interfaz.
export const miles = (n) => (Number.isFinite(n) ? n : 0).toLocaleString("es-AR");

const dos = (n) => String(n).padStart(2, "0");
// «dd/mm hh:mm» en hora de Buenos Aires; sin dato, «sin dato».
export function fechaCorta(ts) {
  if (!Number.isFinite(ts) || ts <= 0) return "sin dato";
  const { m, d, h, mi } = partesBA(ts);
  return `${dos(d)}/${dos(m)} ${dos(h)}:${dos(mi)}`;
}

// Motivo más frecuente de una fila del ranking (el backend manda { clave, texto } o null).
export function textoMotivo(motivo) {
  if (!motivo || motivo.clave === "sin_motivo") return "sin motivo probable";
  return motivo.texto || motivo.clave;
}
