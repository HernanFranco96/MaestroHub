// Funciones puras de la página de una alarma guardada: series de la línea de tiempo, tabla de clientes, etiquetas de
// "qué cambió", texto de datos parciales y cuerpos de Reconocer / Guardar causa. Sin reloj, base ni red (la escritura
// recibe `pedir`). Nada aquí dice "causa" para una relación entre valores: solo coinciden.
import { pedirEscritura } from "../hooks/useApi.js";
import { eventosAMarcas, puntosSerie } from "./ap.js";
import { episodioConEvidencia, fechaLocal, filasEvidencia, nombreCampo, textoValor } from "./evento.js";
import { METRICAS_AP, resumenMetrica } from "./metricas.js";

const MIN = 60000;
const PERIODO_AP_MS = 30000;
const PERIODO_METRICAS_MS = 5 * MIN;
const PERIODO_RADIO_MS = 5 * MIN;
const MARGEN_INICIO_MS = 30000; // una ronda: el cambio de un cliente se ve en la ronda siguiente a su caída real
const MARGEN_PARCIAL_MS = 2 * MIN;
const MARGEN_FIN_MS = MIN; // una ronda y algo más después del fin del episodio
const VENTANA_REINICIO_MS = 5 * MIN; // filas de radio que se miran después del regreso del cliente

// Mismas claves y textos que backend/src/alarmas/causas.js.
export const CAUSAS = [
  { clave: "corte_luz", etiqueta: "Corte de luz" },
  { clave: "enlace", etiqueta: "Enlace / backhaul" },
  { clave: "radio_ap", etiqueta: "Radio / AP" },
  { clave: "reinicio_manual", etiqueta: "Reinicio manual" },
  { clave: "clientes", etiqueta: "Clientes" },
  { clave: "desconocida", etiqueta: "Desconocida" },
  { clave: "otra", etiqueta: "Otra" },
];
export const NOTA_MAX = 500;
export const etiquetaCausa = (clave) => CAUSAS.find((c) => c.clave === clave)?.etiqueta ?? null;

export const MOTIVOS = {
  DEV_PING_TIMEOUT: "Comunicación perdida",
  DEV_CFG_UPDATE: "Cambio de configuración",
  DEV_SW_REBOOT: "Reinicio del cliente",
};
export const textoMotivo = (codigo) => (typeof codigo === "string" && codigo !== "" ? MOTIVOS[codigo] ?? codigo : "sin dato");

const esNum = (v) => typeof v === "number" && Number.isFinite(v);
const pad = (n) => String(n).padStart(2, "0");
export const horaLocal = (ts) => (esNum(ts) ? `${pad(new Date(ts).getHours())}:${pad(new Date(ts).getMinutes())}` : "sin dato");
const minutos = (ms) => `a los ${Math.max(1, Math.round(ms / MIN))} min`;

function mediana(valores) {
  const v = valores.filter(esNum).sort((a, b) => a - b);
  if (!v.length) return null;
  const m = v.length >> 1;
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
}

// Ventana que se dibuja: la guardada, pero sin estirar el eje hasta un `hasta` futuro (alarma abierta) donde aún no hay datos.
export function rangoAlarma(alarma) {
  const inicio = alarma?.inicioTs;
  const ultimo = Math.max(...[alarma?.ap?.ts?.at(-1), alarma?.metricas?.ts?.at(-1), alarma?.finTs, inicio].filter(esNum));
  const desde = esNum(alarma?.desde) ? alarma.desde : inicio;
  const hasta = esNum(alarma?.hasta) ? Math.min(alarma.hasta, Math.max(ultimo, inicio + 5 * MIN)) : ultimo;
  return { desde, hasta };
}

// La franja de la alarma sobre los gráficos.
export const marcasDeAlarma = (alarma) => (esNum(alarma?.inicioTs)
  ? eventosAMarcas([{ id: alarma.id, inicioTs: alarma.inicioTs, finTs: alarma.finTs ?? null, clase: alarma.clase }], rangoAlarma(alarma))
  : []);

