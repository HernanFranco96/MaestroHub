import { AlertOctagon, AlertTriangle, WifiOff } from "lucide-react";
import { useFrescura } from "../hooks/useTiempoReal.js";
import { formatearAntiguedad } from "../utils/formato.js";

// La única indicación de qué tan nuevos son los datos, en todas las pantallas: "En vivo · última muestra hace N s". Demorado en ámbar; sin datos (más de 90 s o socket caído) en rojo con texto e ícono.
export default function BarraFrescura({ ultimaTs, conectado, children = null }) {
  const { estado, edadS } = useFrescura(ultimaTs, conectado);
  const critico = estado === "sin_datos";
  const color = critico ? "text-critico-texto" : estado === "demorado" ? "text-atencion-texto" : "text-secundario";
  const Icono = !conectado ? WifiOff : critico ? AlertOctagon : AlertTriangle;
  const muestra = edadS == null ? "Sin muestras todavía" : `${estado === "vigente" ? "En vivo · última" : estado === "demorado" ? "Datos demorados · última" : "Última"} muestra hace ${formatearAntiguedad(edadS)}`;
  const resumen = critico ? "Sin datos vigentes" : estado === "demorado" ? "Datos demorados" : "Datos vigentes";

  return (
    <div className={`flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-borde bg-tarjeta px-4 py-2 text-sm ${critico ? "border-l-4 border-l-critico" : ""}`}>
      <span className={`inline-flex items-center gap-1.5 font-medium ${color}`}>
        {estado === "vigente" ? <span aria-hidden="true" className="mx-1 size-2 rounded-full bg-normal" /> : <Icono aria-hidden="true" size={16} />}
        {muestra}
      </span>
      {critico && <span className="text-critico-texto">Sin datos vigentes</span>}
      {!conectado && <span className="text-critico-texto">Sin conexión con el servidor, reconectando</span>}
      {/* Se anuncia solo cuando cambia el estado, no cada segundo. */}
      <span className="solo-lector" role="status">{resumen}{conectado ? "" : ", sin conexión"}</span>
      {children}
    </div>
  );
}
