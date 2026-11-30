// GET /api/ahora: salud, resumen, alarmas y grilla de la última hora. Se recalcula una vez por ronda del colector.
import { Router } from "express";
import { crearManejar, enListaNegra, leerListaNegra, leerQuery, vistaPublica } from "./comun.js";
import { GRAVEDADES } from "../alarmas/vista.js";
import { armarSalud } from "./salud.js";
import { alarmaDeEvento, alarmaDeIncidente } from "../repos/eventos.js";
import loggerPorDefecto from "../config/logger.js";

const PASO_MS = 30000;
const PASOS = 120;
const HORA_MS = 3600000;
const CACHE_MAX_MS = 30000; // si el colector deja de anotar rondas la caché no se congela

const activo = (e) => e.estado === "abierto" || e.estado === "reconocido";

// Intervalos [inicio, fin] de los eventos de cada AP; fin null = sigue activo.
function intervalosPorAp(eventos) {
  const porAp = new Map();
  for (const e of eventos) {
    if (!porAp.has(e.mac)) porAp.set(e.mac, []);
    porAp.get(e.mac).push({ inicio: e.inicioTs, fin: activo(e) ? null : e.finTs ?? null });
  }
  return porAp;
}

const estadoDelPaso = (muestra, ts, intervalos) => {
  if (muestra?.enLinea === false && muestra.hueco !== true) return "sin_contacto";
  if (!muestra || muestra.hueco === true || muestra.enLinea == null || typeof muestra.clientes !== "number") return "sin_datos";
  return intervalos?.some((i) => ts >= i.inicio && (i.fin == null || ts <= i.fin)) ? "evento" : "normal";
};

function gravedadDe(activos, cerrados) {
  if (activos.some((e) => e.clase === "ap_sin_contacto")) return 3;
  if (activos.length) return 2;
  return cerrados.length ? 1 : 0;
}

const porMac = (lista) => {
  const m = new Map();
  for (const e of lista) {
    if (!m.has(e.mac)) m.set(e.mac, []);
    m.get(e.mac).push(e);
  }
  return m;
};

const macDeId = (id) => id.slice(0, id.lastIndexOf("|"));

// Saca todo lo de los AP en lista negra: filas, muestras (resumen), eventos y sus lugares en los incidentes.
// Un incidente al que no le queda ningún AP no se lista.
function sinListaNegra({ identidades, estados, abiertos, cerrados, incidentes }, excluidos) {
  if (!excluidos.length) return { identidades, estados, abiertos, cerrados, incidentes };
  const negro = enListaNegra(excluidos);
  const fuera = (lista, campo) => lista.filter((x) => !negro(x[campo]));
  return {
    identidades: fuera(identidades, "_id"), estados: fuera(estados, "mac"), abiertos: fuera(abiertos, "mac"), cerrados: fuera(cerrados, "mac"),
    incidentes: incidentes.flatMap((i) => {
      const ids = i.eventoIds ?? [];
      const quedan = ids.filter((id) => !negro(macDeId(id)));
      if (ids.length && !quedan.length) return [];
      return [quedan.length === ids.length ? i : { ...i, eventoIds: quedan }];
    }),
  };
}