export const METRICA_SNR = {
  id: "snr", nombre: "SNR de clientes", unidad: "dB", color: "var(--color-m-senal)", decimales: 0, series: ["dlSNR", "ulSNR"], nombres: ["Bajada", "Subida"],
};

// Valores de un campo de radio de un cliente en cada instante de la grilla: el último guardado, solo mientras está en línea.
// La radio se guarda solo cuando algo cambia, por eso se arrastra el último valor.
function valoresCliente(grilla, cliente, campo, tope) {
  const radio = cliente?.radio?.ts ?? [];
  const cambios = cliente?.cambios ?? [];
  let r = -1;
  let c = -1;
  return grilla.map((t) => {
    while (r + 1 < radio.length && radio[r + 1] <= t) r++;
    while (c + 1 < cambios.length && cambios[c + 1][0] <= t) c++;
    const enLinea = c >= 0 && cambios[c][1] === true;
    if (!enLinea || r < 0 || t > tope) return null;
    const v = cliente.radio[campo]?.[r];
    return esNum(v) ? v : null;
  });
}

// Mediana de un campo de radio (dlSNR, dlRSSI...) de los clientes en línea en cada instante de la grilla del AP; null donde
// ningún cliente tiene dato (un hueco no es cero). La comparativa usa esta misma función para SNR y RSSI.
export function medianaClientes(alarma, campo) {
  const grilla = alarma?.ap?.ts ?? [];
  const tope = alarma?.rondasHasta ?? Infinity;
  const columnas = (alarma?.clientes ?? []).map((c) => valoresCliente(grilla, c, campo, tope));
  return grilla.map((_, i) => mediana(columnas.map((col) => col[i])));
}

// { clientes, metricas, snrMediana }.
// clientes: filas del gráfico grande (en línea y fuera de línea). metricas: [{ metrica, filas, actual, fuera }], el último es la
// SNR mediana de los clientes en línea. El valor "actual" es el de la última muestra hasta el inicio de la alarma (lo que había
// justo antes de caer) y "fuera" si ya estaba fuera de lo normal de ese AP en la ventana previa. snrMediana: filas con
// dlSNR y ulSNR medianos en cada instante de la serie del AP (null donde no hay clientes con dato: un hueco no es cero).
export function seriesAlarma(alarma) {
  const a = alarma ?? {};
  const inicio = a.inicioTs;
  const ap = a.ap ?? {};
  const grilla = ap.ts ?? [];
  const clientes = puntosSerie(grilla, { valores: ap.clientes, offline: ap.offline }, PERIODO_AP_MS);

  const columnasSnr = { dlSNR: medianaClientes(a, "dlSNR"), ulSNR: medianaClientes(a, "ulSNR") };
  const snrMediana = puntosSerie(grilla, columnasSnr, PERIODO_AP_MS);

  const met = a.metricas ?? {};
  const mts = met.ts ?? [];
  const hastaInicio = mts.filter((t) => t <= inicio).length;
  const antes = (serie) => (serie ?? []).slice(0, hastaInicio);
  const metricas = METRICAS_AP.map((m) => {
    const porClave = Object.fromEntries(m.series.map((c) => [c, met[c] ?? []]));
    const { texto, fuera } = resumenMetrica(m, Object.fromEntries(m.series.map((c) => [c, antes(porClave[c])])));
    return { metrica: m, filas: puntosSerie(mts, porClave, PERIODO_METRICAS_MS), actual: texto, fuera };
  });
  const gridAntes = grilla.filter((t) => t <= inicio).length;
  const snr = resumenMetrica(METRICA_SNR, { dlSNR: columnasSnr.dlSNR.slice(0, gridAntes), ulSNR: columnasSnr.ulSNR.slice(0, gridAntes) });
  const sinSnr = [...columnasSnr.dlSNR.slice(0, gridAntes), ...columnasSnr.ulSNR.slice(0, gridAntes)].every((v) => v === null);
  metricas.push({ metrica: METRICA_SNR, filas: snrMediana, actual: sinSnr ? "sin dato" : snr.texto, fuera: snr.fuera });
  return { clientes, metricas, snrMediana };
}

