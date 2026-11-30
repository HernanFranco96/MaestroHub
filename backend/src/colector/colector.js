// Ciclo de recolección: una ronda cada 30 s alineada a múltiplos de 30 s.
// Reglas: una ronda que no termina en 25 s es un hueco; la siguiente no arranca
// mientras una consulta siga viva (nunca hay dos a la vez); un hueco no es una caída.
import fs from "node:fs/promises";
import path from "node:path";
import zlib from "node:zlib";
import { promisify } from "node:util";
import { ErrorCnMaestro } from "./clienteCnMaestro.js";
import { CAMPOS_IDENTIDAD, CAMPOS_RONDA } from "./campos.js";
import { normalizarIdentidad, normalizarRonda } from "./normalizar.js";
import { crearAnilloSm } from "./anilloSm.js";
import { archivoIndice, escribirIndice, listarRondas } from "./rondas.js";
import loggerPorDefecto from "../config/logger.js";

const gzip = promisify(zlib.gzip);

const INTERVALO_MS = 30000;
const LIMITE_RONDA_MS = 25000;
const IDENTIDAD_CADA_MS = 3600000;
const IDENTIDAD_REINTENTO_MS = 300000;
const DIA_MS = 86400000;

// GRABAR_RONDAS graba sin parar y conserva solo las últimas 24 h (retención rodante, una pasada por minuto como mucho).
export const RETENCION_RONDAS_MS = 24 * 3600000;
const BARRIDO_CADA_MS = 60000;

const relojReal = { ahora: () => Date.now(), setTimeout: (f, ms) => setTimeout(f, ms), clearTimeout: (h) => clearTimeout(h) };

const tipoDe = (e) => (e instanceof ErrorCnMaestro || typeof e?.tipo === "string" ? e.tipo : "interno");
const textoDe = (e) => `${tipoDe(e)}: ${e?.message ?? String(e)}`;

