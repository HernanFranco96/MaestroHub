// Relleno único de alarmas para eventos anteriores al despliegue (las alarmas guardadas solo se arman desde ahí).
//
// Uso (dentro del backend): node scripts/rellenar-alarmas.js --desde 2026-11-10T21:58:00Z [--rondas /rondas]
// Crea la alarma de cada evento con inicioTs >= desde (salvo AP excluidos), arma la parte del AP y, con las rondas que
// queden, la de clientes (completo.clientes: false si faltan). Se puede repetir: no duplica nada.
import mongoose from "mongoose";
import * as reposAlarmas from "../src/repos/alarmas.js";
import * as reposEventos from "../src/repos/eventos.js";
import * as reposLecturas from "../src/repos/lecturas.js";
import * as reposConfig from "../src/repos/config.js";
import { crearServicioConfig } from "../src/config/servicioConfig.js";
import { rellenarAlarmas, leerArgs, lineaResumen } from "../src/alarmas/relleno.js";

async function main() {
  let args;
  try {
    args = leerArgs(process.argv.slice(2));
  } catch (e) {
    console.error(`${e.message}\nUso: node scripts/rellenar-alarmas.js --desde <fecha ISO> [--rondas <directorio>]`);
    process.exit(1);
  }
  const uri = process.env.MONGO_URI;
  if (!uri) {
    console.error("La variable de entorno MONGO_URI no está definida.");
    process.exit(1);
  }
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000, socketTimeoutMS: 60000 });
  try {
    await reposAlarmas.asegurarIndicesAlarmas();
    const servicio = crearServicioConfig({ repos: reposConfig });
    const resumen = await rellenarAlarmas({
      repos: { ...reposEventos, ...reposLecturas, ...reposAlarmas }, dirRondas: args.dirRondas, desdeTs: args.desdeTs, leerConfig: servicio.obtener,
    });
    for (const r of resumen) console.log(lineaResumen(r));
    console.log(`${resumen.length} alarma(s) en el rango.`);
  } finally {
    await mongoose.disconnect();
  }
}

main().catch((e) => { console.error(e.message); process.exit(1); });