// Una fila por cliente que cayó en el episodio elegido (o en la alarma, sin episodio): su caída cae entre el inicio del episodio
// (menos una ronda) y su fin (más un margen); un cliente que se cae de nuevo mucho después de recuperarse no cuenta.
// Con detalle en la alarma: señal antes, motivo, si volvió y si volvió reiniciado (el arranque que se deduce de upTime en una
// fila poco después del regreso es posterior a la caída). Los clientes que solo figuran en la evidencia del evento entran con lo
// que esa evidencia dice. "volvió": "a los N min", "todavía no" (sigue abierto), "no" (cerrado sin regreso), "sin dato" (no se sabe).
export function filasClientes(alarma, evento, episodio = null) {
  const inicio = episodio?.inicioTs ?? alarma?.inicioTs ?? evento?.inicioTs;
  const fin = esNum(episodio?.finTs) ? episodio.finTs : episodio ? null : alarma?.finTs ?? null;
  const abierto = !esNum(fin);
  const tope = abierto ? Infinity : fin + MARGEN_FIN_MS;
  const filas = [];
  const vistos = new Set();
  for (const c of alarma?.clientes ?? []) {
    const cambios = c.cambios ?? [];
    const caida = cambios.find((x) => x[1] === false && esNum(inicio) && x[0] >= inicio - MARGEN_INICIO_MS && x[0] <= tope);
    if (!caida) continue;
    const vuelta = cambios.find((x) => x[0] > caida[0] && x[1] === true);
    const radio = c.radio ?? {};
    let i = -1;
    for (let k = 0; k < (radio.ts?.length ?? 0); k++) if (radio.ts[k] <= caida[0]) i = k;
    const valor = (campo) => (i >= 0 && esNum(radio[campo]?.[i]) ? radio[campo][i] : null);
    const reiniciado = Boolean(vuelta) && (radio.ts ?? []).some((ts, k) => ts >= vuelta[0] && ts <= vuelta[0] + VENTANA_REINICIO_MS
      && esNum(c.upTime?.[k]) && ts - c.upTime[k] * 1000 >= caida[0] - MARGEN_INICIO_MS);
    let volvio = "no";
    if (vuelta) volvio = minutos(vuelta[0] - caida[0]);
    else if (abierto) volvio = "todavía no";
    else if (alarma.completo?.clientes === false) volvio = "sin dato";
    vistos.add(c.mac);
    filas.push({ mac: c.mac, rssiAntes: valor("dlRSSI"), snrAntes: valor("dlSNR"), motivo: textoMotivo(caida[2]), volvio, reiniciado });
  }
  const ev = episodio ?? episodioConEvidencia(evento?.episodios);
  for (const c of ev?.evidencia?.clientes ?? []) {
    if (vistos.has(c.mac)) continue;
    vistos.add(c.mac);
    let volvio = "sin dato";
    if (esNum(c.volvioS)) volvio = minutos(c.volvioS * 1000);
    else if (abierto) volvio = "todavía no";
    else if (c.volvioS === null) volvio = "no";
    filas.push({ mac: c.mac, rssiAntes: null, snrAntes: null, motivo: textoMotivo(c.motivoCaida), volvio, reiniciado: false });
  }
  return filas;
}

// Señal de un cliente en la ventana guardada, para el gráfico que se abre al elegirlo. Sin datos de radio: [].
export function clienteSeries(alarma, mac) {
  const cliente = (alarma?.clientes ?? []).find((c) => c.mac === mac);
  const radio = cliente?.radio;
  if (!radio?.ts?.length) return [];
  // Mientras el cliente está fuera de línea el equipo repite su último valor: no se dibuja (hueco, no dato).
  const cambios = cliente.cambios ?? [];
  const fuera = radio.ts.map((ts) => cambios.findLast((x) => x[0] <= ts)?.[1] === false);
  const col = (campo) => (radio[campo] ?? []).map((v, i) => (fuera[i] ? null : v));
  return puntosSerie(radio.ts, { dlRSSI: col("dlRSSI"), ulRSSI: col("ulRSSI"), dlSNR: col("dlSNR"), ulSNR: col("ulSNR") }, PERIODO_RADIO_MS);
}

