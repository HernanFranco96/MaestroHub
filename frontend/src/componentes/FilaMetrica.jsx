import { AlertTriangle } from "lucide-react";
import { Area, AreaChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useMovimientoReducido } from "../hooks/useMovimientoReducido.js";
import { formatoValor } from "../utils/metricas.js";
import Etiqueta from "./Etiqueta.jsx";
import { marcasAlarma, puntoSolo } from "./ayudasGrafico.jsx";
import TooltipGrafico from "./TooltipGrafico.jsx";

// Fila fina: nombre | gráfico | valor actual. `metrica` es un elemento de METRICAS_AP; `filas` trae sus claves de serie.
// `fuera`: el valor actual está fuera de lo normal; se resalta con Etiqueta crítica (rojo) e ícono; `actual` es un número (1 serie) o ya un texto (p. ej. de resumenMetrica), no solo con color.
export default function FilaMetrica({ metrica, filas, rango, marcas = [], syncId, actual, fuera = false }) {
  const reducido = useMovimientoReducido();
  const series = metrica.series.map((clave, i) => ({ clave, nombre: metrica.nombres?.[i] ?? metrica.nombre, color: metrica.color, trazo: i ? "5 3" : undefined }));
  const hayDatos = filas.some((f) => series.some((s) => f[s.clave] !== null));
  const texto = typeof actual === "string" ? actual : formatoValor(metrica.series[0], actual);
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 border-t border-borde py-2 first:border-t-0 sm:grid-cols-[8.5rem_minmax(0,1fr)_7.5rem]">
      <div className="text-sm font-medium">
        {metrica.nombre}
        {metrica.nombres && <span className="block text-xs font-normal text-secundario">{metrica.nombres[0]} · {metrica.nombres[1]} (rayas)</span>}
      </div>
      <div className="numero text-right text-base font-semibold sm:order-3">
        {fuera ? <Etiqueta tono="critico" icono={AlertTriangle}>{texto}</Etiqueta> : texto}
      </div>
      <div className="col-span-2 h-12 sm:order-2 sm:col-span-1" role="img" aria-label={`Gráfico de ${metrica.nombre}`}>
        {hayDatos ? (
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={filas} syncId={syncId} syncMethod="value" margin={{ top: 4, right: 4, bottom: 2, left: 4 }}>
              <XAxis dataKey="ts" type="number" scale="time" domain={[rango.desde, rango.hasta]} allowDataOverflow hide />
              <YAxis hide domain={[0, "auto"]} />
              <Tooltip cursor={{ stroke: "var(--color-secundario)", strokeDasharray: "3 3" }} isAnimationActive={false}
                content={<TooltipGrafico series={series} formato={formatoValor} />} />
              {marcasAlarma(marcas, false)}
              {series.map((s) => (
                <Area key={s.clave} dataKey={s.clave} name={s.nombre} type="monotone" stroke={s.color} strokeWidth={1.5} strokeDasharray={s.trazo}
                  fill={s.trazo ? "none" : s.color} fillOpacity={0.12} connectNulls={false} isAnimationActive={!reducido}
                  dot={puntoSolo(s.clave, s.color)} activeDot={{ r: 3 }} />
              ))}
            </AreaChart>
          </ResponsiveContainer>
        ) : <p className="pt-3 text-xs text-secundario">Sin datos en este rango.</p>}
      </div>
    </div>
  );
}
