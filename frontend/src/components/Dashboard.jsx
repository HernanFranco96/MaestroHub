import React, { useEffect, useState } from "react";
import { io } from "socket.io-client";
import { getDevices, getMetrics, getEvents, getEventsResumen } from "../services/api";
import EventTable from "../components/EventTable";
import {
  toTimestamp,
  formatearFecha,
  obtenerCategoria,
  obtenerIconoEvento,
  obtenerEstiloEstado,
} from "../utils/eventos";

const LIMITE_EVENTOS_POR_PAGINA = 150;

function ordenarPorInicioDesc(eventos) {
  return [...eventos].sort(
    (a, b) => toTimestamp(b.inicio) - toTimestamp(a.inicio),
  );
}

// Combina eventos ya cargados con una tanda nueva (llegada por socket o por
// "cargar más"): actualiza los que ya existían (por _id) y agrega los que
// son nuevos, sin perder los que sólo están disponibles porque el usuario
// pidió páginas anteriores con "Cargar más eventos".
function mezclarEventos(actuales, entrantes) {
  const mapa = new Map(actuales.map((ev) => [ev._id, ev]));
  for (const ev of entrantes) {
    if (ev._id) mapa.set(ev._id, ev);
  }
  return ordenarPorInicioDesc([...mapa.values()]);
}

