import fs from "node:fs";
import express from "express";
import mongoose from "mongoose";

import { conectarDB } from "./src/config/db.js";
import logger from "./src/config/logger.js";
import { crearCliente } from "./src/colector/clienteCnMaestro.js";
import { crearColector } from "./src/colector/colector.js";
import { crearAnilloSm } from "./src/colector/anilloSm.js";
import { crearMotor } from "./src/motor/motor.js";
import { umbrales } from "./src/config/umbrales.js";
import * as repos from "./src/repos/muestras.js";
import * as reposEventos from "./src/repos/eventos.js";
import * as reposLecturas from "./src/repos/lecturas.js";
import { crearRutaSalud } from "./src/rutas/salud.js";
import { crearRutaAhora } from "./src/rutas/ahora.js";
import { crearRutaEventos } from "./src/rutas/eventos.js";
import { crearRutaAps } from "./src/rutas/aps.js";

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
await reposEventos.asegurarIndicesEventos();

const anillo = crearAnilloSm(10);
// La Tarea 12 pone aquí los sockets.
const publicar = (evento, datos) => logger.debug({ evento, datos }, "Motor: publicar");
const motor = crearMotor({ repos: { ...repos, ...reposEventos }, umbrales, publicar, anillo });
try {
  await motor.reconstruir();
} catch (err) {
  // restart: unless-stopped lo reintenta; seguir sin estado pisaría el estado bueno.
  logger.error({ err }, "No se pudo leer el estado del motor al arrancar");
  process.exit(1);
}

const colector = crearColector({
  cliente, repos, anillo, alRonda: motor.procesarRonda, grabarEn: process.env.GRABAR_RONDAS || undefined,
});

const app = express();
app.disable("x-powered-by");
app.get("/api", (_req, res) => res.json({ status: "ok" })); // healthcheck de Docker
app.use("/api", crearRutaSalud({ colector, repos }));
const reposRutas = { ...repos, ...reposEventos, ...reposLecturas };
const rutaAhora = crearRutaAhora({ repos: reposRutas, colector });
app.use("/api", rutaAhora);
app.use("/api", crearRutaEventos({ repos: reposRutas, motor, alCambiar: rutaAhora.invalidar }));
app.use("/api", crearRutaAps({ repos: reposRutas }));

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