// Cambios discretos guardados con las métricas del AP: valores que pasaron de uno a otro.
const DISCRETOS = ["rfFreq", "chWidth", "txPower", "dfsSts", "gpsSync", "rebCnt"];
export function cambiosGuardados(alarma) {
  const m = alarma?.metricas;
  const out = [];
  for (const campo of DISCRETOS) {
    let previo = null;
    (m?.[campo] ?? []).forEach((v, i) => {
      if (v === null || v === undefined) return;
      if (previo !== null && v !== previo) out.push({ campo, antes: previo, despues: v, ts: m.ts?.[i] });
      previo = v;
    });
  }
  return out;
}

// Etiquetas cortas de "qué cambió" a partir de la evidencia del evento y de lo guardado en la alarma. Cada una es
// { tono, texto }; solo dice lo que coincide en el tiempo.
export function etiquetasCambio(evidencia, alarma, claseEvento = null) {
  const out = [];
  if ((alarma?.clase ?? claseEvento) === "ap_sin_contacto") out.push({ tono: "critico", texto: "AP sin contacto" });
  const cambios = [...(evidencia?.cambiosDiscretos ?? [])];
  for (const c of cambiosGuardados(alarma)) {
    if (!cambios.some((x) => x.campo === c.campo && x.antes === c.antes && x.despues === c.despues)) cambios.push(c);
  }
  for (const c of cambios) {
    const cuando = esNum(c.ts) ? ` (${horaLocal(c.ts)})` : "";
    if (c.campo === "rebCnt") out.push({ tono: "critico", texto: `El AP se reinició${cuando}` });
    else out.push({ tono: "atencion", texto: `${nombreCampo(c.campo).nombre}: ${textoValor(c.antes)} a ${textoValor(c.despues)}${cuando}` });
  }
  for (const f of filasEvidencia(evidencia).filter((x) => x.estado === "fuera")) {
    out.push({ tono: "atencion", texto: `${f.nombre} ${f.inicio}, fuera de lo normal` });
  }
  return out;
}

// Aviso de datos de clientes incompletos. null si están completos (o si la alarma solo empezó a armarse en el borde de la ventana).
export function textoParcial(alarma) {
  if (!alarma || alarma.completo?.clientes !== false) return null;
  if (!esNum(alarma.rondasDesde)) return "Sin señal de clientes";
  if (esNum(alarma.desde) && alarma.rondasDesde <= alarma.desde + MARGEN_PARCIAL_MS) return null;
  return `Datos de clientes desde ${horaLocal(alarma.rondasDesde)}`;
}

// Cuerpo de POST …/reconocer. Sin causa elegida NO lleva la clave `causa` (ausente = la alarma conserva la que tenga;
// null explícito la borraría). Un cuerpo vacío es "ya la vi".
export function cuerpoReconocer({ causa, nota }) {
  const cuerpo = {};
  if (causa) cuerpo.causa = causa;
  const n = typeof nota === "string" ? nota.trim() : "";
  if (n) cuerpo.nota = n;
  return cuerpo;
}

const ERRORES = {
  evento_cerrado: "El evento ya estaba cerrado.", incidente_cerrado: "El incidente ya estaba cerrado.",
  evento_no_encontrado: "El evento ya no existe.", incidente_no_encontrado: "El incidente ya no existe.",
  alarma_no_encontrada: "La alarma ya no existe.", causa_invalida: "Esa causa no es válida.", nota_invalida: "La nota es demasiado larga.",
  sin_sesion: "La sesión venció; vuelve a entrar.",
};

// Escritura JSON. Nunca lanza: { ok, mensaje, recargar }. Un 409 pide recargar: el estado ya cambió.
async function enviar(url, method, cuerpo, pedir) {
  let res;
  try {
    res = await pedir(url, { method, headers: { Accept: "application/json", "Content-Type": "application/json" }, body: JSON.stringify(cuerpo) });
  } catch {
    return { ok: false, mensaje: "No se pudo conectar con el servidor", recargar: false };
  }
  if (res.ok) return { ok: true, mensaje: null, recargar: false };
  let codigo = null;
  try { codigo = (await res.json())?.error ?? null; } catch { /* sin cuerpo legible */ }
  return { ok: false, mensaje: ERRORES[codigo] ?? `El servidor respondió con error ${res.status}`, recargar: res.status === 409 };
}

