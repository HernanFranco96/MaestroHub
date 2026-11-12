// Funciones puras de la pantalla Ahora: filas de la grilla, texto de celdas, alarmas y acciones.
import { pedirEscritura } from "../hooks/useApi.js";
const BUCKET_MS = 300000; // columnas de 5 minutos
const GRAVEDAD_ESTADO = { normal: 0, sin_datos: 1, evento: 2, sin_contacto: 3 };
const comparar = (a, b) => String(a).localeCompare(String(b), "es");
const nombreDe = (f) => f.nombre ?? f.mac;

export function textoCelda(valor, estado) {
  if (estado === "sin_contacto") return { texto: "S/C", simbolo: "sin_contacto", etiqueta: "sin contacto" };
  if (estado === "sin_datos" || typeof valor !== "number" || !Number.isFinite(valor)) {
    return { texto: "—", simbolo: "sin_datos", etiqueta: "sin datos" };
  }
  if (estado === "evento") return { texto: `${valor}!`, simbolo: "evento", etiqueta: `${valor} clientes, con evento` };
  return { texto: String(valor), simbolo: "normal", etiqueta: `${valor} clientes` };
}

// La gravedad del servidor llega con la foto y no se actualiza en vivo: un AP que cae después de cargar tiene
// gravedad 0 pero su último estado ya lo dice. Se toma lo peor de las dos.
export function gravedadEfectiva(f) {
  if (f.excluido === true) return 0; // excluido: se ve, pero no cuenta como problema
  const ultimo = f.estados?.[f.estados.length - 1];
  const delUltimo = ultimo === "sin_contacto" ? 3 : ultimo === "evento" ? 2 : 0;
  return Math.max(f.gravedad ?? 0, delUltimo);
}

export function filtrarYOrdenar(filas, { torre = "", red = "", verTodos = false } = {}) {
  return (filas ?? [])
    .filter((f) => (verTodos || gravedadEfectiva(f) > 0) && (!torre || f.torre === torre) && (!red || f.red === red))
    .sort((a, b) => gravedadEfectiva(b) - gravedadEfectiva(a) || comparar(nombreDe(a), nombreDe(b)));
}

export function opcionesFiltro(filas) {
  const unicos = (campo) => [...new Set((filas ?? []).map((f) => f[campo]).filter((v) => v != null && v !== ""))].sort(comparar);
  return { torres: unicos("torre"), redes: unicos("red") };
}

