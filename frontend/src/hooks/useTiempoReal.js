import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { io } from "socket.io-client";
import { aplicarAlarma } from "../utils/grilla.js";
import { aplicarRonda, fusionarFoto } from "../utils/fusion.js";
import { crearRecargaAgrupada } from "../utils/recargaAgrupada.js";
import { rondaPideRecarga } from "../utils/ahoraNoc.js";
import { edadSegundos, estadoFrescura } from "../utils/frescura.js";
import { avisarSinSesion, pedirJson } from "./useApi.js";

// Estado en vivo: al conectar (y al reconectar) pide /api/ahora y reemplaza todo lo que tenía; luego aplica los
// cambios que llegan por socket. El tamaño no crece: la grilla mantiene su ventana y las alarmas se reemplazan
// por id en cada recarga. Al desmontar cierra el socket y cancela el pedido en curso.
// ronda: { ultimaTs, hueco, ceguera, resumen, salud, grilla, sinContactoProlongado } o null hasta la primera carga.
// alarmasActivas: vistas del NOC de la última foto (ordenadas por el servidor); alarmas queda para los consumidores viejos.
// alarmasActivasError: la última foto no pudo leer las activas (la lista vacía no es «sin alarmas»).
export function useTiempoReal() {
  const [conectado, setConectado] = useState(false);
  const [ronda, setRonda] = useState(null);
  const [alarmas, setAlarmas] = useState([]);
  const [alarmasActivas, setAlarmasActivas] = useState([]);
  const [alarmasActivasError, setAlarmasActivasError] = useState(false);
  const [error, setError] = useState(null);
  const recargaRef = useRef(null);

  const recargar = useCallback(() => recargaRef.current?.(), []);

  useEffect(() => {
    let vivo = true;
    let control = null;
    let cargando = false;
    let bufer = []; // eventos del socket que llegan mientras se pide la foto
    let intentos = 0;
    let temporizador = null;
    let activas = []; // las de la última foto: deciden si una ronda pide recargar
    let errorActivas = false; // la última foto no pudo leerlas: cada ronda reintenta

    const cargar = async () => {
      clearTimeout(temporizador);
      control?.abort(); // una respuesta de una carga anterior a la ultima reconexion se descarta
      const propio = new AbortController();
      control = propio;
      cargando = true;
      bufer = [];
      try {
        const foto = await pedirJson("/api/ahora", propio.signal);
        if (!vivo || propio.signal.aborted) return;
        const fusion = fusionarFoto(foto, bufer);
        cargando = false;
        bufer = [];
        intentos = 0;
        activas = fusion.alarmasActivas;
        errorActivas = fusion.alarmasActivasError;
        setAlarmas(fusion.alarmas);
        setAlarmasActivas(fusion.alarmasActivas);
        setAlarmasActivasError(fusion.alarmasActivasError);
        setRonda(fusion.ronda);
        setError(null);
      } catch (err) {
        if (err?.name === "AbortError" || !vivo || propio.signal.aborted) return;
        cargando = false;
        bufer = [];
        setError(err);
        if (err?.tipo === "sin_sesion") return; // la interfaz va a /entrar; no hay nada que reintentar
        // Con el socket conectado no habra otra conexion que dispare la recarga: reintenta con espera creciente.
        if (socket.connected) {
          temporizador = setTimeout(cargar, Math.min(30000, 1000 * 2 ** intentos));
          intentos += 1;
        }
      }
    };
    recargaRef.current = cargar;
    // La gravedad de cada AP no viaja en el delta: tras una alarma se vuelve a pedir la foto, una vez cada 3 s como máximo.
    // Con alarmas activas también tras cada ronda, para que sus clientes «antes → ahora» sigan al día (mismo agrupador).
    const recargaPorAlarma = crearRecargaAgrupada(() => { if (vivo) cargar(); }, 3000);

    // Solo websocket: el polling de Socket.IO no lleva Origin ni Sec-Fetch-Site por HTTP+IP y el backend lo rechaza (ver sockets.js).
    const socket = io(import.meta.env.VITE_SOCKET_URL || undefined, { transports: ["websocket"] });
    socket.on("connect", () => {
      setConectado(true);
      intentos = 0;
      cargar();
    });
    socket.on("disconnect", () => {
      setConectado(false);
      clearTimeout(temporizador);
    });
    // Sin sesión el servidor rechaza el apretón ("sin_sesion") o corta el socket ("sesion_vencida"): no se reconecta
    // en bucle; se avisa y la interfaz lleva a /entrar.
    const sinSesion = () => {
      setConectado(false);
      clearTimeout(temporizador);
      socket.disconnect();
      avisarSinSesion();
    };
    socket.on("connect_error", (err) => {
      if (err?.message === "sin_sesion") sinSesion();
      else setConectado(false);
    });
    socket.on("sesion_vencida", sinSesion);
    socket.on("ronda", (r) => {
      if (!r || typeof r !== "object") return;
      if (cargando) bufer.push({ tipo: "ronda", datos: r });
      else {
        setRonda((previa) => aplicarRonda(previa, r));
        if (rondaPideRecarga(activas, r, errorActivas)) recargaPorAlarma.pedir();
      }
    });
    socket.on("alarma", (a) => {
      if (!a || typeof a !== "object" || a.id == null) return;
      if (cargando) bufer.push({ tipo: "alarma", datos: a });
      else {
        setAlarmas((lista) => aplicarAlarma(lista, a));
        recargaPorAlarma.pedir();
      }
    });

    return () => {
      vivo = false;
      clearTimeout(temporizador);
      recargaPorAlarma.cancelar();
      control?.abort();
      recargaRef.current = null;
      socket.removeAllListeners();
      socket.disconnect();
    };
  }, []);

  return { conectado, ronda, alarmas, alarmasActivas, alarmasActivasError, error, recargar };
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

// Solo el nombre del estado de frescura ("vigente" | "demorado" | "sin_datos"). Se calcula en el propio render (sin
// destello al cambiar ultimaTs o la conexión); cada segundo se revisa y solo se vuelve a dibujar si el valor cambió.
export function useEstadoFrescura(ultimaTs, conectado) {
  const actual = estadoFrescura(ultimaTs, Date.now(), conectado);
  const [, redibujar] = useReducer((n) => n + 1, 0);
  const mostrado = useRef(actual);
  useEffect(() => {
    mostrado.current = actual;
  });
  useEffect(() => {
    const id = setInterval(() => {
      if (estadoFrescura(ultimaTs, Date.now(), conectado) !== mostrado.current) redibujar();
    }, 1000);
    return () => clearInterval(id);
  }, [ultimaTs, conectado]);
  return actual;
}
