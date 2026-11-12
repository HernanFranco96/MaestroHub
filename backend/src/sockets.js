// Publica al navegador los cambios de cada ronda y de las alarmas. No manda estado al conectar: el cliente lo pide
// por REST (/api/ahora). Sin `cors`: el navegador llega desde el mismo origen por Nginx (en desarrollo, por el proxy de Vite).
// Solo conecta quien trae la cookie de una sesión válida; cada 60 s se revalidan las conectadas y la que venció
// (o cuyo usuario se desactivó) recibe `sesion_vencida` y se desconecta. El handshake tiene que venir de este
// mismo origen (Origin o Sec-Fetch-Site), para que una página de otro puerto del host no lea los datos.
import { Server } from "socket.io";
import { COOKIE, leerCookie, mismoOrigen } from "./auth/sesiones.js";
import loggerPorDefecto from "./config/logger.js";

const EVENTOS = new Set(["ronda", "alarma"]);
const REVALIDAR_MS = 60000;

export function crearSockets(server, {
  leerSesion, logger = loggerPorDefecto, programar = setInterval, cancelar = clearInterval,
} = {}) {
  if (typeof leerSesion !== "function") throw new Error("crearSockets necesita leerSesion");
  const io = new Server(server, { serveClient: false, allowRequest: (req, cb) => cb(null, mismoOrigen(req.headers)) });

  io.use(async (socket, next) => {
    try {
      const token = leerCookie(socket.handshake.headers.cookie, COOKIE);
      const sesion = token ? await leerSesion(token) : null;
      if (!sesion) return next(new Error("sin_sesion"));
      socket.data.token = token;
      socket.data.usuario = sesion;
      return next();
    } catch (err) {
      logger.error({ err }, "Sockets: no se pudo leer la sesión");
      return next(new Error("error_interno"));
    }
  });

  async function revalidar() {
    for (const socket of io.of("/").sockets.values()) {
      let sesion;
      try {
        sesion = await leerSesion(socket.data.token);
      } catch (err) {
        logger.warn({ err }, "Sockets: no se pudo revalidar la sesión; sigue conectada hasta la próxima");
        continue;
      }
      if (!sesion) {
        socket.emit("sesion_vencida");
        socket.disconnect(true);
      } else {
        socket.data.usuario = sesion;
      }
    }
  }
  const temporizador = programar(() => revalidar().catch((err) => logger.error({ err }, "Sockets: error al revalidar")), REVALIDAR_MS);
  temporizador?.unref?.();

  return {
    publicar(evento, datos) {
      if (!EVENTOS.has(evento)) return;
      io.emit(evento, datos);
    },
    revalidar,
    // Desconecta a los clientes y cierra también el servidor HTTP.
    cerrar: () => new Promise((resolve) => { cancelar(temporizador); io.close(() => resolve()); }),
  };
}
