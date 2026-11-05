// Publica al navegador los cambios de cada ronda y de las alarmas. No manda estado al conectar: el cliente lo pide
// por REST (/api/ahora). Sin `cors`: el navegador llega desde el mismo origen por Nginx (en desarrollo, por el proxy de Vite).
import { Server } from "socket.io";

const EVENTOS = new Set(["ronda", "alarma"]);

export function crearSockets(server) {
  const io = new Server(server, { serveClient: false });
  return {
    publicar(evento, datos) {
      if (!EVENTOS.has(evento)) return;
      io.emit(evento, datos);
    },
    // Desconecta a los clientes y cierra también el servidor HTTP.
    cerrar: () => new Promise((resolve) => { io.close(() => resolve()); }),
  };
}
