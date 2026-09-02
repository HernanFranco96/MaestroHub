// Utilidades compartidas entre Dashboard y EventTable para evitar que la
// misma lógica (matching de dispositivo, formato de fecha, estilos de
// estado) viva duplicada en dos archivos y pueda divergir con el tiempo.

export function emparejarDispositivo(devices, ev) {
  return devices.find((d) => d.ip === ev.ip || d.name === ev.ap);
}

export function obtenerNombreMostrar(ev, matchedDevice, fallback = "") {
  return ev.ap && ev.ap !== "Desconocido" ? ev.ap : matchedDevice?.name || fallback;
}

export function obtenerIpMostrar(ev, matchedDevice, fallback = "") {
  return ev.ip || matchedDevice?.ip || fallback;
}

// Mongo puede devolver números grandes como un objeto tipo Long ({ low, high,
// unsigned }) en vez de un Number nativo; esto normaliza ambos casos.
export function toTimestamp(valor) {
  if (valor && typeof valor === "object" && valor.low !== undefined) {
    return Number(valor.low);
  }
  return Number(valor || 0);
}

export function formatearFecha(timestampInput) {
  if (!timestampInput) return null;

  const timestampValue = toTimestamp(timestampInput);
  const date = new Date(timestampValue);
  if (isNaN(date.getTime())) return null;

  const dia = String(date.getDate()).padStart(2, "0");
  const mes = String(date.getMonth() + 1).padStart(2, "0");
  const anio = date.getFullYear();

  const horas = String(date.getHours()).padStart(2, "0");
  const minutos = String(date.getMinutes()).padStart(2, "0");
  const segundos = String(date.getSeconds()).padStart(2, "0");

  return `${dia}/${mes}/${anio} - ${horas}:${minutos}:${segundos}`;
}

export function obtenerCategoria(tipo = "") {
  if (tipo.startsWith("CLIENT_")) return "CLIENTES";
  if (tipo.startsWith("CPU_")) return "CPU";
  if (tipo === "AP_OFFLINE") return "AP";
  if (tipo === "CAPTURE_FAILED") return "SISTEMA";
  return "OTROS";
}

export function obtenerIconoEvento(tipo = "", estado = "") {
  const eventType = (tipo || "").toUpperCase();
  const eventState = (estado || "").toUpperCase();

  // Recuperaciones siempre tienen prioridad
  if (eventState === "RECUPERADO") {
    return "🟢";
  }

  switch (eventType) {
    case "AP_OFFLINE":
      return "📡";

    case "CLIENT_DROP_INSTANT":
      return "📉";

    case "CLIENT_DROP_PROGRESSIVE":
      return "📊";

    case "CLIENTS_ZERO":
      return "🚫";

    case "CLIENT_RECOVERED":
      return "✅";

    case "CPU_HIGH":
      return "🟠";

    case "CPU_CRITICAL":
      return "🔥";

    case "CAPTURE_FAILED":
      return "⚠️";

    default:
      return "ℹ️";
  }
}

export function obtenerEstiloEstado(estadoRaw, mensaje = "", tipo = "") {
  const estado = (estadoRaw || "").toUpperCase();
  const msg = (mensaje || "").toLowerCase();
  const eventType = (tipo || "").toUpperCase();

  // ================================================================
  // RECUPERADOS (prioridad máxima)
  // ================================================================

  if (estado === "RECUPERADO" || msg.includes("recuperad")) {
    return {
      bg: "bg-emerald-950/60 text-emerald-400 border-emerald-800/80",
      dot: "bg-emerald-400",
      texto: eventType.startsWith("CPU_") ? "CPU Recuperada" : "Recuperado",
    };
  }

  // ================================================================
  // CPU ACTIVAS
  // ================================================================

  if (eventType === "CPU_HIGH") {
    return {
      bg: "bg-orange-950/60 text-orange-400 border-orange-800/80",
      dot: "bg-orange-400",
      texto: "CPU Alta",
    };
  }

  if (eventType === "CPU_CRITICAL") {
    return {
      bg: "bg-red-950/60 text-red-400 border-red-800/80 animate-pulse",
      dot: "bg-red-400",
      texto: "CPU Crítica",
    };
  }

  // ================================================================
  // CLIENTES RECUPERADOS
  // ================================================================

  if (eventType === "CLIENT_RECOVERED") {
    return {
      bg: "bg-emerald-950/60 text-emerald-400 border-emerald-800/80",
      dot: "bg-emerald-400",
      texto: "Clientes Recuperados",
    };
  }

  // ================================================================
  // CAPTURA FALLIDA
  // ================================================================

  if (eventType === "CAPTURE_FAILED") {
    return {
      bg: "bg-amber-950/60 text-amber-400 border-amber-800/80",
      dot: "bg-amber-400",
      texto: "Captura Fallida",
    };
  }

  // ================================================================
  // INFO
  // ================================================================

  if (estado === "INFO") {
    return {
      bg: "bg-amber-950/60 text-amber-400 border-amber-800/80",
      dot: "bg-amber-400",
      texto: "INFO",
    };
  }

  // ================================================================
  // WARNING
  // ================================================================

  if (estado === "WARNING" || estado === "ADVERTENCIA") {
    return {
      bg: "bg-amber-950/60 text-amber-400 border-amber-800/80",
      dot: "bg-amber-400",
      texto: "Advertencia",
    };
  }

  // ================================================================
  // ACTIVO DEFAULT
  // ================================================================

  return {
    bg: "bg-rose-950/60 text-rose-400 border-rose-800/80 animate-pulse",
    dot: "bg-rose-400",
    texto: estadoRaw || "Activo",
  };
}