// Arma la grilla, el resumen y las alarmas a partir de lo que leyó la ronda. Sin base ni reloj.
// `excluidos` es la lista negra: esos AP no aparecen ni cuentan en nada de lo que se arma acá.
export function armarAhora({ excluidos = [], fin, ...leido }) {
  // apsConocidos va a la salud del feed de cnMaestro y cuenta a todos, como clasificarRonda en el motor.
  const apsConocidos = leido.identidades.length;
  const { identidades, estados, abiertos, cerrados, incidentes } = sinListaNegra(leido, excluidos);
  const inicio = fin - (PASOS - 1) * PASO_MS;
  const pasos = Array.from({ length: PASOS }, (_, i) => inicio + i * PASO_MS);

  // mac -> muestra por paso; solo entra lo que cae dentro de la ventana de la grilla.
  const muestras = new Map();
  let ultimoTs = null;
  for (const d of estados) {
    for (const m of d.m ?? []) {
      const i = Math.round((m.ts - inicio) / PASO_MS);
      if (i < 0 || i >= PASOS) continue;
      if (!muestras.has(d.mac)) muestras.set(d.mac, new Array(PASOS).fill(null));
      muestras.get(d.mac)[i] = m;
      if (m.hueco !== true && (ultimoTs === null || m.ts > ultimoTs)) ultimoTs = m.ts;
    }
  }

  const macs = new Map(identidades.map((a) => [a._id, a]));
  for (const mac of muestras.keys()) if (!macs.has(mac)) macs.set(mac, { _id: mac });

  const intervalos = intervalosPorAp(abiertos.concat(cerrados));
  const activosPorAp = porMac(abiertos.filter(activo));
  const cerradosPorAp = porMac(cerrados);

  const filas = [...macs.values()].map((a) => {
    const serie = muestras.get(a._id) ?? [];
    const valores = pasos.map((_, i) => {
      const m = serie[i];
      return m && m.hueco !== true && typeof m.clientes === "number" ? m.clientes : null;
    });
    const estados_ = pasos.map((ts, i) => estadoDelPaso(serie[i], ts, intervalos.get(a._id)));
    return {
      mac: a._id, nombre: a.nombre ?? null, torre: a.torre ?? null, red: a.red ?? null,
      valores, estados: estados_, gravedad: gravedadDe(activosPorAp.get(a._id) ?? [], cerradosPorAp.get(a._id) ?? []),
    };
  });
  filas.sort((x, y) => y.gravedad - x.gravedad || (x.nombre ?? x.mac).localeCompare(y.nombre ?? y.mac, "es"));

  // Resumen: la última ronda con datos. Un AP sin muestra en esa ronda no cuenta como en línea ni sin contacto.
  const resumen = { aps: macs.size, apsEnLinea: 0, apsSinContacto: 0, clientes: 0 };
  if (ultimoTs !== null) {
    const i = Math.round((ultimoTs - inicio) / PASO_MS);
    for (const serie of muestras.values()) {
      const m = serie[i];
      if (!m || m.hueco === true) continue;
      if (m.enLinea === true) resumen.apsEnLinea++;
      if (m.enLinea === false) resumen.apsSinContacto++;
      if (typeof m.clientes === "number") resumen.clientes += m.clientes;
    }
  }

  // Alarmas: una por incidente; un evento de AP dentro de un incidente no se lista aparte.
  // El sin contacto prolongado va en su lista y no cuenta como alarma.
  const prolongados = abiertos.filter((e) => e.sinContactoProlongado === true);
  const idsProlongados = new Set(prolongados.map((e) => e._id));
  // Un evento cuyo incidente ya no está abierto se lista como alarma propia si sigue activo.
  const incidentesActivos = incidentes.filter(activo);
  const idsIncidentes = new Set(incidentesActivos.map((i) => i._id));
  const alarmas = [
    ...incidentesActivos.map(alarmaDeIncidente),
    ...abiertos.filter((e) => activo(e) && !idsIncidentes.has(e.incidenteId) && !idsProlongados.has(e._id)).map(alarmaDeEvento),
  ].sort((a, b) => b.inicioTs - a.inicioTs);
  const sinContactoProlongado = prolongados.map((e) => ({
    id: e._id, mac: e.mac, nombreAp: e.nombreAp ?? null, torre: e.torre ?? null, clase: e.clase, estado: e.estado, inicioTs: e.inicioTs,
    ...(e.inicioIncierto === true ? { inicioIncierto: true } : {}),
  }));

  return { apsConocidos, cuerpo: { resumen, alarmas, sinContactoProlongado, grilla: { pasos, filas } } };
}

// El colector mueve ultimaRondaTs antes de que corra el motor: un GET en esa ventana cachea una foto sin la alarma
// con la clave de la ronda, y la recarga que dispara la alarma reemplazaría la lista por esa foto. Por eso se invalida
// antes de emitir cada alarma (la alarma ya está escrita en la base) y al terminar la ronda del motor.
export const publicarInvalidando = (publicar, invalidar) => (evento, datos) => {
  if (evento === "alarma") invalidar();
  return publicar(evento, datos);
};

