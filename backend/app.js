import dotenv from "dotenv";

import express from "express";
import http from "http";
import cors from "cors";

dotenv.config();

import { conectarDB } from "./src/config/db.js";
import indexRoutes from "./src/routes/index.routes.js";
import apRoutes from "./src/routes/aps.routes.js";
import configRoutes from "./src/routes/config.routes.js";
import { requireApiKey } from "./src/middlewares/apiKey.middleware.js";
import { iniciarCronCapturas } from "./src/jobs/capturas.job.js";
import { initSocket } from "./src/services/socket.service.js";
import { cargarConfig } from "./src/repositories/config.repository.js";
import logger from "./src/lib/logger.js";

const PORT = process.env.PORT || 3000;
const HOST = process.env.HOST || "0.0.0.0";

await conectarDB();

// Perfiles de alarma y APs excluidos: se cargan una vez al arrancar (y luego
// una vez por ronda de captura, ver jobs/capturas.job.js) para permitir
// ajustarlos vía PUT /api/config/* sin necesidad de redeploy.
await cargarConfig();

const app = express();
const server = http.createServer(app);

// Inicializamos el servicio de WebSockets
const io = initSocket(server);

app.use(cors());
app.use(express.json());

// Autenticación opcional por API key (ver middlewares/apiKey.middleware.js):
// sólo se exige si se define la variable de entorno API_KEY.
app.use("/api", requireApiKey);

app.use("/api", indexRoutes);
app.use("/api", apRoutes);
app.use("/api", configRoutes);

app.set("io", io);

iniciarCronCapturas();

server.listen(PORT, HOST, () => {
  logger.info(`API y WebSockets escuchando en puerto ${PORT}`);
});
