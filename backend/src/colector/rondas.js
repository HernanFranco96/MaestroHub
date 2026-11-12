// Lectura de las rondas crudas grabadas por el colector (ronda-<ts>.json.gz con { ts, equipos }).
import fs from "node:fs/promises";
import path from "node:path";
import zlib from "node:zlib";
import { promisify } from "node:util";

const gunzip = promisify(zlib.gunzip);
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
