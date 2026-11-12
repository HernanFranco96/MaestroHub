import { AlertTriangle, CheckCircle2, Clock, HelpCircle, OctagonAlert, WifiOff } from "lucide-react";

// Estado siempre con ícono y texto, nunca solo color.
const ESTADOS = {
  normal: { texto: "Normal", Icono: CheckCircle2, color: "text-normal-texto" },
  vigente: { texto: "Vigente", Icono: CheckCircle2, color: "text-normal-texto" },
  evento: { texto: "Evento", Icono: AlertTriangle, color: "text-atencion-texto" },
  demorado: { texto: "Demorado", Icono: Clock, color: "text-atencion-texto" },
  reconocido: { texto: "Reconocida", Icono: AlertTriangle, color: "text-atencion-texto" },
  sin_contacto: { texto: "Sin contacto", Icono: WifiOff, color: "text-critico-texto" },
  abierto: { texto: "Abierta", Icono: OctagonAlert, color: "text-critico-texto" },
  cerrado: { texto: "Cerrada", Icono: CheckCircle2, color: "text-sin-datos" },
  sin_datos: { texto: "Sin datos", Icono: HelpCircle, color: "text-sin-datos" },
};

export default function EstadoBadge({ estado }) {
  const { texto, Icono, color } = ESTADOS[estado] ?? ESTADOS.sin_datos;
  return (
    <span className={`inline-flex items-center gap-1.5 rounded border border-borde px-2 py-0.5 text-sm ${color}`}>
      <Icono aria-hidden="true" size={14} />
      {texto}
    </span>
  );
}
