// Funciones puras de la pantalla de evento e incidente: texto de "qué se puede afirmar", filas de la tabla de
// evidencia, antigüedad, líneas de tiempo y acciones. Nada aquí dice "causa": solo lo que coincide.
import { pedirEscritura } from "../hooks/useApi.js";
import { formatearAntiguedad } from "./formato.js";

export const CLASES = { clientes_en_linea: "Caída de clientes", gradual: "Caída gradual", ap_sin_contacto: "AP sin contacto" };

const MOTIVOS = {
  nosta_bajo: "bajaron los clientes registrados",
  dropcount: "aumentaron las desconexiones (dropCount)",
  reinicio: "el AP se reinició",
};

// Un dato anterior al inicio por más de esto ya no describe el momento del evento.
export const VIEJO_S = 600;

export function textoAfirmar(clase, confirmada = false, motivos = []) {
  if (clase === "clientes_en_linea") return "Los clientes cayeron con el AP en línea. Pérdida confirmada por cnMaestro.";
  if (clase === "gradual") return "Degradación sin corte brusco.";
  if (clase === "ap_sin_contacto") {
    if (!confirmada) return "Pérdida aparente: puede ser el AP, el nodo o el camino hasta cnMaestro.";
    const razones = (motivos ?? []).map((m) => MOTIVOS[m] ?? m).join(", ");
    return razones ? `AP sin contacto, pérdida confirmada al volver: ${razones}` : "AP sin contacto, pérdida confirmada al volver.";
  }
  return "Clase de evento desconocida.";
}

// Valores que conservan el nombre de la API; el resto lleva etiqueta en castellano y el original en el title.
const ORIGINALES = new Set(["txcap", "txqul", "dropCount"]);
const ETIQUETAS = {
  cpu: "Uso de CPU", dlTPut: "Caudal de bajada", ulTPut: "Caudal de subida", frameDl: "Utilización de bajada",
  retransDl: "Retransmisión de bajada", gpsSats: "Satélites GPS", nosta: "Clientes registrados", clientesOnline: "Clientes en línea",
  rfFreq: "Frecuencia", chWidth: "Ancho de canal", txPower: "Potencia de transmisión", dfsSts: "Estado DFS",
  gpsSync: "Sincronismo GPS", rebCnt: "Reinicios (rebCnt)", firmware: "Firmware",
};

export function nombreCampo(campo) {
  if (ORIGINALES.has(campo) || !ETIQUETAS[campo]) return { nombre: campo, titulo: null };
  return { nombre: ETIQUETAS[campo], titulo: campo };
}

const esNum = (v) => typeof v === "number" && Number.isFinite(v);
const redondear = (n) => (Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100));
export const textoValor = (v) => (v === null || v === undefined ? "sin dato" : typeof v === "number" ? redondear(v) : String(v));

export function textoBanda(banda) {
  if (!banda || ![banda.mediana, banda.q1, banda.q3].every(esNum)) return "sin referencia";
  return `${redondear(banda.mediana)} (${redondear(banda.q1)} a ${redondear(banda.q3)})`;
}

const ESTADOS = { normal: "Normal", fuera: "Fuera de lo normal", sin_referencia: "Sin referencia", viejo: "Dato viejo" };

// Valor de un campo en la primera métrica posterior a la recuperación.
export function valorPosterior(posterior, campo) {
  if (!posterior) return null;
  if (campo === "nosta" || campo === "clientesOnline") return posterior[campo] ?? null;
  return posterior.metricas?.[campo] ?? null;
}

// Antigüedad respecto del inicio, y si el dato ya es demasiado viejo para describirlo.
export function antiguedadDato(s) {
  if (!esNum(s)) return { texto: "sin dato", viejo: false };
  const t = formatearAntiguedad(s);
  return { texto: s > VIEJO_S ? `${t} antes del inicio: dato viejo` : `${t} antes del inicio`, viejo: s > VIEJO_S };
}

