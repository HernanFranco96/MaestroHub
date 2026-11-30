// Relleno único de la colección `alarmas_vista` con lo que ya existe (incidentes y eventos sueltos).
//
// Uso (dentro del backend): node scripts/rellenar-vistas.js [--desde 2026-11-10T21:58:00Z]
// Sin --desde recorre todo. Se puede repetir: cada vista se rearma y se reemplaza. Los clientes actuales quedan «sin dato».
import { pathToFileURL } from "node:url";
import mongoose from "mongoose";
import * as reposVistas from "../src/repos/vistas.js";
import * as reposConfig from "../src/repos/config.js";
import { crearServicioConfig } from "../src/config/servicioConfig.js";

const TANDA = 200;
const MAX_IDS = 200000;
const MAX_TIME_MS = 60000;

// Ids de los incidentes y de los eventos sueltos con inicioTs >= desde (los eventos de un incidente los cubre el incidente).
async function leerIdsDeUnidades(desde) {
  const db = mongoose.connection.db;
  const opciones = { projection: { _id: 1 }, limit: MAX_IDS, maxTimeMS: MAX_TIME_MS };
  const incidentes = await db.collection("incidentes").find({ inicioTs: { $gte: desde } }, opciones).toArray();
  const sueltos = await db.collection("eventos")
    .find({ inicioTs: { $gte: desde }, $or: [{ incidenteId: null }, { incidenteId: { $exists: false } }] }, opciones).toArray();
  return [...incidentes, ...sueltos].map((d) => d._id);
}

export async function rellenarVistas({ desde = 0, refrescar, leerIds = leerIdsDeUnidades, excluidos = new Set() } = {}) {
  const inicio = Date.now();
  const refrescarTanda = refrescar ?? ((a) => reposVistas.refrescarVistas({ ...a, excluidos, ahora: Date.now() }));
  const ids = await leerIds(desde);
  for (let i = 0; i < ids.length; i += TANDA) await refrescarTanda({ ids: ids.slice(i, i + TANDA), clientesPorMac: null });
  return { procesadas: ids.length, ms: Date.now() - inicio };
}

function leerDesde(argv) {
  if (!argv.length) return 0;
  const ts = argv[0] === "--desde" ? Date.parse(argv[1]) : NaN;
  if (argv.length !== 2 || !Number.isFinite(ts)) throw new Error("Argumentos inválidos.");
  return ts;
}

async function main() {
  let desde;
  try {
    desde = leerDesde(process.argv.slice(2));
  } catch (e) {
    console.error(`${e.message}\nUso: node scripts/rellenar-vistas.js [--desde <fecha ISO>]`);
    process.exit(1);
  }
  const uri = process.env.MONGO_URI;
  if (!uri) {
    console.error("La variable de entorno MONGO_URI no está definida.");
    process.exit(1);
  }
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000, socketTimeoutMS: 60000 });
  try {
    await reposVistas.asegurarIndicesVistas();
    const cfg = await crearServicioConfig({ repos: reposConfig }).obtener();
    const excluidos = new Set((cfg.excluidos ?? []).map((m) => String(m).toUpperCase()));
    console.log(JSON.stringify(await rellenarVistas({ desde, excluidos })));
  } finally {
    await mongoose.disconnect();
  }
}

// Solo corre como script; al importarlo desde una prueba no conecta nada.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => { console.error(e.message); process.exit(1); });
}
