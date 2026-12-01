// Texto plano del pedido de revisión a campo (RF 4). Funciones puras: `origen` (location.origin) y el período entran por
// parámetro. Las fechas van en hora de Buenos Aires («dd/mm hh:mm»), no en la del navegador.
import { etiquetaCausa } from "./alarma.js";
import { ETIQUETA_GRAVEDAD } from "./alarmasNoc.js";

export const MAX_AP_TORRE = 20;
export const MAX_ULTIMAS = 5;
// Desempate del motivo más frecuente: la precedencia de la tabla de motivos del backend.
const PRECEDENCIA = ["sin_respuesta", "reinicio", "canal", "dfs", "gps", "interferencia", "firmware", "sin_motivo"];

const esNum = (v) => typeof v === "number" && Number.isFinite(v);
// Fecha y hora del NOC (Argentina, UTC-3 todo el año), no las del navegador de quien arma el pedido.
const ZONA = "America/Argentina/Buenos_Aires";
const formato = new Intl.DateTimeFormat("en-GB", { timeZone: ZONA, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const partes = (ts) => Object.fromEntries(formato.formatToParts(new Date(ts)).map((p) => [p.type, p.value]));
const dm = (ts) => { const p = partes(ts); return `${p.day}/${p.month}`; };
const dmhm = (ts) => { const p = partes(ts); return `${p.day}/${p.month} ${p.hour}:${p.minute}`; };
const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;
const lista = (v) => (Array.isArray(v) ? v : []);

const porInicioDesc = (alarmas) => [...lista(alarmas)].sort((a, b) => (b.inicioTs ?? 0) - (a.inicioTs ?? 0));

// Clientes perdidos de un AP en una alarma: antes − (min ?? ahora); sin dato no suma.
const perdidoAp = (ap) => {
  const fin = esNum(ap?.min) ? ap.min : ap?.ahora;
  return esNum(ap?.antes) && esNum(fin) ? Math.max(0, ap.antes - fin) : 0;
};

// En alarmas de torre el backend antepone «N de M AP: » al texto; se quita (se agrupa por clave).
// Moda de `motivo.clave` ({ clave, texto, n } o null); empate por la precedencia de la tabla de motivos.
export function motivoFrecuente(alarmas) {
  const cuenta = new Map();
  for (const a of lista(alarmas)) {
    const clave = a.motivo?.clave;
    if (!clave) continue;
    const c = cuenta.get(clave) ?? { n: 0, texto: (a.motivo.texto || clave).replace(/^\d+ de \d+ AP: /, "") };
    c.n += 1;
    cuenta.set(clave, c);
  }
  const rango = (k) => { const i = PRECEDENCIA.indexOf(k); return i < 0 ? 99 : i; };
  const [clave, c] = [...cuenta].sort((x, y) => y[1].n - x[1].n || rango(x[0]) - rango(y[0]))[0] ?? [];
  return clave ? { clave, texto: c.texto, n: c.n } : null;
}

function motivoMasFrecuente(alarmas) {
  const m = motivoFrecuente(alarmas);
  return m ? `Motivo probable más frecuente: ${m.texto} (${m.n} de ${alarmas.length})` : null;
}

function clasificacion(alarmas) {
  if (!alarmas.length) return null;
  const cuenta = new Map();
  let sin = 0;
  for (const a of alarmas) {
    const et = a.causa ? etiquetaCausa(a.causa) ?? a.causa : null;
    if (et) cuenta.set(et, (cuenta.get(et) ?? 0) + 1); else sin += 1;
  }
  const partes = [...cuenta].sort((x, y) => y[1] - x[1]).map(([et, n]) => `${et} (${n})`);
  if (sin) partes.push(`sin clasificar (${sin})`);
  return `Clasificación del NOC: ${partes.join(", ")}`;
}

// «dd/mm hh:mm (antes → ahora, Gravedad)»; con `mac` toma los clientes de ese AP, y si no, los de la alarma.
function ultimas(alarmas, mac) {
  const filas = porInicioDesc(alarmas).slice(0, MAX_ULTIMAS).map((a) => {
    const ap = mac ? lista(a.aps).find((x) => x.mac === mac) : null;
    const antes = ap ? ap.antes : a.clientesAntes;
    const ahora = ap ? (esNum(ap.min) ? ap.min : ap.ahora) : (esNum(a.clientesMin) ? a.clientesMin : a.clientesAhora);
    const grav = ETIQUETA_GRAVEDAD[a.gravedad] ?? a.gravedad ?? "sin gravedad";
    return `${dmhm(a.inicioTs)} (${antes ?? "?"} → ${ahora ?? "?"}, ${grav})`;
  });
  return filas.length ? `Últimas: ${filas.join(" · ")}` : null;
}

const ymd = (ts) => { const p = partes(ts); return `${p.year}-${p.month}-${p.day}`; };
// La página de Alarmas toma las fechas como AAAA-MM-DD (hora de Buenos Aires): con ms las ignoraría y mostraría todo.
const enlace = (origen, filtro, { desde, hasta }) => `Ver en Vigía: ${origen}/alarmas?${filtro}&desde=${ymd(desde)}&hasta=${ymd(hasta)}`;
const lineaPeriodo = (periodo, n, clientes) => `Período: ${dm(periodo.desde)} – ${dm(periodo.hasta)} · ${plural(n, "alarma", "alarmas")} · ${clientes} clientes afectados en total`;
const dondeTexto = (torre, red) => [torre ? `torre ${torre}` : null, red ? `red ${red}` : null].filter(Boolean).join(", ");

export function textoPedidoAp({ ap, alarmas, periodo, origen }) {
  const al = porInicioDesc(alarmas);
  const nombre = ap.nombre || ap.mac;
  const donde = dondeTexto(ap.torre, ap.red);
  const ident = [ap.ip ? `IP ${ap.ip}` : null, ap.modelo || null, ap.firmware ? `firmware ${ap.firmware}` : null, `MAC ${ap.mac}`].filter(Boolean).join(" · ");
  const clientes = al.reduce((s, a) => s + lista(a.aps).filter((x) => x.mac === ap.mac).reduce((t, x) => t + perdidoAp(x), 0), 0);
  return [
    `Pedido de revisión — ${nombre}${donde ? ` (${donde})` : ""}`,
    ident,
    lineaPeriodo(periodo, al.length, clientes),
    motivoMasFrecuente(al),
    clasificacion(al),
    ultimas(al, ap.mac),
    enlace(origen, `mac=${encodeURIComponent(ap.mac)}`, periodo),
  ].filter(Boolean).join("\n");
}

export function textoPedidoTorre({ torre, aps, alarmas, periodo, origen }) {
  const al = porInicioDesc(alarmas);
  const red = al.find((a) => a.red)?.red ?? lista(aps).find((a) => a.red)?.red ?? null;
  const clientes = al.reduce((s, a) => s + (esNum(a.clientesPerdidos) ? a.clientesPerdidos : 0), 0);
  const cuentas = lista(aps).map((ap) => ({ ap, n: al.filter((a) => lista(a.macs).includes(ap.mac)).length }))
    .sort((x, y) => y.n - x.n || String(x.ap.nombre ?? x.ap.mac).localeCompare(String(y.ap.nombre ?? y.ap.mac), "es", { numeric: true }));
  const filas = cuentas.slice(0, MAX_AP_TORRE).map(({ ap, n }) => `- ${ap.nombre || ap.mac}${ap.ip ? ` · IP ${ap.ip}` : ""} · ${plural(n, "alarma", "alarmas")}`);
  const resto = cuentas.length - MAX_AP_TORRE;
  return [
    `Pedido de revisión — torre ${torre}${red ? ` (red ${red})` : ""}`,
    lineaPeriodo(periodo, al.length, clientes),
    motivoMasFrecuente(al),
    clasificacion(al),
    cuentas.length ? `AP afectados (${cuentas.length}):` : null,
    ...filas,
    resto > 0 ? `… y ${resto} más` : null,
    ultimas(al, null),
    enlace(origen, `torre=${encodeURIComponent(torre)}`, periodo),
  ].filter(Boolean).join("\n");
}