export const reconocerConClasificacion = (url, valores, pedir = pedirEscritura) => enviar(url, "POST", cuerpoReconocer(valores), pedir);

// PUT de la clasificación: `causa` siempre va (null la borra).
export const guardarClasificacion = (id, { causa, nota }, pedir = pedirEscritura) =>
  enviar(`/api/alarmas/${encodeURIComponent(id)}/clasificacion`, "PUT", { causa: causa || null, nota: (typeof nota === "string" ? nota.trim() : "") || null }, pedir);

// PUT de la clasificación de un incidente (misma forma que la del evento).
export const clasificarIncidente = (id, { causa, nota }, pedir = pedirEscritura) =>
  enviar(`/api/incidentes/${encodeURIComponent(id)}/clasificacion`, "PUT", { causa: causa || null, nota: (typeof nota === "string" ? nota.trim() : "") || null }, pedir);

// Evento o incidente de una vista: de dónde cuelgan reconocer y clasificar.
export const esIncidenteVista = (vista) => vista?.alcance === "torre" || vista?.alcance === "red";
export const baseVista = (vista) => (esIncidenteVista(vista) ? `/api/incidentes/${encodeURIComponent(vista.id)}` : `/api/eventos/${encodeURIComponent(vista.eventoIds?.[0] ?? vista.id)}`);

// Pantalla de detalle de una vista: la del incidente o la de la alarma de su evento.
export const enlaceDetalleVista = (vista) => (esIncidenteVista(vista)
  ? `/incidentes/${encodeURIComponent(vista.id)}`
  : `/alarmas/${encodeURIComponent(vista.eventoIds?.[0] ?? vista.id)}`);

// El primer AP de la vista, con su nombre, su MAC y el id de SU evento (los tres del mismo AP: no se mezclan campos de
// listas distintas). Sin `aps` (vista vieja) cae a las listas paralelas. null si no hay ninguno.
export function primerApDeVista(vista) {
  const ap = vista?.aps?.[0];
  if (ap) return { nombre: ap.nombre ?? null, mac: ap.mac ?? null, eventoId: ap.eventoId ?? null };
  const mac = vista?.macs?.[0] ?? null;
  const eventoId = vista?.eventoIds?.[0] ?? null;
  return mac || eventoId ? { nombre: null, mac, eventoId } : null;
}

// Qué escritura corresponde sobre una vista: "reconocer" (abierta) o "clasificar" (ya reconocida o cerrada: nunca se reconoce
// de nuevo; una cerrada solo se clasifica). Lo usan Confirmar motivo y Corregir.
export const accionSobreVista = (vista) => (vista?.estado === "abierto" ? "reconocer" : "clasificar");

// Pasos de "Confirmar motivo", en orden: abierta (evento o incidente) = reconocer con causa, una sola llamada; reconocida o
// cerrada = solo clasificar.
export function pasosConfirmar(vista) {
  if (accionSobreVista(vista) === "clasificar") return ["clasificar"];
  return ["reconocer_con_causa"]; // evento o incidente: el backend acepta { causa } al reconocer, en una sola llamada
}

// URL del PUT de clasificación de una vista: el del incidente o el de la alarma de su evento.
const urlClasificacion = (vista) => (esIncidenteVista(vista)
  ? `/api/incidentes/${encodeURIComponent(vista.id)}/clasificacion`
  : `/api/alarmas/${encodeURIComponent(vista.eventoIds?.[0] ?? vista.id)}/clasificacion`);

