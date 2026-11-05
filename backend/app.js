import fs from "node:fs";
import express from "express";
import mongoose from "mongoose";

import { conectarDB } from "./src/config/db.js";
import logger from "./src/config/logger.js";
import { crearCliente } from "./src/colector/clienteCnMaestro.js";
import { crearColector } from "./src/colector/colector.js";
import * as repos from "./src/repos/muestras.js";
import { crearRutaSalud } from "./src/rutas/salud.js";

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || "0.0.0.0";

const faltan = ["MONGO_URI", "CNMAESTRO_HOST", "CNMAESTRO_USER", "CNMAESTRO_PASS", "CNMAESTRO_CERT_PATH"].filter((n) => !process.env[n]);
if (faltan.length) {
  logger.error(`Faltan variables de entorno: ${faltan.join(", ")}`);
  process.exit(1);
}

let cliente;
try {
  cliente = crearCliente({
    host: process.env.CNMAESTRO_HOST,
    usuario: process.env.CNMAESTRO_USER,
    clave: process.env.CNMAESTRO_PASS,
    certPem: fs.readFileSync(process.env.CNMAESTRO_CERT_PATH),
  });
} catch (err) {
  logger.error({ err }, "No se pudo leer el certificado fijado de cnMaestro");
  process.exit(1);
}

await conectarDB();
await repos.asegurarIndices();

const colector = crearColector({ cliente, repos, grabarEn: process.env.GRABAR_RONDAS || undefined });

const app = express();
app.disable("x-powered-by");
app.get("/api", (_req, res) => res.json({ status: "ok" })); // healthcheck de Docker
app.use("/api", crearRutaSalud({ colector, repos }));

const server = app.listen(PORT, HOST, () => {
  logger.info(`API escuchando en ${HOST}:${PORT}`);
  colector.iniciar();
});

let cerrando = false;
async function cerrar(senal) {
  if (cerrando) return;
  cerrando = true;
  logger.info(`${senal}: deteniendo colector y cerrando conexiones`);
  // docker stop da 10 s: no se espera más de 3 s a la ronda en curso.
  await Promise.race([colector.detener(), new Promise((r) => setTimeout(r, 3000))]);
  server.close();
  await mongoose.disconnect().catch(() => {});
  process.exit(0);
}
process.on("SIGTERM", () => cerrar("SIGTERM"));
process.on("SIGINT", () => cerrar("SIGINT"));
