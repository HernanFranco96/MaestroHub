// Lectura de las rondas crudas grabadas por el colector (ronda-<ts>.json.gz con { ts, equipos }).
import fs from "node:fs/promises";
import path from "node:path";
import zlib from "node:zlib";
import { promisify } from "node:util";
import { smsPorAp } from "../alarmas/extraer.js";

const gunzip = promisify(zlib.gunzip);
const gzip = promisify(zlib.gzip);
export const ARCHIVO_RONDA = /^ronda-(\d+)\.json\.gz$/;

// ts (ms epoch) de los archivos de ronda con desde <= ts <= hasta, ordenados. Directorio inexistente: [].
export async function listarRondas(dir, desde, hasta) {
  let nombres;
  try { nombres = await fs.readdir(dir); } catch (e) {
    if (e?.code === "ENOENT" || e?.code === "ENOTDIR") return [];
    throw e;
  }
  const lista = [];
  for (const nombre of nombres) {
    const m = ARCHIVO_RONDA.exec(nombre);
    if (!m) continue;
    const ts = Number(m[1]);
    if (ts >= desde && ts <= hasta) lista.push(ts);
  }
  return lista.sort((a, b) => a - b);
}

// { ts, equipos } o null si falta, está truncada o no es JSON válido. Nunca lanza.
export async function leerRonda(dir, ts) {
  try {
    const dato = JSON.parse((await gunzip(await fs.readFile(path.join(dir, `ronda-${ts}.json.gz`)))).toString());
    if (!dato || typeof dato !== "object" || !Array.isArray(dato.equipos)) return null;
    return { ts: dato.ts, equipos: dato.equipos };
  } catch { return null; }
}

// Índice de la ronda para las alarmas (indice-<ts>.json.gz con { ts, porAp }, ver alarmas/extraer.js smsPorAp): solo los
// datos de radio de cada SM agrupados por AP, unas 10 veces más chico que la ronda. Lo graba el colector junto a la ronda.
export const archivoIndice = (ts) => `indice-${ts}.json.gz`;
export async function escribirIndice(dir, ts, equipos) {
  await fs.writeFile(path.join(dir, archivoIndice(ts)), await gzip(JSON.stringify({ ts, porAp: smsPorAp({ equipos }) })));
}

// Los SM por AP de la ronda ts: del índice si está; si falta o no se puede leer (rondas grabadas antes del índice), de la
// ronda entera. null si no hay ninguno de los dos. Nunca lanza.
export async function leerSmsPorAp(dir, ts) {
  try {
    const dato = JSON.parse((await gunzip(await fs.readFile(path.join(dir, archivoIndice(ts))))).toString());
    if (dato && typeof dato === "object" && dato.porAp && typeof dato.porAp === "object") return dato.porAp;
  } catch { /* sin índice: se usa la ronda entera */ }
  const ronda = await leerRonda(dir, ts);
  return ronda ? smsPorAp(ronda) : null;
}