export default function Dashboard() {
  const [devices, setDevices] = useState([]);
  const [metrics, setMetrics] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [resumen, setResumen] = useState({ counts: {}, tipos: [] });
  const [nuevosEventosIds, setNuevosEventosIds] = useState(new Set());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [filtroTipo, setFiltroTipo] = useState("TODOS");
  const [filtroCategoria, setFiltroCategoria] = useState("TODAS");
  const [paginaEventos, setPaginaEventos] = useState({ page: 1, pages: 1 });
  const [cargandoMas, setCargandoMas] = useState(false);

  async function cargarDatosIniciales() {
    try {
      setError(null);

      const [devicesRes, metricsRes, eventsRes, resumenRes] = await Promise.all([
        getDevices(),
        getMetrics(),
        getEvents({ page: 1, limit: LIMITE_EVENTOS_POR_PAGINA }),
        getEventsResumen(),
      ]);

      setDevices(devicesRes || []);
      setMetrics(metricsRes || []);
      setNotifications(ordenarPorInicioDesc(eventsRes?.items || []));
      setPaginaEventos({ page: eventsRes?.page || 1, pages: eventsRes?.pages || 1 });
      setResumen(resumenRes || { counts: {}, tipos: [] });
    } catch (err) {
      console.error("Error cargando dashboard:", err);
      setError(
        "No se pudieron cargar los datos del panel. Verificá la conexión con el servidor.",
      );
    } finally {
      setLoading(false);
    }
  }

  async function cargarMasEventos() {
    if (cargandoMas || paginaEventos.page >= paginaEventos.pages) return;

    setCargandoMas(true);
    try {
      const siguiente = paginaEventos.page + 1;
      const eventsRes = await getEvents({
        page: siguiente,
        limit: LIMITE_EVENTOS_POR_PAGINA,
      });

      setNotifications((prev) => mezclarEventos(prev, eventsRes?.items || []));
      setPaginaEventos({ page: eventsRes?.page || siguiente, pages: eventsRes?.pages || 1 });
    } catch (err) {
      console.error("Error cargando más eventos:", err);
    } finally {
      setCargandoMas(false);
    }
  }

  useEffect(() => {
    const socket = io(import.meta.env.VITE_SOCKET_URL || undefined, {
      transports: ["websocket"],
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1000,
      // Backoff exponencial (hasta 30s) en vez de reintentar cada 1s de
      // forma indefinida si el backend queda caído por un rato largo.
      reconnectionDelayMax: 30000,
      auth: import.meta.env.VITE_API_KEY
        ? { apiKey: import.meta.env.VITE_API_KEY }
        : undefined,
    });

    cargarDatosIniciales();

    socket.on("connect", () => {
      console.log("🟢 Conectado al servidor de WebSockets con ID:", socket.id);
    });

    socket.on("connect_error", (err) => {
      console.error("🔴 Error de conexión en socket:", err);
    });

    socket.on("actualizacion-dispositivos", (data) => {
      console.log("📥 Datos en tiempo real recibidos del backend via socket");

      if (data.devices) {
        setDevices(data.devices);
      }
      if (data.metrics) {
        setMetrics(data.metrics);
      }
      if (data.resumenEventos) {
        setResumen(data.resumenEventos);
      }
      if (data.events) {
        setNotifications((prevNotifications) => {
          const idsAnteriores = new Set(prevNotifications.map((n) => n._id));
          const nuevosIds = new Set(
            data.events
              .filter((ev) => ev._id && !idsAnteriores.has(ev._id))
              .map((ev) => ev._id),
          );

          setNuevosEventosIds(nuevosIds);
          return mezclarEventos(prevNotifications, data.events);
        });
      }
    });

    return () => {
      socket.off("connect");
      socket.off("connect_error");
      socket.off("actualizacion-dispositivos");
      socket.disconnect();
    };
  }, []);

  // Extraer tipos de eventos disponibles: preferimos el resumen del servidor
  // (calculado sobre toda la colección) y sólo si todavía no llegó, se
  // deriva de lo que haya cargado hasta el momento.
  const tiposDisponibles = [
    "TODOS",
    ...(resumen.tipos?.length
      ? resumen.tipos
      : [...new Set(notifications.map((ev) => ev.tipo).filter(Boolean))]),
  ];

  // 1. APLICAR FILTROS (la búsqueda por texto vive en el estado interno de
  // EventTable; acá sólo se filtra por tipo/categoría antes de repartir los
  // eventos entre la tabla de INFO y la de alarmas)
  const eventosFiltrados = notifications.filter((ev) => {
    const tipoMatch = filtroTipo === "TODOS" || ev.tipo === filtroTipo;

    const categoriaMatch =
      filtroCategoria === "TODAS" ||
      obtenerCategoria(ev.tipo) === filtroCategoria;

    return tipoMatch && categoriaMatch;
  });

  if (loading) {
    return (
      <div className="flex flex-col justify-center items-center h-screen bg-slate-900 text-slate-300 font-medium space-y-4">
        <div className="w-8 h-8 border-4 border-indigo-500 border-t-transparent rounded-full animate-spin"></div>
        <p className="tracking-wide text-sm">Cargando Centro de Monitoreo...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex flex-col justify-center items-center h-screen bg-slate-900 text-slate-300 font-medium space-y-4 px-6 text-center">
        <p className="text-rose-400 text-lg font-bold">⚠️ {error}</p>
        <button
          onClick={() => {
            setLoading(true);
            cargarDatosIniciales();
          }}
          className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-semibold transition-colors"
        >
          Reintentar
        </button>
      </div>
    );
  }

  /*
    ==========================================================
    KPIs
    ==========================================================
    */

  const counts = resumen.counts || {};
  const eventosActivos = counts.ACTIVO ?? 0;
  const eventosRecuperados = counts.RECUPERADO ?? 0;
  const eventosInfo = counts.INFO ?? 0;
  const totalEventosGlobal = eventosActivos + eventosRecuperados + eventosInfo;

  const eventosInfoLista = eventosFiltrados.filter(
    (ev) => (ev.estado || "").toUpperCase() === "INFO",
  );

  const eventosAlarmas = eventosFiltrados
    .filter((ev) => (ev.estado || "").toUpperCase() !== "INFO")
    .sort((a, b) => {
      const tipoA = (a.tipo || "").toUpperCase();
      const tipoB = (b.tipo || "").toUpperCase();

      const estadoA = (a.estado || "").toUpperCase();
      const estadoB = (b.estado || "").toUpperCase();

      // Prioridad 1: AP_OFFLINE ACTIVO
      const prioridadA = tipoA === "AP_OFFLINE" && estadoA === "ACTIVO" ? 1 : 0;

      const prioridadB = tipoB === "AP_OFFLINE" && estadoB === "ACTIVO" ? 1 : 0;

      if (prioridadA !== prioridadB) {
        return prioridadB - prioridadA;
      }

      // Prioridad 2: resto de ACTIVO antes que RECUPERADO
      if (estadoA === "ACTIVO" && estadoB !== "ACTIVO") {
        return -1;
      }

      if (estadoB === "ACTIVO" && estadoA !== "ACTIVO") {
        return 1;
      }

      // Prioridad 3: más recientes primero
      return toTimestamp(b.inicio) - toTimestamp(a.inicio);
    });

  const hayMasEventos = paginaEventos.page < paginaEventos.pages;

  return (
    <div className="p-6 md:p-10 space-y-8 bg-slate-950 min-h-screen text-slate-100">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-800 pb-6">
        <div>
          <h2 className="flex items-center gap-3 text-2xl md:text-3xl font-extrabold tracking-tight text-slate-100">
            <span className="flex items-center">
              <img
                src="/maestrohub.png"
                alt="MaestroHub"
                className="w-35 h-35 object-contain select-none"
              />
            </span>
            Centro de Monitoreo MaestroHub
          </h2>
        </div>
        <div className="flex items-center gap-3">
          <span className="inline-flex items-center gap-2 px-3 py-1.5 bg-emerald-950/60 text-emerald-400 border border-emerald-800/80 rounded-full text-xs font-semibold shadow-xs">
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
            Sistema en Línea
          </span>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-4 gap-5">
        <div className="bg-slate-900 p-5 rounded-2xl border border-slate-800 shadow-xs flex items-center justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Total Eventos
            </p>
            <p className="text-2xl font-bold text-slate-100 mt-1">
              {totalEventosGlobal}
            </p>
          </div>
          <div className="p-3 bg-indigo-950/60 text-indigo-400 rounded-xl border border-indigo-900/50">
            <svg
              className="w-6 h-6"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="2"
                d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9"
              />
            </svg>
          </div>
        </div>
        <div className="bg-slate-900 p-5 rounded-2xl border border-slate-800 shadow-xs flex items-center justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Eventos Activos
            </p>
            <p className="text-2xl font-bold text-rose-400 mt-1">
              {eventosActivos}
            </p>
          </div>
          <div className="p-3 bg-rose-950/60 text-rose-400 rounded-xl border border-rose-900/50">
            <svg
              className="w-6 h-6"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="2"
                d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
              />
            </svg>
          </div>
        </div>
        <div className="bg-slate-900 p-5 rounded-2xl border border-slate-800 shadow-xs flex items-center justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Recuperados
            </p>
            <p className="text-2xl font-bold text-emerald-400 mt-1">
              {eventosRecuperados}
            </p>
          </div>
          <div className="p-3 bg-emerald-950/60 text-emerald-400 rounded-xl border border-emerald-900/50">
            <svg
              className="w-6 h-6"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="2"
                d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"
              />
            </svg>
          </div>
        </div>
        <div className="bg-slate-900 p-5 rounded-2xl border border-slate-800 shadow-xs flex items-center justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Eventos INFO
            </p>
            <p className="text-2xl font-bold text-amber-400 mt-1">
              {eventosInfo}
            </p>
          </div>

          <div className="p-3 bg-amber-950/60 text-amber-400 rounded-xl border border-amber-900/50">
            <svg
              className="w-6 h-6"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="2"
                d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0"
              />
            </svg>
          </div>
        </div>
      </div>

      <div className="flex gap-3 mb-4">
        <select
          value={filtroCategoria}
          onChange={(e) => setFiltroCategoria(e.target.value)}
          className="bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-sm"
        >
          <option value="TODAS">Todas las categorías</option>
          <option value="CLIENTES">Clientes</option>
          <option value="CPU">CPU</option>
          <option value="AP">AP Offline</option>
          <option value="SISTEMA">Sistema</option>
          <option value="OTROS">Otros</option>
        </select>

        <select
          value={filtroTipo}
          onChange={(e) => setFiltroTipo(e.target.value)}
          className="bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-sm"
        >
          {tiposDisponibles.map((tipo) => (
            <option key={tipo}>{tipo}</option>
          ))}
        </select>
      </div>
      <EventTable
        title="Eventos Informativos"
        notifications={eventosInfoLista}
        devices={devices}
        obtenerEstiloEstado={obtenerEstiloEstado}
        obtenerIconoEvento={obtenerIconoEvento}
        formatearFecha={formatearFecha}
        nuevosEventosIds={nuevosEventosIds}
      />
      <EventTable
        title="Alarmas y Recuperaciones"
        notifications={eventosAlarmas}
        devices={devices}
        obtenerEstiloEstado={obtenerEstiloEstado}
        obtenerIconoEvento={obtenerIconoEvento}
        formatearFecha={formatearFecha}
        nuevosEventosIds={nuevosEventosIds}
      />

      {hayMasEventos && (
        <div className="flex justify-center pb-4">
          <button
            onClick={cargarMasEventos}
            disabled={cargandoMas}
            className="px-5 py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold text-sm disabled:opacity-50 transition-colors"
          >
            {cargandoMas ? "Cargando..." : "Cargar más eventos"}
          </button>
        </div>
      )}
    </div>
  );
}
