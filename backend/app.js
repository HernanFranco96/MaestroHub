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
import { crearRutaCopias } from "./src/rutas/copias.js";
import { crearRutaConfig } from "./src/rutas/config.js";
import * as repos from "./src/repos/muestras.js";
import * as reposEventos from "./src/repos/eventos.js";
import * as reposLecturas from "./src/repos/lecturas.js";
import { crearRutaSalud } from "./src/rutas/salud.js";
import { crearRutaAhora, publicarInvalidando, rondaInvalidando } from "./src/rutas/ahora.js";
import { crearRutaEventos } from "./src/rutas/eventos.js";
import { crearRutaAlarmas } from "./src/rutas/alarmas.js";
import { crearRutaAps } from "./src/rutas/aps.js";
import { crearRutaReportes } from "./src/rutas/reportes.js";
import { crearSockets } from "./src/sockets.js";
import { asegurarIndicesUsuarios } from "./src/repos/usuarios.js";
import { asegurarIndicesSesiones } from "./src/repos/sesiones.js";
import { crearSesiones, exigirMismoOrigen } from "./src/auth/sesiones.js";
import { crearRutaSesion } from "./src/rutas/sesion.js";
import { crearRutaUsuarios } from "./src/rutas/usuarios.js";
import * as reposAlarmas from "./src/repos/alarmas.js";
import * as reposVistas from "./src/repos/vistas.js";
import * as reposReportesNoc from "./src/repos/reportesNoc.js";
import { crearArmadorAlarmas } from "./src/alarmas/armador.js";
import { crearRetencionAlarmas } from "./src/alarmas/retencion.js";
import { crearDiscord } from "./src/avisos/discord.js";
import { crearAvisador, rondaConAvisos } from "./src/avisos/avisador.js";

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
await asegurarIndicesUsuarios();
await asegurarIndicesSesiones();
await reposAlarmas.asegurarIndicesAlarmas();
await reposVistas.asegurarIndicesVistas();

const anillo = crearAnilloSm(10);
const app = express();
const server = http.createServer(app);
const sesiones = crearSesiones();
const sockets = crearSockets(server, { leerSesion: sesiones.leerSesion });
let rutaAhora = null; // se crea después del motor: se usa recién al publicar o al terminar una ronda
const invalidarAhora = () => rutaAhora?.invalidar();
const publicar = publicarInvalidando((evento, datos) => sockets.publicar(evento, datos), invalidarAhora);
const servicioConfig = crearServicioConfig({ repos: reposConfig });
// Vistas de alarmas: la lista negra y la hora se suman acá. El motor, además, rearma las que siguen activas en cada ronda
// (para que el tiempo y la gravedad no queden viejos); las rutas solo la unidad que tocó el operador.
const excluidosVistas = async () => new Set(((await servicioConfig.obtener()).excluidos ?? []).map((m) => String(m).toUpperCase()));
const refrescarVistasDe = async (args) => reposVistas.refrescarVistas({ ...args, excluidos: await excluidosVistas(), ahora: Date.now() });
// Los de idsActivos ya son unidades: van aparte para no resolverlos de nuevo con unidadDe.
const refrescarVistasMotor = async (args) => refrescarVistasDe({ ...args, unidades: await reposVistas.idsActivos() });
const motor = crearMotor({ repos: { ...repos, ...reposEventos }, umbrales, leerConfig: servicioConfig.obtener, publicar, anillo, refrescarVistas: refrescarVistasMotor });
try {
  await motor.reconstruir();
} catch (err) {
  // restart: unless-stopped lo reintenta; seguir sin estado pisaría el estado bueno.
  logger.error({ err }, "No se pudo leer el estado del motor al arrancar");
  process.exit(1);
}

if (!process.env.GRABAR_RONDAS) {
  logger.warn("GRABAR_RONDAS no está definida: no se graban las rondas y las alarmas guardadas quedan sin historia por cliente");
}

