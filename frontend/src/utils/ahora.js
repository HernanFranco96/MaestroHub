// Funciones puras de la pantalla Ahora: filas de la grilla, texto de celdas, alarmas y acciones.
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

// Intensidad del mapa de calor: cuánto falta para el máximo de la hora de ese mismo AP. 0 = nada que marcar, 1 = desde 10 %,
// 2 = desde 25 %, 3 = desde 50 %. Con menos de 3 clientes de diferencia no se marca: en un AP chico sería puro ruido.
const MIN_DIFERENCIA = 3;
export function nivelCaida(valor, maximo) {
  const falta = maximo - valor;
  if (!(maximo > 0) || !(falta >= MIN_DIFERENCIA)) return { nivel: 0, pct: 0 };
  const pct = Math.round((falta / maximo) * 100);
  return { nivel: pct >= 50 ? 3 : pct >= 25 ? 2 : pct >= 10 ? 1 : 0, pct };
}
const conCalor = (c, valor, maximo) => {
  if (c.simbolo !== "normal") return { ...c, nivel: 0 };
  const { nivel, pct } = nivelCaida(valor, maximo);
  return { ...c, nivel, titulo: nivel ? `${c.titulo}, ${pct} % menos que el máximo de la hora` : c.titulo };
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
  // El máximo sale de los tramos (que ya son mínimos de 5 min): un pico de una sola muestra no infla la caída.
  const maximo = Math.max(0, ...[...tramos.values()].map((t) => t.valor ?? 0));
  const celdas = [...tramos].map(([ts, t]) => conCalor(celda(ts, t.valor, t.estado === "sin_datos" && t.valor !== null ? "normal" : t.estado), t.valor, maximo));
  const ultimo = largo ? conCalor(celda(pasos[largo - 1], valorEn(largo - 1), estadoEn(largo - 1)), valorEn(largo - 1), maximo) : { ...celda(0, null, "sin_datos"), nivel: 0 };
  return { mac: fila.mac, nombre: fila.nombre ?? null, torre: fila.torre ?? null, red: fila.red ?? null, gravedad: gravedadEfectiva(fila), celdas, ultimo };
}

const mismaCelda = (a, b) => a.ts === b.ts && a.titulo === b.titulo && a.simbolo === b.simbolo && a.nivel === b.nivel;
function mismaFila(a, b) {
  if (a.mac !== b.mac || a.nombre !== b.nombre || a.torre !== b.torre || a.red !== b.red || a.gravedad !== b.gravedad) return false;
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