export function crearColector({
  cliente, repos, reloj = relojReal, alRonda, grabarEn, logger = loggerPorDefecto, anillo = crearAnilloSm(10),
}) {
  const grabacion = { creada: false, barridoTs: null };
  const ultimoEnLinea = new Map(); // smMac -> último enLinea no nulo
  const apsPedidos = new Set(); // MACs de AP para las que ya se intentó pedir identidad

  let timer = null;
  let detenido = true;
  let procesando = null; // promesa de la ronda en curso
  let consultasVivas = 0; // consultas de ronda que aún no terminaron (aunque se hayan dado por perdidas)
  let identidadEnCurso = null; // promesa de la identidad en curso; corre aparte de las rondas
  let ultimaIdentidadTs = null;
  let proximoIntentoIdentidad = 0;

  const est = {
    ultimaRondaTs: null, ultimaExitosaTs: null, ultimoError: null,
    dia: null, rondasHoy: 0, huecosHoy: 0, apsEnLinea: 0,
  };

  // Consulta con tope global de 25 s: el cliente limita cada petición, pero login + reintento
  // pueden sumar más. Si vence, la consulta sigue viva y su resultado se descarta.
  function consultarConTope(campos, esRonda = true) {
    if (esRonda) consultasVivas++;
    const viva = cliente.consultar(campos);
    const fin = () => { if (esRonda) consultasVivas--; };
    viva.then(fin, fin);
    return new Promise((resolve, reject) => {
      const t = reloj.setTimeout(
        () => reject(new ErrorCnMaestro("timeout", `La consulta no terminó en ${LIMITE_RONDA_MS / 1000} s`)),
        LIMITE_RONDA_MS,
      );
      viva.then(
        (r) => { reloj.clearTimeout(t); resolve(r); },
        (e) => { reloj.clearTimeout(t); reject(e); },
      );
    });
  }

  async function seguro(nombre, fn) {
    try { return await fn(); } catch (err) { logger.error({ err }, `Colector: falló ${nombre}`); return undefined; }
  }

  function contar(ts, hueco) {
    const dia = Math.floor(ts / DIA_MS);
    if (est.dia !== dia) { est.dia = dia; est.rondasHoy = 0; est.huecosHoy = 0; }
    est.rondasHoy++;
    if (hueco) est.huecosHoy++;
  }

  async function notificar(payload) {
    if (!alRonda) return undefined;
    return seguro("alRonda", () => alRonda(payload));
  }

  async function registrarHueco(ts, error, tipo, ms, mensaje, extra = {}) {
    est.ultimaRondaTs = Math.max(est.ultimaRondaTs ?? ts, ts);
    if (tipo) est.ultimoError = { tipo, mensaje, ts };
    contar(ts, true);
    await seguro("guardarRonda", () => repos.guardarRonda({ ts, ms, bytesRed: 0, equipos: 0, error, hueco: true }));
    await notificar({ ts, hueco: true, error, aps: [], sms: [], transiciones: [], ...extra });
  }

  function detectarTransiciones(ts, sms) {
    const lista = [];
    for (const sm of sms) {
      if (sm.enLinea === null) continue;
      const antes = ultimoEnLinea.get(sm.mac);
      if (antes !== undefined && antes !== sm.enLinea) {
        lista.push({ ts, smMac: sm.mac, apMac: sm.apMac, de: antes, a: sm.enLinea, motivo: sm.motivoCaida, dnTime: sm.dnTime });
      }
      ultimoEnLinea.set(sm.mac, sm.enLinea);
    }
    return lista;
  }

  async function barrer(ts) {
    const ahora = reloj.ahora();
    if (grabacion.barridoTs != null && ahora - grabacion.barridoTs < BARRIDO_CADA_MS) return;
    grabacion.barridoTs = ahora;
    try {
      for (const viejo of await listarRondas(grabarEn, 0, ts - RETENCION_RONDAS_MS - 1)) {
        await fs.rm(path.join(grabarEn, `ronda-${viejo}.json.gz`), { force: true });
        await fs.rm(path.join(grabarEn, archivoIndice(viejo)), { force: true });
      }
    } catch (err) {
      logger.warn({ err: err?.message ?? String(err), dir: grabarEn }, "Colector: no se pudo limpiar rondas viejas; se sigue grabando");
    }
  }

  async function grabar(ts, equipos) {
    if (!grabacion.creada) { await fs.mkdir(grabarEn, { recursive: true }); grabacion.creada = true; }
    const datos = await gzip(JSON.stringify({ ts, equipos }));
    await fs.writeFile(path.join(grabarEn, `ronda-${ts}.json.gz`), datos);
    // El índice por AP: el armador de alarmas lo lee en lugar de la ronda entera (ver rondas.js leerSmsPorAp).
    await escribirIndice(grabarEn, ts, equipos);
    await barrer(ts);
  }

  async function pedirIdentidad(aps) {
    const ahora = reloj.ahora();
    const vencida = ultimaIdentidadTs == null || ahora - ultimaIdentidadTs >= IDENTIDAD_CADA_MS;
    const hayNuevas = aps.some((a) => !apsPedidos.has(a.mac));
    if (!(vencida || hayNuevas) || ahora < proximoIntentoIdentidad) return;
    try {
      const r = await consultarConTope(CAMPOS_IDENTIDAD, false);
      if (detenido) return;
      const lista = normalizarIdentidad(r.equipos);
      await repos.guardarIdentidades(lista);
      ultimaIdentidadTs = ahora;
      for (const i of lista) apsPedidos.add(i.mac);
      for (const a of aps) apsPedidos.add(a.mac); // una MAC que identidad no devuelve no se vuelve a pedir
    } catch (err) {
      proximoIntentoIdentidad = ahora + IDENTIDAD_REINTENTO_MS;
      logger.warn({ err }, "Colector: no se pudo obtener la identidad de los AP");
    }
  }

  async function ronda(ts) {
    const inicio = reloj.ahora();
    let r;
    try {
      r = await consultarConTope(CAMPOS_RONDA);
    } catch (err) {
      if (detenido) return;
      logger.warn({ err }, "Colector: ronda fallida, queda como hueco");
      await registrarHueco(ts, textoDe(err), tipoDe(err), reloj.ahora() - inicio, err?.message ?? String(err));
      return;
    }
    if (detenido) return;

    const { aps, sms } = normalizarRonda(r.equipos);
    for (const ap of aps) ap.ts = ts;
    for (const sm of sms) { sm.ts = ts; anillo.agregar(sm); }
    const transiciones = detectarTransiciones(ts, sms);

    await seguro("guardarEstados", () => repos.guardarEstados(ts, aps));
    await seguro("guardarMetricasNuevas", () => repos.guardarMetricasNuevas(aps, anillo.agregadosPorAp()));
    await seguro("guardarTransiciones", () => repos.guardarTransiciones(transiciones));
    await seguro("guardarRonda", () => repos.guardarRonda({
      ts, ms: r.ms ?? reloj.ahora() - inicio, bytesRed: r.bytesRed ?? 0, equipos: r.equipos.length, error: null, hueco: false,
    }));
    if (grabarEn) await seguro("grabar", () => grabar(ts, r.equipos));

    const previa = { ultimaExitosaTs: est.ultimaExitosaTs, apsEnLinea: est.apsEnLinea };
    est.ultimaRondaTs = Math.max(est.ultimaRondaTs ?? ts, ts);
    est.ultimaExitosaTs = ts;
    est.ultimoError = null;
    est.apsEnLinea = aps.filter((a) => a.enLinea === true).length;
    contar(ts, false);

    const resultado = await notificar({ ts, hueco: false, error: null, aps, sms, transiciones });
    // Lista corta: la consulta anduvo pero el motor no pudo usarla. En salud y en la base cuenta como hueco.
    if (resultado?.salud === "ceguera") {
      const mensaje = `cnMaestro devolvió ${aps.length} AP, muy pocos para evaluar`;
      est.ultimaExitosaTs = previa.ultimaExitosaTs;
      est.apsEnLinea = previa.apsEnLinea;
      est.ultimoError = { tipo: "lista_corta", mensaje, ts };
      est.huecosHoy++;
      await seguro("marcarRondaHueco", () => repos.marcarRondaHueco(ts, `lista_corta: ${mensaje}`));
    }
    // Aparte de la ronda: una identidad lenta o colgada no hace hueco en los turnos siguientes.
    if (!identidadEnCurso) {
      identidadEnCurso = pedirIdentidad(aps)
        .catch((err) => logger.error({ err }, "Colector: error inesperado en la identidad"))
        .finally(() => { identidadEnCurso = null; });
    }
  }

  async function ejecutar(ts) {
    if (procesando || consultasVivas > 0) {
      await registrarHueco(ts, "La ronda anterior sigue en curso: se saltea este turno", null, 0, undefined, { salteada: true });
      return;
    }
    procesando = ronda(ts).catch((err) => logger.error({ err }, "Colector: error inesperado en la ronda"));
    try { await procesando; } finally { procesando = null; }
  }

  function programar(ts) {
    timer = reloj.setTimeout(tick, ts - reloj.ahora());
  }

  async function tick() {
    if (detenido) return;
    const ts = Math.round(reloj.ahora() / INTERVALO_MS) * INTERVALO_MS;
    programar(ts + INTERVALO_MS);
    await ejecutar(ts);
  }

  return {
    iniciar() {
      if (!detenido) return;
      detenido = false;
      programar((Math.floor(reloj.ahora() / INTERVALO_MS) + 1) * INTERVALO_MS);
    },

    async detener() {
      detenido = true;
      if (timer) reloj.clearTimeout(timer);
      timer = null;
      if (procesando) await procesando;
    },

    estado() {
      const hoy = Math.floor(reloj.ahora() / DIA_MS) === est.dia;
      return { ...est, rondasHoy: hoy ? est.rondasHoy : 0, huecosHoy: hoy ? est.huecosHoy : 0 };
    },
  };
}