export function horaCorta(ts) {
  const d = new Date(ts);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

const celda = (ts, valor, estado) => {
  const c = textoCelda(valor, estado);
  return { ts, ...c, titulo: `${horaCorta(ts)}: ${c.etiqueta}` };
};

// Una fila lista para dibujar: celdas de 5 min (mínimo de clientes y peor estado de cada tramo, alineados al
// reloj) y el último paso aparte. Sin vigencia todo es "sin datos": nunca se presentan valores viejos como actuales.
export function filaVista(fila, pasos, vigente) {
  const largo = pasos.length;
  const valorEn = (i) => (vigente ? fila.valores?.[i] ?? null : null);
  const estadoEn = (i) => (vigente ? fila.estados?.[i] ?? "sin_datos" : "sin_datos");
  const tramos = new Map();
  for (let i = 0; i < largo; i++) {
    const inicio = Math.floor(pasos[i] / BUCKET_MS) * BUCKET_MS;
    const valor = valorEn(i);
    const estado = estadoEn(i);
    const t = tramos.get(inicio) ?? { valor: null, estado: "normal" };
    if (typeof valor === "number" && Number.isFinite(valor)) t.valor = t.valor === null ? valor : Math.min(t.valor, valor);
    if ((GRAVEDAD_ESTADO[estado] ?? 1) >= GRAVEDAD_ESTADO[t.estado]) t.estado = estado;
    tramos.set(inicio, t);
  }
  // Un hueco dentro del tramo no esconde los valores que sí hay: sin_datos solo si no hay ninguno.
  const celdas = [...tramos].map(([ts, t]) => celda(ts, t.valor, t.estado === "sin_datos" && t.valor !== null ? "normal" : t.estado));
  const ultimo = largo ? celda(pasos[largo - 1], valorEn(largo - 1), estadoEn(largo - 1)) : celda(0, null, "sin_datos");
  return { mac: fila.mac, nombre: fila.nombre ?? null, torre: fila.torre ?? null, red: fila.red ?? null, gravedad: gravedadEfectiva(fila), celdas, ultimo, ...(fila.excluido === true ? { excluido: true } : {}) };
}

const mismaCelda = (a, b) => a.ts === b.ts && a.texto === b.texto && a.simbolo === b.simbolo;
function mismaFila(a, b) {
  if (a.mac !== b.mac || a.nombre !== b.nombre || a.torre !== b.torre || a.red !== b.red || a.gravedad !== b.gravedad || a.excluido !== b.excluido) return false;
  if (a.celdas.length !== b.celdas.length || !mismaCelda(a.ultimo, b.ultimo)) return false;
  return a.celdas.every((c, i) => mismaCelda(c, b.celdas[i]));
}

// Devuelve el mismo objeto de la ronda anterior cuando la fila no cambió, para que React.memo la omita.
export function estabilizarFilas(previas, nuevas) {
  return nuevas.map((n) => {
    const p = previas.get(n.mac);
    return p && mismaFila(p, n) ? p : n;
  });
}

const porInicioDesc = (a, b) => b.inicioTs - a.inicioTs;
export const esEvento = (a) => a.alcance === "ap" && !Array.isArray(a.eventoIds);

export function agruparAlarmas(alarmas) {
  const lista = Array.isArray(alarmas) ? alarmas : [];
  return {
    incidentes: lista.filter((a) => !esEvento(a)).sort(porInicioDesc),
    eventos: lista.filter(esEvento).sort(porInicioDesc),
  };
}

export const rutaAlarma = (a) => `/${esEvento(a) ? "eventos" : "incidentes"}/${encodeURIComponent(a.id)}`;
// Dónde se ve la alarma: una alarma guardada tiene el mismo id que su evento; el incidente tiene su propia pantalla.
export const enlaceAlarma = (a) => (esEvento(a) ? `/alarmas/${encodeURIComponent(a.id)}` : `/incidentes/${encodeURIComponent(a.id)}`);
export const rutaReconocer = (a) => `/api${rutaAlarma(a)}/reconocer`;

// POST de reconocer. Nunca lanza: devuelve { ok, mensaje } para mostrarlo junto al botón.
export async function reconocer(alarma, pedir = pedirEscritura) {
  let res;
  try {
    res = await pedir(rutaReconocer(alarma), { method: "POST", headers: { Accept: "application/json" } });
  } catch {
    return { ok: false, mensaje: "No se pudo conectar con el servidor" };
  }
  if (res.ok) return { ok: true, mensaje: null };
  if (res.status === 409) return { ok: false, mensaje: "Ya estaba cerrada, no se puede reconocer" };
  if (res.status === 404) return { ok: false, mensaje: "La alarma ya no existe" };
  return { ok: false, mensaje: `El servidor respondió con error ${res.status}` };
}

const SIN_MUESTRAS = "No se están tomando muestras.";
const TEXTO_ERROR = {
  certificado: `El certificado de cnMaestro no coincide. ${SIN_MUESTRAS}`,
  login: `cnMaestro rechazó el inicio de sesión. ${SIN_MUESTRAS}`,
  http: `cnMaestro respondió con error. ${SIN_MUESTRAS}`,
  timeout: `cnMaestro no respondió a tiempo. ${SIN_MUESTRAS}`,
  formato: `cnMaestro devolvió datos ilegibles. ${SIN_MUESTRAS}`,
  lista_corta: `cnMaestro devolvió muy pocos AP. ${SIN_MUESTRAS}`,
};

// Aviso de ceguera: la ronda lo marca, o el colector tiene un error posterior a la última muestra buena
// (un error anterior ya se superó). Devuelve null o { tipo, texto }.
// El tipo que trae la ronda (evento del socket o foto) manda; salud solo completa.
export function avisoCeguera(ronda, salud) {
  const err = salud?.ultimoError;
  const vigente = err && (typeof err.ts !== "number" || typeof ronda?.ultimaTs !== "number" || err.ts >= ronda.ultimaTs);
  if (ronda?.errorTipo || vigente) {
    const tipo = ronda?.errorTipo ?? err.tipo ?? null;
    return { tipo, texto: TEXTO_ERROR[tipo] ?? `cnMaestro no está disponible. ${SIN_MUESTRAS}` };
  }
  if (ronda?.ceguera === true) return { tipo: null, texto: `cnMaestro devolvió muy pocos AP. ${SIN_MUESTRAS}` };
  return null;
}

const TARJETAS = [
  ["aps", "AP conocidos"],
  ["apsEnLinea", "AP en línea"],
  ["apsSinContacto", "AP sin contacto"],
  ["clientes", "Clientes en línea"],
];
export function resumenVista(resumen, vigente) {
  return TARJETAS.map(([clave, etiqueta]) => ({
    clave, etiqueta,
    valor: vigente && typeof resumen?.[clave] === "number" ? String(resumen[clave]) : "sin datos",
  }));
}
