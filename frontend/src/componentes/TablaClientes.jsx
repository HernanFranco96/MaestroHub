import { Fragment, useMemo, useState } from "react";
import { ChevronDown, ChevronRight, Check, Minus } from "lucide-react";
import { clienteSeries } from "../utils/alarma.js";
import { formatoValor } from "../utils/metricas.js";
import GraficoArea from "./GraficoArea.jsx";

const LIMITE = 20;
const SERIES_RSSI = [
  { clave: "dlRSSI", nombre: "Bajada", color: "var(--color-m-senal)" },
  { clave: "ulRSSI", nombre: "Subida", color: "var(--color-m-senal)", trazo: "5 3" },
];
const SERIES_SNR = [
  { clave: "dlSNR", nombre: "Bajada", color: "var(--color-m-trafico)" },
  { clave: "ulSNR", nombre: "Subida", color: "var(--color-m-trafico)", trazo: "5 3" },
];
const dbm = (v) => (v === null ? "sin dato" : formatoValor("dlRSSI", v));
const db = (v) => (v === null ? "sin dato" : formatoValor("dlSNR", v));

function Curvas({ alarma, mac, rango, marcas }) {
  const filas = useMemo(() => clienteSeries(alarma, mac), [alarma, mac]);
  if (!filas.length) return <p className="text-sm text-secundario">Sin datos de señal de este cliente en la ventana guardada.</p>;
  return (
    <div className="grid gap-3 md:grid-cols-2">
      <div>
        <h4 className="text-sm font-medium">RSSI (bajada y subida, rayas)</h4>
        <GraficoArea filas={filas} series={SERIES_RSSI} rango={rango} marcas={marcas} syncId={`cli-${mac}`} alto={160} titulo={`RSSI de ${mac}`}
          formato={(_, v) => dbm(v)} dominio={[(m) => Math.floor(m - 5), (m) => Math.ceil(m + 5)]} />
      </div>
      <div>
        <h4 className="text-sm font-medium">SNR (bajada y subida, rayas)</h4>
        <GraficoArea filas={filas} series={SERIES_SNR} rango={rango} marcas={marcas} syncId={`cli-${mac}`} alto={160} titulo={`SNR de ${mac}`}
          formato={(_, v) => db(v)} dominio={[(m) => Math.max(0, Math.floor(m - 3)), (m) => Math.ceil(m + 3)]} />
      </div>
    </div>
  );
}

// Clientes afectados: una fila por cliente; al elegir uno se abren debajo sus curvas de señal en la ventana guardada.
// filas: salida de filasClientes. La tabla se desplaza dentro de su propio contenedor en pantallas angostas.
export default function TablaClientes({ filas, alarma, rango, marcas }) {
  const [abierto, setAbierto] = useState(null);
  const [todos, setTodos] = useState(false);
  const visibles = todos ? filas : filas.slice(0, LIMITE);
  return (
    <>
      <div className="overflow-x-auto rounded-lg border border-borde">
        <table className="w-full text-left text-sm">
          <caption className="solo-lector">Clientes que cayeron con la alarma</caption>
          <thead className="text-secundario">
            <tr>
              <th scope="col" className="px-3 py-2 font-medium">Cliente (MAC)</th>
              <th scope="col" className="px-3 py-2 font-medium">RSSI antes</th>
              <th scope="col" className="px-3 py-2 font-medium">SNR antes</th>
              <th scope="col" className="px-3 py-2 font-medium">Motivo</th>
              <th scope="col" className="px-3 py-2 font-medium">Volvió</th>
              <th scope="col" className="px-3 py-2 font-medium">Reiniciado</th>
            </tr>
          </thead>
          <tbody>
            {visibles.map((f) => {
              const abre = abierto === f.mac;
              const Chevron = abre ? ChevronDown : ChevronRight;
              return (
                <Fragment key={f.mac}>
                  <tr className="border-t border-borde">
                    <th scope="row" className="px-3 py-1 font-normal">
                      <button type="button" aria-expanded={abre} aria-controls={`cli-${f.mac}`} onClick={() => setAbierto(abre ? null : f.mac)}
                        className="numero inline-flex min-h-11 items-center gap-1 rounded underline-offset-2 hover:underline sm:min-h-9">
                        <Chevron aria-hidden="true" size={14} />{f.mac}
                      </button>
                    </th>
                    <td className="numero px-3 py-1">{dbm(f.rssiAntes)}</td>
                    <td className="numero px-3 py-1">{db(f.snrAntes)}</td>
                    <td className="px-3 py-1">{f.motivo}</td>
                    <td className="numero px-3 py-1">{f.volvio}</td>
                    <td className="px-3 py-1">
                      {f.reiniciado
                        ? <span className="inline-flex items-center gap-1 text-atencion-texto"><Check aria-hidden="true" size={14} />Sí</span>
                        : <span className="inline-flex items-center gap-1 text-secundario"><Minus aria-hidden="true" size={14} />No</span>}
                    </td>
                  </tr>
                  {abre && (
                    <tr id={`cli-${f.mac}`} className="border-t border-borde bg-fondo">
                      <td colSpan={6} className="p-3">
                        <div className="sticky left-3 w-[calc(100vw-4rem)] max-w-full">
                          <Curvas alarma={alarma} mac={f.mac} rango={rango} marcas={marcas} />
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
      {filas.length > LIMITE && (
        <button type="button" onClick={() => setTodos((v) => !v)} className="mt-2 min-h-11 rounded border border-borde px-3 text-sm hover:bg-fondo sm:min-h-9">
          {todos ? `Mostrar solo los primeros ${LIMITE}` : `Mostrar los ${filas.length} clientes`}
        </button>
      )}
    </>
  );
}
