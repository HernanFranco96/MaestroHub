import { ReferenceArea, ReferenceLine } from "recharts";

// Puntos aislados (rodeados de huecos) no tienen línea que los una: se dibujan como punto.
export const puntoSolo = (clave, color) => (p) => (p.payload[`${clave}__solo`]
  ? <circle key={p.index} cx={p.cx} cy={p.cy} r={3} fill={color} />
  : <g key={p.index} />);

// Bandas de alarma (franja critico-fondo) y, si `etiquetas`, la línea de inicio con su número.
export function marcasAlarma(marcas, etiquetas) {
  return marcas.flatMap((m) => [
    m.x2 > m.x1 && <ReferenceArea key={`a${m.id}`} x1={m.x1} x2={m.x2} fill="var(--color-critico-fondo)" fillOpacity={0.9} stroke="var(--color-critico)" strokeOpacity={0.25} />,
    etiquetas && <ReferenceLine key={`l${m.id}`} x={m.x1} stroke="var(--color-critico)" strokeDasharray="2 3"
      label={{ value: m.etiqueta, position: "top", fill: "var(--color-critico-texto)", fontSize: 12 }} />,
  ]);
}
