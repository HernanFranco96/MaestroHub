// Textos y orden de las alarmas del NOC (vista armada por el backend). Funciones puras: sin reloj ni red.
export const ETIQUETA_GRAVEDAD = { critica: "Crítica", alta: "Alta", media: "Media", info: "Info" };
export const ETIQUETA_TIPO = {
  torre_sin_contacto: "Torre sin contacto (luz o enlace)",
  toda_la_torre: "Toda la torre",
  ap_sin_respuesta: "AP sin respuesta",
  caida_clientes: "Caída de clientes",
  progresiva: "Pérdida progresiva",
};

export const ESTADOS_ALARMA = {
  abierto: { tono: "critico", texto: "Abierta" },
  reconocido: { tono: "atencion", texto: "Reconocida" },
  cerrado: { tono: "normal", texto: "Cerrada" },
};

const CIERRES = {
  recuperado: "se recuperó", sin_recuperacion: "sin recuperación", excluido: "en lista negra", absorbido: "pasó a un incidente de red", unidad_borrada: "ya no existe en el sistema",
};

// Cerrada: cómo terminó. Una que se recuperó sola dice «se recuperó» aunque la hayan clasificado después; quién la clasificó
// va aparte. Las vistas guardadas antes de que existiera `cierre` siguen con el texto de antes.
export function textoEstado(vista) {
  if (vista?.estado !== "cerrado") return vista?.estado === "reconocido" ? "Activa · reconocida" : "Activa · sin reconocer";
  if (!vista.cierre) return `Cerrada · ${vista.reconocidoPor || "se recuperó"}`;
  const quien = vista.cierre === "operador" ? vista.reconocidoPor || "por un operador" : CIERRES[vista.cierre] ?? vista.cierre;
  const clasifico = vista.clasificadoPor && vista.clasificadoPor !== quien ? ` · clasificada por ${vista.clasificadoPor}` : "";
  return `Cerrada · ${quien}${clasifico}`;
}

// Las cerradas con mínimo muestran la caída máxima («371 → 0 (mín.)»), no lo que había al cerrar.
export const textoClientes = (vista) => (vista?.estado === "cerrado" && vista.clientesMin != null
  ? `${vista.clientesAntes ?? "?"} → ${vista.clientesMin} (mín.)`
  : `${vista?.clientesAntes ?? "?"} → ${vista?.clientesAhora ?? "?"}`);

// Lo mismo por AP, para el despliegue de una alarma.
export const textoClientesAp = (vista, ap) => (vista?.estado === "cerrado" && ap?.min != null
  ? `${ap.antes ?? "?"} → ${ap.min} (mín.)`
  : `${ap?.antes ?? "?"} → ${ap?.ahora ?? "?"}`);

// La vista de un evento que es parte de un incidente es la del incidente (toda la torre): sus cifras, estado y gravedad no
// son los de este AP. true solo si la vista habla de este AP.
export const vistaEsDelAp = (vista) => vista?.alcance === "ap";

// «antes → ahora» de un solo AP en su detalle: de su vista, de su renglón dentro del incidente o, sin eso, de lo guardado.
export function clientesDelAp(vista, eventoId, { antes = null, min = null } = {}) {
  if (vistaEsDelAp(vista)) return textoClientes(vista);
  const ap = vista?.aps?.find((a) => a.eventoId === eventoId);
  if (ap) return textoClientesAp(vista, ap);
  return `${antes ?? "sin dato"} → ${min ?? "sin dato"}`;
}

// Separador de día de la lista: "Hoy", "Ayer" o la fecha. Con la hora local del navegador, como el resto de la lista.
const dosCifras = (n) => String(n).padStart(2, "0");
const fechaDia = (d) => `${dosCifras(d.getDate())}/${dosCifras(d.getMonth() + 1)}/${d.getFullYear()}`;
export function diaDe(ts, ahora) {
  if (typeof ts !== "number" || !Number.isFinite(ts)) return "Sin fecha";
  const hoy = new Date(ahora);
  const fecha = fechaDia(new Date(ts));
  if (fecha === fechaDia(hoy)) return "Hoy";
  return fecha === fechaDia(new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() - 1)) ? "Ayer" : fecha;
}

export function textoDonde(vista) {
  // Un incidente de red abarca varias torres: no hay un «de M AP».
  // Sin la cantidad de AP (dato que falta) se omite esa parte en vez de escribir «undefined AP».
  const tiene = vista?.apAfectados != null;
  if (vista?.alcance === "red") return tiene ? `Toda la red · ${vista.apAfectados} AP` : "Toda la red";
  if (vista?.alcance === "torre") {
    if (!tiene) return `${vista.nombre}`;
    return vista.apTorre != null ? `${vista.nombre} · ${vista.apAfectados} de ${vista.apTorre} AP` : `${vista.nombre} · ${vista.apAfectados} AP`;
  }
  return vista?.torre ? `${vista.nombre} · ${vista.torre}` : `${vista?.nombre}`;
}

const ORDEN = { critica: 0, alta: 1, media: 2, info: 3 };
// Más grave primero; a igual gravedad, más clientes perdidos primero (sin dato al final). No muta la entrada.
export const ordenarActivas = (vistas) => [...vistas].sort((a, b) => {
  const g = (ORDEN[a.gravedad] ?? 9) - (ORDEN[b.gravedad] ?? 9);
  if (g !== 0) return g;
  return (b.clientesPerdidos ?? -1) - (a.clientesPerdidos ?? -1);
});
