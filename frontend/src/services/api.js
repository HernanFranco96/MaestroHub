import axios from "axios";

const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || "/api",
  headers: import.meta.env.VITE_API_KEY
    ? { "x-api-key": import.meta.env.VITE_API_KEY }
    : undefined,
});

export const getDevices = async () => {
  const response = await api.get("/devices");
  return response.data;
};

export const getMetrics = async () => {
  const response = await api.get("/metrics");
  return response.data;
};

// Trae una página de eventos. Antes esto devolvía TODO el historial en una
// sola llamada; ahora el backend pagina (ver backend/src/routes/index.routes.js)
// y por defecto sólo se pide la página más reciente.
export const getEvents = async ({ estado, tipo, page = 1, limit = 100 } = {}) => {
  const response = await api.get("/events", {
    params: { estado, tipo, page, limit },
  });
  return response.data; // { items, total, page, limit, pages }
};

// Conteos por estado y tipos existentes, calculados sobre TODA la colección
// (no sólo la página cargada), para los KPIs y el selector de filtros.
export const getEventsResumen = async () => {
  const response = await api.get("/events/resumen");
  return response.data; // { counts, tipos }
};

export default api;
