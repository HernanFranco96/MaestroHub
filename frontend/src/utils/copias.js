// Textos del estado de las copias de la base (GET /api/copias, solo administradores). Sin reloj ni red.
const TEXTOS = {
  ok: { tono: "normal", titulo: "Al día" },
  error: { tono: "critico", titulo: "Falló la última copia", aviso: "Falló la última copia de la base de datos." },
  vieja: { tono: "atencion", titulo: "Atrasada", aviso: "La copia de la base de datos está atrasada." },
  sin_datos: { tono: "atencion", titulo: "Sin copias", aviso: "Todavía no hay ninguna copia de la base de datos." },
};
const TIPOS = { diaria: "diaria, sin mediciones", completa: "completa" };

// { tono, titulo, aviso } o null si no hay nada que mostrar (sin configurar, o un estado que no se conoce).
export const estadoCopias = (datos) => (Object.hasOwn(TEXTOS, datos?.estado ?? "") ? TEXTOS[datos.estado] : null);

export function pesoCopia(bytes) {
  if (!Number.isFinite(bytes)) return "sin dato";
  return bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1).replace(".", ",")} GB` : `${Math.round(bytes / 1e6)} MB`;
}

export const tipoCopia = (tipo) => TIPOS[tipo] ?? "sin dato";
