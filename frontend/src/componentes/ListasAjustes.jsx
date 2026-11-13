import { useMemo, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import Ayuda from "./Ayuda.jsx";
import { MensajeError } from "./CampoAjuste.jsx";
import { useApi } from "../hooks/useApi.js";
import { borde, CLASE_CAMPO, MAX_EXCLUIDOS } from "../utils/ajustes.js";
import { agregarMac, nombresLista, opcionesListaNegra, quitarMac, resultadosBusqueda } from "../utils/listaNegra.js";

const FILA_VACIA = { modelo: "", caidaPct: "", caidaMin: "" };

// Umbrales propios de algunos modelos: reemplazan solo la caída mínima en % y en clientes de los AP de ese modelo.
export function TablaModelos({ modelos, errores, onCambio }) {
  const cambiar = (i, k, v) => onCambio(modelos.map((f, j) => (j === i ? { ...f, [k]: v } : f)));
  const celda = (i, k, etiqueta, ancho) => {
    const id = `modelo-${i}-${k}`;
    const error = errores[`modelo.${i}.${k}`];
    return (
      <td className="px-2 py-1 align-top">
        <input
          id={id} type="text" inputMode={k === "modelo" ? "text" : "numeric"} autoComplete="off" aria-label={`${etiqueta}, fila ${i + 1}`}
          value={modelos[i][k]} aria-invalid={Boolean(error)} aria-describedby={error ? `${id}-error` : undefined}
          onChange={(e) => cambiar(i, k, e.target.value)} placeholder={k === "modelo" ? "Ej.: ePMP 3000" : "como general"}
          className={`${CLASE_CAMPO} ${ancho} ${borde(error)}`}
        />
        <MensajeError id={`${id}-error`} texto={error} />
      </td>
    );
  };
  return (
    <section aria-labelledby="titulo-modelos" className="mt-8">
      <h2 id="titulo-modelos" className="flex items-center gap-1 text-lg font-semibold">
        Umbrales por modelo
        <Ayuda texto="Para los AP de un modelo que necesite otra sensibilidad. El nombre debe ser igual al que informa el equipo. Lo que se deje vacío usa el valor general." />
      </h2>
      <MensajeError id="error-modelos" texto={errores.modelos} />
      <div className="mt-2 overflow-x-auto rounded-xl border border-borde bg-tarjeta">
        <table className="w-full border-collapse text-sm">
          <caption className="solo-lector">Umbrales por modelo</caption>
          <thead>
            <tr className="text-left text-secundario">
              <th scope="col" className="px-2 py-1 font-normal">Modelo</th>
              <th scope="col" className="px-2 py-1 font-normal">Caída mínima (%)</th>
              <th scope="col" className="px-2 py-1 font-normal">Clientes que deben perderse</th>
              <th scope="col" className="px-2 py-1 font-normal"><span className="solo-lector">Quitar</span></th>
            </tr>
          </thead>
          <tbody>
            {modelos.map((f, i) => (
              <tr key={i} className="border-t border-borde">
                {celda(i, "modelo", "Modelo", "w-44")}
                {celda(i, "caidaPct", "Caída mínima en %", "numero w-24 text-right")}
                {celda(i, "caidaMin", "Clientes que deben perderse", "numero w-24 text-right")}
                <td className="px-2 py-1 align-top">
                  <button type="button" onClick={() => onCambio(modelos.filter((_, j) => j !== i))} aria-label={`Quitar la fila ${i + 1}`}
                    className="inline-flex min-h-11 min-w-11 items-center justify-center rounded border border-borde hover:bg-fondo sm:min-h-9 sm:min-w-9">
                    <Trash2 aria-hidden="true" size={16} />
                  </button>
                </td>
              </tr>
            ))}
            {modelos.length === 0 && <tr><td colSpan={4} className="px-2 py-2 text-secundario">Ningún modelo tiene umbrales propios.</td></tr>}
          </tbody>
        </table>
      </div>
      <button type="button" onClick={() => onCambio([...modelos, FILA_VACIA])}
        className="mt-2 inline-flex min-h-11 items-center gap-1.5 rounded border border-borde px-3 text-sm hover:bg-tarjeta sm:min-h-9">
        <Plus aria-hidden="true" size={16} />Agregar modelo
      </button>
    </section>
  );
}

// Lista negra (config.excluidos): AP que no se muestran ni cuentan en nada. Se elige con el buscador (los AP de /api/aps
// más los que ya están en la lista) o pegando una MAC; se guarda con el botón Guardar de Ajustes.
export function CajaListaNegra({ lista, nombres, error, onCambio }) {
  const aps = useApi("/api/aps");
  const [busqueda, setBusqueda] = useState("");
  const [aviso, setAviso] = useState(null);
  const opciones = useMemo(() => opcionesListaNegra(aps.datos ?? [], lista, nombres), [aps.datos, lista, nombres]);
  const resultados = resultadosBusqueda(opciones, lista, busqueda);
  const filas = nombresLista(lista, opciones);

  const agregar = (mac) => {
    const r = agregarMac(lista, mac);
    setAviso(r.error);
    if (r.error) return;
    onCambio(r.lista);
    setBusqueda("");
  };
  // Enter en el buscador agrega la MAC escrita o el único resultado; no envía el formulario.
  const alTeclear = (e) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    const libres = resultados.filter((r) => !r.enLista);
    if (libres.length === 1) agregar(libres[0].mac);
    else setAviso(busqueda.trim() ? "Elige un AP de los resultados o escribe una MAC completa (AA:BB:CC:DD:EE:FF)." : null);
  };

  return (
    <section aria-labelledby="titulo-lista-negra" className="mt-8">
      <h2 id="titulo-lista-negra" className="text-lg font-semibold">Lista negra</h2>
      <p className="text-sm text-secundario">
        Estos AP no se muestran en ninguna pantalla ni cuentan en alarmas, reportes ni totales. Sus datos se siguen guardando: si lo quitás, vuelve con su historia. Hasta {MAX_EXCLUIDOS}.
      </p>
      <label htmlFor="buscar-lista-negra" className="mt-3 block text-sm font-medium">Buscar AP por nombre o MAC, o pegar una MAC</label>
      <input
        id="buscar-lista-negra" type="search" value={busqueda} autoComplete="off" spellCheck={false}
        aria-describedby="aviso-lista-negra" aria-controls="resultados-lista-negra"
        onChange={(e) => { setBusqueda(e.target.value); setAviso(null); }} onKeyDown={alTeclear}
        placeholder="Ej.: Yrigoyen o AA:BB:CC:DD:EE:FF"
        className={`${CLASE_CAMPO} mt-1 w-full max-w-md border-borde`}
      />
      {aps.error && <p className="mt-1 text-sm text-secundario">No se pudo cargar la lista de AP; igual se puede pegar una MAC.</p>}
      <div id="aviso-lista-negra" role="status" aria-live="polite"><MensajeError id="aviso-lista-negra-texto" texto={aviso} /></div>
      <ul id="resultados-lista-negra" aria-label="Resultados de la búsqueda" className="mt-2 max-w-md divide-y divide-borde">
        {resultados.map((r) => (
          <li key={r.mac} className="flex items-center justify-between gap-2 py-1 text-sm">
            <span className="min-w-0">
              <span className="block truncate">{r.aMano ? "MAC escrita a mano" : r.nombre ?? "Sin nombre"}</span>
              <span className="numero block text-secundario">{r.mac}</span>
            </span>
            {r.enLista ? <span className="text-secundario">Ya está en la lista</span> : (
              <button type="button" onClick={() => agregar(r.mac)} aria-label={`Agregar ${r.nombre ?? r.mac} a la lista negra`}
                className="inline-flex min-h-11 items-center gap-1.5 rounded border border-borde px-3 hover:bg-tarjeta sm:min-h-9">
                <Plus aria-hidden="true" size={16} />Agregar
              </button>
            )}
          </li>
        ))}
        {busqueda.trim() && resultados.length === 0 && <li className="py-1 text-sm text-secundario">Ningún AP coincide. Para uno que todavía no aparece, pega su MAC completa.</li>}
      </ul>

      <div className="mt-3 max-w-xl overflow-x-auto rounded-xl border border-borde bg-tarjeta">
        <table className="w-full border-collapse text-sm">
          <caption className="solo-lector">AP en lista negra</caption>
          <thead>
            <tr className="text-left text-secundario">
              <th scope="col" className="px-2 py-1 font-normal">Nombre</th>
              <th scope="col" className="px-2 py-1 font-normal">MAC</th>
              <th scope="col" className="px-2 py-1 font-normal"><span className="solo-lector">Quitar</span></th>
            </tr>
          </thead>
          <tbody>
            {filas.map((f) => (
              <tr key={f.mac} className="border-t border-borde">
                <td className="px-2 py-1">{f.nombre ?? <span className="text-secundario">Sin nombre</span>}</td>
                <td className="numero px-2 py-1">{f.mac}</td>
                <td className="px-2 py-1 text-right">
                  <button type="button" onClick={() => { setAviso(null); onCambio(quitarMac(lista, f.mac)); }} aria-label={`Quitar ${f.nombre ?? f.mac} de la lista negra`}
                    className="inline-flex min-h-11 items-center gap-1.5 rounded border border-borde px-3 hover:bg-fondo sm:min-h-9">
                    <Trash2 aria-hidden="true" size={16} />Quitar
                  </button>
                </td>
              </tr>
            ))}
            {filas.length === 0 && <tr><td colSpan={3} className="px-2 py-2 text-secundario">La lista negra está vacía.</td></tr>}
          </tbody>
        </table>
      </div>
      <MensajeError id="error-excluidos" texto={error} />
    </section>
  );
}
