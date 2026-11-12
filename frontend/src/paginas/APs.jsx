import { useId, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Search } from "lucide-react";
import Ayuda from "../componentes/Ayuda.jsx";
import CargaApi from "../componentes/CargaApi.jsx";
import { useApi } from "../hooks/useApi.js";
import { MAX_FILAS_APS, filtrarAps } from "../utils/aps.js";

const sinDato = (v) => (typeof v === "string" && v !== "" ? v : "sin dato");

// Lista de AP (GET /api/aps) con buscador; cada fila lleva a /ap/:mac.
export default function APs() {
  const idBuscar = useId();
  const api = useApi("/api/aps");
  const [texto, setTexto] = useState("");
  const lista = useMemo(() => (Array.isArray(api.datos) ? api.datos : []), [api.datos]);
  const filtradas = useMemo(() => filtrarAps(lista, texto), [lista, texto]);
  const visibles = filtradas.slice(0, MAX_FILAS_APS);

  return (
    <section>
      <h1 className="flex items-center gap-1 text-xl font-semibold">
        APs
        <Ayuda texto="Todos los AP ePMP que se conocen. Busca por nombre, MAC, IP, torre, red o modelo." />
      </h1>
      {(api.error || !api.datos) ? (
        <div className="mt-3"><CargaApi {...api} queEs="La lista de AP" /></div>
      ) : (
        <>
          <div className="mt-3 max-w-md">
            <label htmlFor={idBuscar} className="block text-sm font-medium">Buscar AP</label>
            <div className="relative mt-1">
              <Search aria-hidden="true" size={16} className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-secundario" />
              <input id={idBuscar} type="search" value={texto} onChange={(e) => setTexto(e.target.value)} autoComplete="off"
                className="block min-h-11 w-full rounded border border-borde bg-fondo pl-8 pr-2 text-sm sm:min-h-9" />
            </div>
          </div>
          <p role="status" className="mt-2 text-sm text-secundario">
            {filtradas.length} de {lista.length} AP{filtradas.length > visibles.length ? `; se muestran los primeros ${visibles.length}, afina la búsqueda` : ""}
          </p>
          {filtradas.length === 0 ? (
            <p className="mt-2 rounded-xl border border-borde bg-tarjeta p-4 text-secundario">{lista.length === 0 ? "Todavía no hay AP registrados." : "Ningún AP coincide con la búsqueda."}</p>
          ) : (
            <div className="mt-2 overflow-x-auto rounded-xl border border-borde bg-tarjeta">
              <table className="w-full min-w-[44rem] border-collapse text-sm">
                <caption className="solo-lector">AP ePMP</caption>
                <thead>
                  <tr className="text-left text-secundario">
                    {["AP", "Torre", "Red", "Modelo", "Firmware", "IP"].map((c) => <th key={c} scope="col" className="px-2 py-1 font-normal">{c}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {visibles.map((a) => (
                    <tr key={a.mac} className="border-t border-borde">
                      <th scope="row" className="px-2 py-1 text-left font-normal">
                        <Link to={`/ap/${encodeURIComponent(a.mac)}`} className="inline-flex min-h-11 flex-col justify-center font-medium underline underline-offset-2 sm:min-h-0">
                          {a.nombre ?? a.mac}
                        </Link>
                        {a.nombre && <span className="numero block text-xs text-secundario">{a.mac}</span>}
                      </th>
                      <td className="px-2 py-1">{sinDato(a.torre)}</td>
                      <td className="px-2 py-1">{sinDato(a.red)}</td>
                      <td className="whitespace-nowrap px-2 py-1">{sinDato(a.modelo)}</td>
                      <td className="whitespace-nowrap px-2 py-1">{sinDato(a.firmware)}</td>
                      <td className="numero whitespace-nowrap px-2 py-1">{sinDato(a.ip)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </section>
  );
}