// "Confirmar motivo": toma la causa sugerida como la clasificación de la alarma. Si un paso falla no sigue.
// Al clasificar no manda `nota`: sin esa clave el backend conserva la nota que ya tenga (mandarla en null la borraría).
export async function confirmarMotivo(vista, pedir = pedirEscritura) {
  const causa = vista?.causaSugerida;
  if (!causa) return { ok: false, mensaje: "No hay motivo sugerido", recargar: false };
  let r = { ok: true, mensaje: null, recargar: false };
  for (const paso of pasosConfirmar(vista)) {
    if (paso === "reconocer_con_causa") r = await reconocerConClasificacion(`${baseVista(vista)}/reconocer`, { causa }, pedir);
    else r = await enviar(urlClasificacion(vista), "PUT", { causa }, pedir);
    if (!r.ok) return r;
  }
  return r;
}

// Valores con que abre "Corregir". `alarma` es la alarma guardada del evento (GET /api/alarmas/<id>) o null si no se pudo
// leer. causaInicial: la clasificación vigente si la hay, si no la causa de la vista, si no la sugerida. `actual` conserva la
// nota vigente (guardar sin leerla la borraría); `avisoNota` avisa cuando un evento ya clasificado no pudo leerse.
// `fallo`: el error de esa lectura (tipo "red" | "sin_sesion" | "servidor" | "no_encontrado"). Un 404 no es un fallo: la
// alarma todavía no se armó, así que no hay nota que perder.
export function valoresCorreccion(vista, alarma, fallo = null) {
  const vigente = alarma?.clasificacion ?? null;
  const causaInicial = vigente?.causa ?? vista?.causa ?? vista?.causaSugerida ?? "";
  const leer = accionSobreVista(vista) === "clasificar" && !esIncidenteVista(vista);
  return {
    causaInicial,
    actual: { causa: causaInicial, nota: vigente?.nota ?? "" },
    avisoNota: leer && !alarma ? avisoNotaPerdida(fallo) : null,
  };
}

const PERDERIA_NOTA = "si guardas, la nota queda vacía.";
// Por qué no se pudo leer la nota anterior, según el tipo de fallo.
export function avisoNotaPerdida(fallo) {
  switch (fallo?.tipo) {
    case "no_encontrado": return null;
    case "red": return `No se pudo conectar con el servidor para cargar la nota anterior; ${PERDERIA_NOTA}`;
    case "sin_sesion": return `La sesión venció y no se pudo cargar la nota anterior; ${PERDERIA_NOTA}`;
    case "servidor": return `El servidor no pudo darnos la nota anterior; ${PERDERIA_NOTA}`;
    default: return `No se pudo cargar la nota anterior; ${PERDERIA_NOTA}`;
  }
}

// Historial de clasificación, del más nuevo al más viejo.
export const historialVista = (historial) => [...(historial ?? [])].reverse().map((h) => ({
  cuando: fechaLocal(h.ts), usuario: h.usuario ?? "sin usuario", causa: etiquetaCausa(h.causa) ?? "sin causa", nota: h.nota ?? null,
}));

const GRACIA_ARMADO_MS = 25 * 60 * MIN;

// Texto cuando la alarma no existe (404). Un evento reciente puede estar a la espera del armador (pasa cada 5 min); uno
// de hace más de 25 h ya no se va a armar. `ahora` entra por parámetro: este módulo no lee el reloj.
// Alarma vieja a la que la retención ya le borró la línea de tiempo y los clientes (backend: compactarAlarmasViejas).
export function textoCompactada(alarma) {
  return alarma?.compactada === true ? "Alarma de más de 90 días: la línea de tiempo y el detalle de clientes ya no se guardan. Queda el resumen." : null;
}

export function textoSinAlarma(inicioTs, ahora) {
  if (Number.isFinite(inicioTs) && ahora - inicioTs > GRACIA_ARMADO_MS) return "Sin línea de tiempo guardada para este evento";
  return "La línea de tiempo se está armando. Se completa sola en unos minutos.";
}

// ¿Dos rutas son la misma? El pathname del navegador llega codificado o no según el origen del enlace: se compara decodificado
// (una codificación rota se deja como está en vez de lanzar).
const decodificar = (r) => { try { return decodeURIComponent(r ?? ""); } catch { return String(r ?? ""); } };
export const mismaRuta = (a, b) => decodificar(a) === decodificar(b);
