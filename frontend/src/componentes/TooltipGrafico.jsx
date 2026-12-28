import { fechaLocal } from "../utils/evento.js";

// Tooltip compartido por los gráficos: hora local y un renglón por serie con su color y el valor ya formateado.
// `series`: [{ clave, nombre, color }]; `formato(clave, valor)` devuelve el texto.
export default function TooltipGrafico({ active, payload, label, series, formato }) {
  if (!active || !payload?.length) return null;
  const fila = payload[0].payload;
  return (
    <div className="rounded-lg border border-borde bg-tarjeta px-3 py-2 text-sm shadow-flotante">
      <p className="numero font-semibold">{fechaLocal(label)}</p>
      {series.map((s) => (
        <p key={s.clave} className="flex items-center gap-2">
          <span aria-hidden="true" className="inline-block h-0.5 w-3" style={{ background: s.color }} />
          <span className="text-secundario">{s.nombre}</span>
          <span className="numero ml-auto pl-3 font-semibold">{formato(s.clave, fila[s.clave])}</span>
        </p>
      ))}
    </div>
  );
}