// Una fila por valor. inicio = la última muestra no nula antes del inicio; antes = la no nula anterior a esa.
// La antigüedad es la de la muestra de inicio (la de la última muestra, más la distancia hasta ella si hay nulos).
export function filasEvidencia(evidencia) {
  return (evidencia?.valores ?? []).map((v) => {
    const puntos = (v.serie ?? []).filter((p) => p && p.valor !== null && p.valor !== undefined);
    const p = puntos.at(-1);
    const ultimaTs = v.serie?.at(-1)?.ts;
    const conTs = p && esNum(p.ts) && esNum(ultimaTs) && esNum(v.antiguedadS);
    const edad = antiguedadDato(conTs ? v.antiguedadS + (ultimaTs - p.ts) / 1000 : v.antiguedadS);
    return {
      campo: v.campo, ...nombreCampo(v.campo),
      antes: puntos.length >= 2 ? textoValor(puntos.at(-2).valor) : "sin dato",
      inicio: textoValor(p ? p.valor : v.ultimo),
      despues: evidencia.posterior ? textoValor(valorPosterior(evidencia.posterior, v.campo)) : "pendiente",
      normal: textoBanda(v.banda),
      antiguedad: edad.texto,
      viejo: edad.viejo,
      estado: edad.viejo ? "viejo" : (v.estado ?? "sin_referencia"),
      estadoTexto: edad.viejo ? ESTADOS.viejo : (ESTADOS[v.estado] ?? ESTADOS.sin_referencia),
    };
  });
}

export const filasCambios = (evidencia) =>
  (evidencia?.cambiosDiscretos ?? []).map((c) => ({ ...nombreCampo(c.campo), antes: textoValor(c.antes), despues: textoValor(c.despues), ts: c.ts }));

// El episodio con evidencia es el último que la conserva; los del medio no.
export function episodioConEvidencia(episodios) {
  for (let i = (episodios?.length ?? 0) - 1; i >= 0; i--) if (episodios[i]?.evidencia) return episodios[i];
  return null;
}

export const LIMITE_SM = 20;
// "no volvió" solo si el episodio terminó y se calculó (volvioS null); sin calcular, "sin dato".
function textoVuelta(volvioS, abierto) {
  if (esNum(volvioS)) return formatearAntiguedad(volvioS);
  if (abierto) return "todavía no";
  return volvioS === null ? "no volvió" : "sin dato";
}

export function filasSm(evidencia, abierto = false) {
  const filas = (evidencia?.clientes ?? []).map((c) => ({
    mac: c.mac, motivo: c.motivoCaida ?? "sin dato", volvio: textoVuelta(c.volvioS, abierto),
  }));
  return { filas, colapsada: filas.length > LIMITE_SM, parcial: evidencia?.parcial === true };
}

// Con detalle de clientes parcial (o sin evidencia) no se sabe cuántos fueron: nunca se muestra 0.
export function resumenClientes(evidencia) {
  const n = evidencia?.clientes?.length ?? 0;
  if (!evidencia || n === 0) return "sin dato (parcial)";
  return evidencia.parcial === true ? `${n} (parcial)` : String(n);
}

export const MAX_CONTEO = 1000; // igual que el tope del conteo en el backend
export function textoRepeticiones(n) {
  if (!esNum(n)) return "sin dato";
  return n >= MAX_CONTEO ? `${MAX_CONTEO} o más` : String(n);
}

