// Reproduce una grabación (fixture) por todo el camino real: normalizarRonda -> repos reales (Mongo de prueba)
// -> crearMotor. Mismo orden que el colector: guardarEstados, guardarMetricasNuevas, guardarTransiciones,
// guardarRonda y recién entonces el motor; la identidad se carga tras la primera ronda, como en el colector.
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import mongoose from "mongoose";
import * as repoMuestras from "../src/repos/muestras.js";
import * as repoEventos from "../src/repos/eventos.js";
import { crearMotor } from "../src/motor/motor.js";
import { crearAnilloSm } from "../src/colector/anilloSm.js";
import { normalizarIdentidad, normalizarRonda } from "../src/colector/normalizar.js";
import { umbrales } from "../src/config/umbrales.js";

const AQUI = path.dirname(fileURLToPath(import.meta.url));

export async function reproducir(nombre, { umbralesPrueba = umbrales } = {}) {
  const fixture = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(AQUI, "fixtures", nombre))));
  const db = mongoose.connection.db;
  await db.dropDatabase();
  await repoMuestras.asegurarIndices();
  await repoEventos.asegurarIndicesEventos();

  let llamadas = 0;
  const contar = (fn) => (...a) => { llamadas++; return fn(...a); };
  const repos = Object.fromEntries(Object.entries({ ...repoMuestras, ...repoEventos }).map(([k, f]) => [k, typeof f === "function" ? contar(f) : f]));
  let operaciones = 0;
  mongoose.set("debug", () => { operaciones++; });

  const errores = [];
  const logger = { info() {}, warn() {}, debug() {}, error: (...a) => errores.push(a) };
  const publicados = [];
  const anillo = crearAnilloSm(10);
  const motor = crearMotor({
    repos, umbrales: umbralesPrueba, anillo, logger, esperaReintentoMs: 1,
    publicar: (ev, d) => { publicados.push([ev, d]); },
  });
  await motor.reconstruir();

  const ultimoEnLinea = new Map();
  const detectarTransiciones = (ts, sms) => { // igual que el colector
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
  };

  const rondas = [];
  let previoTs = null;
  for (const [i, { ts, equipos }] of fixture.rondas.entries()) {
    const { aps, sms } = normalizarRonda(equipos, ts);
    for (const ap of aps) ap.ts = ts;
    for (const sm of sms) { sm.ts = ts; anillo.agregar(sm); }
    const transiciones = detectarTransiciones(ts, sms);
    await repos.guardarEstados(ts, aps);
    await repos.guardarMetricasNuevas(aps, anillo.agregadosPorAp());
    await repos.guardarTransiciones(transiciones);
    await repos.guardarRonda({ ts, ms: 0, bytesRed: 0, equipos: equipos.length, error: null, hueco: false });

    const l0 = llamadas, o0 = operaciones, t0 = performance.now();
    await motor.procesarRonda({ ts, hueco: false, error: null, aps, sms, transiciones, huecoMs: previoTs == null ? 0 : ts - previoTs });
    rondas.push({ i, ts, ms: performance.now() - t0, llamadas: llamadas - l0, operaciones: operaciones - o0, aps: aps.length, sms: sms.length, transiciones: transiciones.length });
    previoTs = ts;
    if (i === 0) await repos.guardarIdentidades(normalizarIdentidad(equipos));
  }
  await motor.esperarTareas();
  mongoose.set("debug", false);

  const eventos = await db.collection("eventos").find({}).sort({ inicioTs: 1 }).toArray();
  const incidentes = await db.collection("incidentes").find({}).sort({ inicioTs: 1 }).toArray();
  return {
    eventos, incidentes, errores, rondas, publicados, afectados: fixture.afectados, rondasTs: fixture.rondas.map((r) => r.ts),
    alarmas: publicados.filter(([e]) => e === "alarma").map(([, d]) => d),
    rondasCeguera: publicados.filter(([e, d]) => e === "ronda" && d.ceguera).length,
    eventosDe: (torre) => eventos.filter((e) => e.torre === torre),
  };
}
