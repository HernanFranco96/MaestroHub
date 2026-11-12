// Etiqueta redondeada de estado. Siempre ícono + texto: el estado nunca se dice solo con color.
// tono: "critico" (rojo, abierta) | "atencion" (ámbar, reconocida) | "normal" (verde, recuperada) | "neutro" (gris, sin clasificar).
const TONOS = {
  critico: "border-critico/40 bg-critico-fondo text-critico-texto",
  atencion: "border-atencion/40 bg-atencion-fondo text-atencion-texto",
  normal: "border-normal/40 bg-normal-fondo text-normal-texto",
  neutro: "border-borde bg-fondo text-secundario",
};

export default function Etiqueta({ tono = "neutro", icono: Icono, children }) {
  return (
    <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-semibold ${TONOS[tono] ?? TONOS.neutro}`}>
      {Icono && <Icono aria-hidden="true" size={12} />}
      {children}
    </span>
  );
}