export function fechaLocal(ts) {
  if (!esNum(ts)) return "sin dato";
  const d = new Date(ts);
  const p = (n) => String(n).padStart(2, "0");
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

// Inicio que no se vio empezar: "antes de HH:MM", con la fecha si no es de hoy (la hora sola engañaría).
export function textoInicio(ts, incierto = false, ahora = Date.now()) {
  if (!incierto || !esNum(ts)) return fechaLocal(ts);
  const f = fechaLocal(ts);
  return f.slice(0, 10) === fechaLocal(ahora).slice(0, 10) ? `antes de ${f.slice(11, 16)}` : `antes de ${f.slice(0, 16)}`;
}

export const duracion = (inicioTs, finTs) => (esNum(finTs) ? formatearAntiguedad((finTs - inicioTs) / 1000) : "en curso");

// Episodios de un evento para la línea de tiempo. Solo el último conserva el detalle.
export function itemsEpisodios(episodios) {
  const lista = episodios ?? [];
  return lista.map((e, i) => ({
    clave: `${e.inicioTs}`, inicioTs: e.inicioTs, finTs: e.finTs ?? null, titulo: `${i + 1}. ${CLASES[e.clase] ?? "Evento"}`,
    ...(e.inicioIncierto === true ? { inicioIncierto: true } : {}),
    nota: e.evidencia ? null : i < lista.length - 1 ? "detalle no conservado" : null,
  }));
}

// Eventos de un incidente en orden de inicio (la API los devuelve del más nuevo al más viejo).
export const eventosPorInicio = (eventos) => [...(eventos ?? [])].sort((a, b) => a.inicioTs - b.inicioTs);

export function itemsIncidente(eventos) {
  return eventosPorInicio(eventos).map((e) => ({
    clave: e.id, inicioTs: e.inicioTs, finTs: e.finTs ?? null,
    titulo: `${e.nombreAp ?? e.mac} · ${CLASES[e.clase] ?? "Evento"}`, to: `/alarmas/${encodeURIComponent(e.id)}`, nota: null,
  }));
}

// Episodios que todavía tienen evidencia, numerados como en la línea de tiempo, para elegir cuál ver.
export function episodiosConEvidencia(episodios) {
  return (episodios ?? []).map((episodio, i) => ({ numero: i + 1, episodio })).filter((x) => x.episodio?.evidencia);
}

// Resumen en palabras de los valores fuera de su rango normal. Solo dice lo que coincide, nunca por qué.
export function textoFueraDeLoNormal(evidencia) {
  if (!evidencia) return "Sin detalle conservado de este episodio.";
  const fuera = filasEvidencia(evidencia).filter((f) => f.estado === "fuera");
  if (!fuera.length) return "Ningún valor con referencia fuera de lo normal.";
  const v = (campo) => evidencia.valores.find((x) => x.campo === campo)?.banda;
  return `Fuera de lo normal: ${fuera.map((f) => {
    const b = v(f.campo);
    if (![b?.mediana, b?.q1, b?.q3].every(esNum)) return `${f.nombre} ${f.inicio}`;
    return `${f.nombre} ${f.inicio} (lo normal es ${redondear(b.mediana)}, entre ${redondear(b.q1)} y ${redondear(b.q3)})`;
  }).join("; ")}.`;
}

export function textoClientesIncidente(c) {
  if (!c || !esNum(c.total)) return "sin dato";
  if (c.total === 0) return c.parcial ? "sin dato (parcial)" : "0";
  return c.parcial ? `${c.total} (parcial)` : String(c.total);
}

// "3 veces en 20 min": cuántas veces en total (repeticiones cuenta la primera) y en cuánto tiempo. null si fue una.
export function textoRepite(repeticiones, inicioTs, ultimaTs) {
  if (!esNum(repeticiones) || repeticiones < 2) return null;
  const lapso = esNum(inicioTs) && esNum(ultimaTs) && ultimaTs > inicioTs ? ` en ${formatearAntiguedad((ultimaTs - inicioTs) / 1000)}` : "";
  return `${repeticiones} veces${lapso}`;
}

const veces = (n) => (n === 1 ? "1 vez" : `${n} veces`);

// Una fila por AP del incidente, en orden de inicio: nombre, clase, repeticiones, clientes y sus episodios.
export function filasApsIncidente(eventos) {
  return eventosPorInicio(eventos).map((e) => ({
    id: e.id, mac: e.mac, nombre: e.nombreAp ?? e.mac, to: `/alarmas/${encodeURIComponent(e.id)}`,
    clase: CLASES[e.clase] ?? "Evento", veces: veces(e.repeticiones ?? 1), estado: e.estado,
    clientes: esNum(e.clientesAfectados) ? textoClientesIncidente({ total: e.clientesAfectados, parcial: e.clientesParcial === true }) : "sin dato",
    episodios: (e.episodios ?? []).map((ep, i) => ({
      clave: `${ep.inicioTs}`,
      inicio: textoInicio(ep.inicioTs, ep.inicioIncierto === true || (i === 0 && e.inicioIncierto === true)),
      fin: esNum(ep.finTs) ? fechaLocal(ep.finTs) : "sigue",
    })),
  }));
}

const TANDA_MS = 60000; // la misma ventana con que se agrupan los AP en un incidente
const NOMBRES_TANDA = 4;

// Línea de tiempo compacta del incidente: los episodios de todos sus AP, juntando los que empiezan a menos de 60 s.
export function lineaIncidente(eventos) {
  const eps = (eventos ?? []).flatMap((e) => (e.episodios ?? []).map((ep, i) => ({
    nombre: e.nombreAp ?? e.mac, inicioTs: ep.inicioTs, finTs: ep.finTs ?? null,
    incierto: ep.inicioIncierto === true || (i === 0 && e.inicioIncierto === true),
  }))).filter((x) => esNum(x.inicioTs)).sort((a, b) => a.inicioTs - b.inicioTs);
  const tandas = [];
  for (const ep of eps) {
    const t = tandas.at(-1);
    if (t && ep.inicioTs - t.inicioTs <= TANDA_MS) t.eps.push(ep);
    else tandas.push({ inicioTs: ep.inicioTs, eps: [ep] });
  }
  return tandas.map((t) => {
    const nombres = [...new Set(t.eps.map((x) => x.nombre))];
    const lista = nombres.slice(0, NOMBRES_TANDA).join(", ") + (nombres.length > NOMBRES_TANDA ? ` y ${nombres.length - NOMBRES_TANDA} más` : "");
    return {
      clave: `${t.inicioTs}`, inicioTs: t.inicioTs,
      finTs: t.eps.some((x) => x.finTs == null) ? null : Math.max(...t.eps.map((x) => x.finTs)),
      titulo: `${nombres.length} AP: ${lista}`, nota: null,
      ...(t.eps[0].incierto ? { inicioIncierto: true } : {}),
    };
  });
}

// CSV resumen: los eventos de un AP (mac) o de un incidente (incidenteId), sin rango.
export function urlCsv({ mac, incidenteId }) {
  const q = new URLSearchParams();
  if (mac) q.set("mac", mac);
  if (incidenteId) q.set("incidenteId", incidenteId);
  return `/api/eventos.csv?${q}`;
}

const ERRORES = {
  evento_cerrado: "El evento ya estaba cerrado.", incidente_cerrado: "El incidente ya estaba cerrado.",
  evento_no_encontrado: "El evento ya no existe.", incidente_no_encontrado: "El incidente ya no existe.",
};

// POST de una acción. Nunca lanza: { ok, mensaje, recargar }. Un 409 pide recargar: el estado ya cambió.
export async function accionar(url, pedir = pedirEscritura) {
  let res;
  try {
    res = await pedir(url, { method: "POST", headers: { Accept: "application/json" } });
  } catch {
    return { ok: false, mensaje: "No se pudo conectar con el servidor", recargar: false };
  }
  if (res.ok) return { ok: true, mensaje: null };
  let codigo = null;
  try { codigo = (await res.json())?.error ?? null; } catch { /* sin cuerpo legible */ }
  return { ok: false, mensaje: ERRORES[codigo] ?? `El servidor respondió con error ${res.status}`, recargar: res.status === 409 };
}

export const puedeActuar = (estado) => estado === "abierto" || estado === "reconocido";
export const puedeReconocer = (estado) => estado === "abierto";
export const TEXTO_CONFIRMA_CIERRE = "Si el AP sigue sin contacto, no volverá a avisar hasta que vuelva a estar en línea.";
