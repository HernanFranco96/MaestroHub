import { Area, AreaChart, CartesianGrid, ReferenceArea, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useMovimientoReducido } from "../hooks/useMovimientoReducido.js";
import { etiquetaEje } from "../utils/ap.js";
import { textoValor } from "../utils/evento.js";
import TooltipGrafico from "./TooltipGrafico.jsx";

const TEXTO = "var(--color-secundario)";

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

// Gráfico grande de áreas con eje de tiempo real. `series`: [{ clave, nombre, color, trazo? }]. `filas` ya trae los
// huecos como null (connectNulls en false: se ven cortes, nunca ceros). Comparte `syncId` con los demás gráficos.
export default function GraficoArea({ filas, series, rango, marcas = [], syncId, alto = 260, titulo, unidad, formato = (_, v) => textoValor(v), decimales = false }) {
  const reducido = useMovimientoReducido();
  const rangoMs = rango.hasta - rango.desde;
  const hayDatos = filas.some((f) => series.some((s) => f[s.clave] !== null));
  if (!hayDatos) return <p className="rounded-lg border border-borde bg-fondo p-4 text-sm text-secundario">Sin datos en este rango.</p>;
  return (
    <div role="img" aria-label={`Gráfico de ${titulo ?? "la serie"}. Los mismos datos están en la tabla al pie.`} style={{ height: alto }}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={filas} syncId={syncId} syncMethod="value" margin={{ top: 18, right: 8, bottom: 0, left: 0 }}>
          <defs>
            {series.map((s) => (
              <linearGradient key={s.clave} id={`rel-${syncId}-${s.clave}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={s.color} stopOpacity={0.28} />
                <stop offset="100%" stopColor={s.color} stopOpacity={0.02} />
              </linearGradient>
            ))}
          </defs>
          <CartesianGrid vertical={false} stroke="var(--color-borde)" strokeOpacity={0.6} />
          <XAxis dataKey="ts" type="number" scale="time" domain={[rango.desde, rango.hasta]} allowDataOverflow tickCount={6}
            tickFormatter={(t) => etiquetaEje(t, rangoMs)} stroke="var(--color-borde)" tick={{ fill: TEXTO, fontSize: 12 }} />
          <YAxis width={40} axisLine={false} tickLine={false} tick={{ fill: TEXTO, fontSize: 12 }} domain={[0, "auto"]} allowDecimals={decimales}
            label={unidad ? { value: unidad, angle: -90, position: "insideLeft", fill: TEXTO, fontSize: 12 } : undefined} />
          <Tooltip cursor={{ stroke: "var(--color-secundario)", strokeDasharray: "3 3" }} isAnimationActive={false}
            content={<TooltipGrafico series={series} formato={formato} />} />
          {marcasAlarma(marcas, true)}
          {series.map((s) => (
            <Area key={s.clave} dataKey={s.clave} name={s.nombre} type="monotone" stroke={s.color} strokeWidth={2} strokeDasharray={s.trazo}
              fill={s.trazo ? "none" : `url(#rel-${syncId}-${s.clave})`} connectNulls={false} isAnimationActive={!reducido}
              dot={puntoSolo(s.clave, s.color)} activeDot={{ r: 4 }} />
          ))}
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