export const rondaInvalidando = (procesar, invalidar) => async (ronda) => {
  try {
    return await procesar(ronda);
  } finally {
    invalidar();
  }
};

// Las vistas activas, sin las de AP en lista negra, de la más grave a la menos; a igual gravedad, las que más clientes perdieron
// (las de pérdida desconocida al final). Sin `senales`: se piden al elegir una.
export function ordenarVistasActivas(vistas, excluidos = []) {
  const negro = enListaNegra(excluidos);
  const rango = (v) => { const i = GRAVEDADES.indexOf(v.gravedad); return i < 0 ? GRAVEDADES.length : i; };
  return vistas
    // Los prolongados tienen su propia sección («Sin contacto prolongado»): no cuentan como alarma activa.
    .filter((v) => v.prolongado !== true)
    .filter((v) => !(excluidos.length && v.macs?.length && v.macs.every(negro)))
    .sort((a, b) => rango(a) - rango(b) || (b.clientesPerdidos ?? -1) - (a.clientesPerdidos ?? -1))
    .map((v) => vistaPublica(v));
}

export function crearRutaAhora({ repos, colector, leerConfig, ahora = () => Date.now(), logger = loggerPorDefecto }) {
  const router = Router();
  const manejar = crearManejar(logger);
  let cache = null; // { clave, promesa, creadaMs }

  async function calcular(ultimaRondaTs) {
    const fin = Math.floor((ultimaRondaTs ?? ahora()) / PASO_MS) * PASO_MS;
    const desde = fin - (PASOS - 1) * PASO_MS;
    const [identidades, estados, abiertos, incidentes, cerrados, listaNegra] = await Promise.all([
      repos.leerIdentidades(), repos.leerEstadosGrilla(desde), repos.leerEventosAbiertos(),
      repos.leerIncidentesAbiertos(), repos.leerCerradosDesde(fin - HORA_MS),
      leerListaNegra(leerConfig), // si falla, la ruta responde error: no se muestra la lista negra sin decirlo
    ]);
    const { apsConocidos, cuerpo } = armarAhora({ identidades, estados, abiertos, cerrados, incidentes, fin, excluidos: listaNegra });
    // Va en la misma caché que lo demás: se refresca con la ronda y al invalidar.
    // Si las vistas fallan, el resto de la pantalla sale igual; la caché dura lo normal (30 s o la próxima ronda).
    // Con el fallo se marca `alarmasActivasError`: la lista vacía no significa «sin alarmas».
    let alarmasActivas = [];
    let alarmasActivasError = false;
    try {
      alarmasActivas = ordenarVistasActivas(await repos.leerVistas(await repos.idsActivos()), listaNegra);
    } catch (err) {
      alarmasActivasError = true;
      logger.warn({ err }, "Ahora: no se pudieron leer las alarmas activas");
    }
    return { apsConocidos, cuerpo: { ...cuerpo, alarmasActivas, ...(alarmasActivasError ? { alarmasActivasError: true } : {}) } };
  }

  function datos() {
    const clave = colector.estado().ultimaRondaTs ?? null;
    const ahoraMs = ahora();
    if (!cache || cache.clave !== clave || ahoraMs - cache.creadaMs >= CACHE_MAX_MS) {
      const promesa = calcular(clave);
      const entrada = { clave, promesa, creadaMs: ahoraMs };
      cache = entrada;
      promesa.catch(() => { if (cache === entrada) cache = null; }); // un error no se queda en la caché
    }
    return cache.promesa;
  }

  router.get("/ahora", manejar(async (req, res) => {
    leerQuery(req, []);
    const { apsConocidos, cuerpo } = await datos();
    res.json({ salud: armarSalud(colector.estado(), apsConocidos, ahora()), ...cuerpo });
  }));

  // Una acción del operador cambia las alarmas antes de la próxima ronda.
  router.invalidar = () => { cache = null; };
  return router;
}
