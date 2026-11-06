import fs from "node:fs";
import http from "node:http";
import express from "express";
import mongoose from "mongoose";

import { conectarDB } from "./src/config/db.js";
import logger from "./src/config/logger.js";
import { crearCliente } from "./src/colector/clienteCnMaestro.js";
import { crearColector } from "./src/colector/colector.js";
import { crearAnilloSm } from "./src/colector/anilloSm.js";
import { crearMotor } from "./src/motor/motor.js";
import { umbrales } from "./src/config/umbrales.js";
import { crearServicioConfig } from "./src/config/servicioConfig.js";
import * as reposConfig from "./src/repos/config.js";
import { crearRutaConfig } from "./src/rutas/config.js";
import * as repos from "./src/repos/muestras.js";
import * as reposEventos from "./src/repos/eventos.js";
import * as reposLecturas from "./src/repos/lecturas.js";
import { crearRutaSalud } from "./src/rutas/salud.js";
import { crearRutaAhora, publicarInvalidando, rondaInvalidando } from "./src/rutas/ahora.js";
import { crearRutaEventos } from "./src/rutas/eventos.js";
import { crearRutaAps } from "./src/rutas/aps.js";
import { crearRutaReportes } from "./src/rutas/reportes.js";
import { crearSockets } from "./src/sockets.js";

const PORT = Number(process.env.PORT) || 3000;
// Fuera de Docker solo escucha en local; compose fija HOST=0.0.0.0 porque dentro del contenedor tiene que atender en todas las interfaces.
const HOST = process.env.HOST || "127.0.0.1";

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
await reposConfig.asegurarIndicesConfig();

const anillo = crearAnilloSm(10);
const app = express();
const server = http.createServer(app);
const sockets = crearSockets(server);
let rutaAhora = null; // se crea después del motor: se usa recién al publicar o al terminar una ronda
const invalidarAhora = () => rutaAhora?.invalidar();
const publicar = publicarInvalidando((evento, datos) => sockets.publicar(evento, datos), invalidarAhora);
const servicioConfig = crearServicioConfig({ repos: reposConfig });
const motor = crearMotor({ repos: { ...repos, ...reposEventos }, umbrales, leerConfig: servicioConfig.obtener, publicar, anillo });
try {
  await motor.reconstruir();
} catch (err) {
  // restart: unless-stopped lo reintenta; seguir sin estado pisaría el estado bueno.
  logger.error({ err }, "No se pudo leer el estado del motor al arrancar");
  process.exit(1);
}

const colector = crearColector({
  cliente, repos, anillo, alRonda: rondaInvalidando(motor.procesarRonda, invalidarAhora), grabarEn: process.env.GRABAR_RONDAS || undefined,
});

app.disable("x-powered-by");
app.get("/api", (_req, res) => res.json({ status: "ok" })); // healthcheck de Docker
app.use("/api", crearRutaSalud({ colector, repos }));
const reposRutas = { ...repos, ...reposEventos, ...reposLecturas };
rutaAhora = crearRutaAhora({ repos: reposRutas, colector, leerConfig: servicioConfig.obtener });
app.use("/api", rutaAhora);
app.use("/api", crearRutaEventos({ repos: reposRutas, motor, anillo, alCambiar: rutaAhora.invalidar }));
app.use("/api", crearRutaAps({ repos: reposRutas }));
app.use("/api", crearRutaReportes({ repos: reposRutas }));
app.use("/api", crearRutaConfig({ repos: reposConfig, servicio: servicioConfig, alCambiar: rutaAhora.invalidar }));

server.listen(PORT, HOST, () => {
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
  await sockets.cerrar(); // desconecta a los clientes y cierra el servidor HTTP
  await mongoose.disconnect().catch(() => {});
  process.exit(0);
}
process.on("SIGTERM", () => cerrar("SIGTERM"));
process.on("SIGINT", () => cerrar("SIGINT"));
