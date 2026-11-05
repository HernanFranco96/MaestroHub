import { CartesianGrid, Legend, Line, LineChart, ReferenceArea, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { etiquetaEje, filasTabla } from "../utils/ap.js";
import { fechaLocal, textoValor } from "../utils/evento.js";

// Colores de línea desde los tokens de tema.css, neutros: el verde y el ámbar quedan para estado y eventos. La segunda serie va con trazo discontinuo: no se distingue solo por color.
const COLORES = ["var(--color-texto)", "var(--color-secundario)"];
const TRAZOS = [undefined, "6 3"];
const TEXTO = "var(--color-secundario)";

// Gráfico de líneas con eje de tiempo real. `filas` ya trae los huecos (valores null); connectNulls queda en false
// para que se vean. Todos los gráficos de la pantalla comparten syncId, así el cursor se mueve junto.
export default function GraficoSerie({ id, titulo, unidad, series, filas, rango, marcas, ayuda, syncId, decimales = false }) {
  const rangoMs = rango.hasta - rango.desde;
  const hayDatos = filas.some((f) => series.some((s) => f[s.clave] !== null));
  const tabla = filasTabla(filas);
  return (
    <section aria-labelledby={`${id}-titulo`} className="mt-6">
      <h2 id={`${id}-titulo`} className="text-lg font-semibold">{titulo} <span className="text-sm font-normal text-secundario">({unidad})</span></h2>
      <p className="text-sm text-secundario">{ayuda}</p>
      {hayDatos ? (
        <div role="img" aria-label={`Gráfico de ${titulo}. Los mismos datos están en la tabla de abajo.`} className="mt-2 h-56 rounded border border-borde bg-tarjeta p-2">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={filas} syncId={syncId} syncMethod="value" margin={{ top: 16, right: 16, bottom: 0, left: 0 }}>
              <CartesianGrid stroke="var(--color-borde)" strokeOpacity={0.4} />
              <XAxis dataKey="ts" type="number" scale="time" domain={[rango.desde, rango.hasta]} allowDataOverflow tickCount={6}
                tickFormatter={(t) => etiquetaEje(t, rangoMs)} stroke={TEXTO} tick={{ fill: TEXTO, fontSize: 12 }} />
              <YAxis width={56} stroke={TEXTO} tick={{ fill: TEXTO, fontSize: 12 }} domain={[0, "auto"]} allowDecimals={decimales}
                label={{ value: unidad, angle: -90, position: "insideLeft", fill: TEXTO, fontSize: 12 }} />
              <Tooltip labelFormatter={fechaLocal} formatter={(v) => (v === null || v === undefined ? "sin dato" : textoValor(v))}
                contentStyle={{ background: "var(--color-fondo)", border: "1px solid var(--color-borde)" }} />
              <Legend />
              {marcas.map((m) => m.x2 > m.x1 && <ReferenceArea key={`a${m.id}`} x1={m.x1} x2={m.x2} fill="var(--color-atencion)" fillOpacity={0.12} />)}
              {marcas.map((m) => (
                <ReferenceLine key={m.id} x={m.x1} stroke="var(--color-atencion)" strokeDasharray="2 3"
                  label={{ value: `▲ ${m.etiqueta}`, position: "top", fill: "var(--color-atencion)", fontSize: 12 }} />
              ))}
              {series.map((s, i) => (
                <Line key={s.clave} dataKey={s.clave} name={s.nombre} type="linear" stroke={COLORES[i]} strokeDasharray={TRAZOS[i]}
                  strokeWidth={2} dot={(p) => (p.payload[`${s.clave}__solo`]
                    ? <circle key={p.index} cx={p.cx} cy={p.cy} r={3} fill={COLORES[i]} />
                    : <g key={p.index} />)} connectNulls={false} isAnimationActive={false} />
              ))}
            </LineChart>
          </ResponsiveContainer>
        </div>
      ) : (
        <p className="mt-2 rounded border border-borde bg-tarjeta p-3 text-sm">Sin datos en este rango.</p>
      )}
      <details className="mt-2 text-sm">
        <summary className="min-h-11 cursor-pointer py-2 sm:min-h-9">Ver los datos en tabla</summary>
        {tabla.recortada && <p className="text-secundario">Se muestran solo las últimas {tabla.filas.length} filas de {filas.length}.</p>}
        <div className="mt-1 max-h-72 overflow-auto rounded border border-borde bg-tarjeta">
          <table className="w-full border-collapse">
            <caption className="solo-lector">{titulo} ({unidad})</caption>
            <thead>
              <tr className="text-left text-secundario">
                <th scope="col" className="sticky top-0 bg-tarjeta px-2 py-1 font-normal">Fecha y hora</th>
                {series.map((s) => <th key={s.clave} scope="col" className="sticky top-0 bg-tarjeta px-2 py-1 text-right font-normal">{s.nombre}</th>)}
              </tr>
            </thead>
            <tbody>
              {tabla.filas.map((f) => (
                <tr key={f.ts} className="border-t border-borde">
                  <th scope="row" className="px-2 py-1 text-left font-normal">{fechaLocal(f.ts)}</th>
                  {series.map((s) => <td key={s.clave} className="px-2 py-1 text-right">{textoValor(f[s.clave])}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </section>
  );
}
