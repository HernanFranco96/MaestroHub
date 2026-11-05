import { useCallback, useEffect, useRef, useState } from "react";
import { io } from "socket.io-client";
import { aplicarAlarma, aplicarDelta } from "../utils/grilla.js";
import { edadSegundos, estadoFrescura } from "../utils/frescura.js";
import { pedirJson } from "./useApi.js";

// Estado en vivo: al conectar (y al reconectar) pide /api/ahora y reemplaza todo lo que tenía; luego aplica los
// cambios que llegan por socket. El tamaño no crece: la grilla mantiene su ventana y las alarmas se reemplazan
// por id en cada recarga. Al desmontar cierra el socket y cancela el pedido en curso.
// ronda: { ultimaTs, hueco, ceguera, resumen, salud, grilla, sinContactoProlongado } o null hasta la primera carga.
export function useTiempoReal() {
  const [conectado, setConectado] = useState(false);
  const [ronda, setRonda] = useState(null);
  const [alarmas, setAlarmas] = useState([]);
  const [error, setError] = useState(null);
  const recargaRef = useRef(null);

  const recargar = useCallback(() => recargaRef.current?.(), []);

  useEffect(() => {
    let vivo = true;
    let control = null;

    const cargar = async () => {
      control?.abort();
      const propio = new AbortController();
      control = propio;
      try {
        const ahora = await pedirJson("/api/ahora", propio.signal);
        if (!vivo || propio.signal.aborted) return;
        setAlarmas(Array.isArray(ahora.alarmas) ? ahora.alarmas : []);
        setRonda({
          ultimaTs: ahora.salud?.ultimaExitosaTs ?? null,
          hueco: false,
          ceguera: false,
          resumen: ahora.resumen ?? null,
          salud: ahora.salud ?? null,
          grilla: ahora.grilla ?? null,
          sinContactoProlongado: ahora.sinContactoProlongado ?? [],
        });
        setError(null);
      } catch (err) {
        if (err?.name === "AbortError" || !vivo) return;
        setError(err);
      }
    };
    recargaRef.current = cargar;

    const socket = io(import.meta.env.VITE_SOCKET_URL || undefined);
    socket.on("connect", () => {
      setConectado(true);
      cargar();
    });
    socket.on("disconnect", () => setConectado(false));
    socket.on("connect_error", () => setConectado(false));
    socket.on("ronda", (r) => {
      if (!r || typeof r !== "object") return;
      setRonda((previa) => {
        if (!previa) return previa; // todavía no hay estado base: lo trae la recarga
        const conDatos = r.hueco !== true;
        return {
          ...previa,
          ultimaTs: conDatos && typeof r.ts === "number" ? r.ts : previa.ultimaTs,
          hueco: r.hueco === true,
          ceguera: r.ceguera === true,
          resumen: r.resumen ?? previa.resumen,
          grilla: conDatos ? aplicarDelta(previa.grilla, r.deltaGrilla, r.ts) : previa.grilla,
        };
      });
    });
    socket.on("alarma", (a) => {
      if (a && typeof a === "object" && a.id != null) setAlarmas((lista) => aplicarAlarma(lista, a));
    });

    return () => {
      vivo = false;
      control?.abort();
      recargaRef.current = null;
      socket.removeAllListeners();
      socket.disconnect();
    };
  }, []);

  return { conectado, ronda, alarmas, error, recargar };
}

// Frescura del último dato, recalculada cada segundo y cada vez que cambia la conexión.
// Está aparte para que solo se vuelva a dibujar quien la usa (la barra), no toda la pantalla.
export function useFrescura(ultimaTs, conectado) {
  const [ahora, setAhora] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setAhora(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  return { estado: estadoFrescura(ultimaTs, ahora, conectado), edadS: edadSegundos(ultimaTs, ahora) };
}