// Un webhook mal copiado no puede dejar a Vigía sin arrancar: se avisa en el log y los avisos quedan apagados.
let canalAvisos = null;
try {
  canalAvisos = crearDiscord();
  if (!canalAvisos) logger.warn("Falta DISCORD_WEBHOOK_URL: no se avisa cuando un AP queda en 0 clientes");
} catch (err) {
  logger.error({ err }, "Avisos por Discord apagados");
}
const avisador = canalAvisos && crearAvisador({ canal: canalAvisos, repos: reposEventos, leerConfig: servicioConfig.obtener, url: process.env.AVISOS_URL });

const colector = crearColector({
  cliente, repos, anillo, alRonda: rondaConAvisos(rondaInvalidando(motor.procesarRonda, invalidarAhora), avisador), grabarEn: process.env.GRABAR_RONDAS || undefined,
});

// Alarmas guardadas: su propio temporizador; un error al armarlas nunca llega al colector ni a la ronda.
const armadorAlarmas = crearArmadorAlarmas({
  repos: { ...reposEventos, ...reposLecturas, ...reposAlarmas }, dirRondas: process.env.GRABAR_RONDAS || undefined, logger, leerConfig: servicioConfig.obtener, refrescarVistas: refrescarVistasDe,
});
// Retención: a los 90 días las alarmas cerradas pierden las series y el detalle de clientes (queda el resumen).
const retencionAlarmas = crearRetencionAlarmas({ repos: reposAlarmas, logger });

app.disable("x-powered-by");
// Un solo proxy delante (Nginx, o Vite en desarrollo): req.ip es la IP que vio él, no lo que mande el cliente en
// X-Forwarded-For. Se usa para la espera tras intentos fallidos de entrar.
app.set("trust proxy", 1);
// Toda escritura (incluido entrar) tiene que venir de una página de este mismo origen: 403 si no.
app.use("/api", exigirMismoOrigen);
// Sin sesión: el healthcheck de Docker, la salud del colector y entrar. Todo lo demás de /api exige sesión.
app.get("/api", (_req, res) => res.json({ status: "ok" }));
app.use("/api", crearRutaSalud({ colector, repos }));
app.use("/api", crearRutaSesion({ sesiones }));
app.use("/api", sesiones.exigirSesion);
const reposRutas = { ...repos, ...reposEventos, ...reposLecturas, ...reposAlarmas, ...reposVistas, ...reposReportesNoc };
rutaAhora = crearRutaAhora({ repos: reposRutas, colector, leerConfig: servicioConfig.obtener });
app.use("/api", rutaAhora);
app.use("/api", crearRutaEventos({ repos: reposRutas, motor, anillo, leerConfig: servicioConfig.obtener, alCambiar: rutaAhora.invalidar, refrescarVistas: refrescarVistasDe }));
app.use("/api", crearRutaAlarmas({ repos: reposRutas, leerConfig: servicioConfig.obtener, refrescarVistas: refrescarVistasDe }));
app.use("/api", crearRutaAps({ repos: reposRutas, leerConfig: servicioConfig.obtener }));
app.use("/api", crearRutaReportes({ repos: reposRutas, leerConfig: servicioConfig.obtener }));
app.use("/api", crearRutaConfig({ repos: reposConfig, servicio: servicioConfig, alCambiar: rutaAhora.invalidar })); // PUT: exigirAdmin
app.use("/api", crearRutaCopias()); // exigirAdmin
app.use("/api", crearRutaUsuarios({ sesiones })); // todas sus rutas: exigirAdmin

server.listen(PORT, HOST, () => {
  logger.info(`API escuchando en ${HOST}:${PORT}`);
  colector.iniciar();
  armadorAlarmas.iniciar();
  retencionAlarmas.iniciar();
});

let cerrando = false;
async function cerrar(senal) {
  if (cerrando) return;
  cerrando = true;
  retencionAlarmas.detener();
  logger.info(`${senal}: deteniendo colector y armador de alarmas, y cerrando conexiones`);
  // docker stop da 10 s: no se espera más de 3 s a la ronda en curso.
  await Promise.race([Promise.all([colector.detener(), armadorAlarmas.detener()]), new Promise((r) => setTimeout(r, 3000))]);
  await sockets.cerrar(); // desconecta a los clientes y cierra el servidor HTTP
  await mongoose.disconnect().catch(() => {});
  process.exit(0);
}
process.on("SIGTERM", () => cerrar("SIGTERM"));
process.on("SIGINT", () => cerrar("SIGINT"));
