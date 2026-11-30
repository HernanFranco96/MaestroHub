// Textos y orden de las alarmas del NOC (vista armada por el backend). Funciones puras: sin reloj ni red.
export const ETIQUETA_GRAVEDAD = { critica: "Crítica", alta: "Alta", media: "Media", info: "Info" };
export const ETIQUETA_TIPO = {
  torre_sin_contacto: "Torre sin contacto (luz o enlace)",
  toda_la_torre: "Toda la torre",
  ap_sin_respuesta: "AP sin respuesta",
  caida_clientes: "Caída de clientes",
};

export function textoEstado(vista) {
  if (vista?.estado === "cerrado") return `Cerrada · ${vista.reconocidoPor || "se recuperó"}`;
  return vista?.estado === "reconocido" ? "Activa · reconocida" : "Activa · sin reconocer";
}

export const textoClientes = (vista) => `${vista?.clientesAntes ?? "?"} → ${vista?.clientesAhora ?? "?"}`;

export function textoDonde(vista) {
  if (vista?.alcance === "torre" || vista?.alcance === "red") {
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
