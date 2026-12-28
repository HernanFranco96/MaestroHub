import { useMemo } from "react";
import { Link, useSearchParams } from "react-router-dom";
import AnalisisAvanzado from "../componentes/AnalisisAvanzado.jsx";
import ResumenReportes from "../componentes/ResumenReportes.jsx";
import { estadoDeUrl, urlDeEstado } from "../utils/resumenReportes.js";

// Reportes: «Resumen» (qué se cae más y por qué, con pedido a campo) y «Análisis avanzado» (coincidencias, como antes).
// Todo el estado va en la URL para poder compartir el enlace.
export default function Reportes() {
  const [params, setParams] = useSearchParams();
  const busqueda = params.toString();
  const estado = useMemo(() => estadoDeUrl(busqueda), [busqueda]);
  const torre = params.get("torre") || "";
  const irA = (cambios) => setParams(new URLSearchParams(urlDeEstado({ ...estado, ...cambios })));

  const pestanas = [
    ["resumen", "Resumen", `/reportes?${urlDeEstado({ ...estado, vista: "resumen" })}`],
    ["avanzado", "Análisis avanzado", `/reportes?${urlDeEstado({ ...estado, vista: "avanzado" }, { torre })}`],
  ];

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">Reportes</h1>
        <nav aria-label="Vistas de Reportes" className="segmentos">
          {pestanas.map(([v, texto, a]) => <Link key={v} to={a} aria-current={estado.vista === v ? "page" : undefined}>{texto}</Link>)}
        </nav>
      </div>
      {estado.vista === "avanzado" ? <AnalisisAvanzado /> : <ResumenReportes estado={estado} irA={irA} />}
    </div>
  );
}
