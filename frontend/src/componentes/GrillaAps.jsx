import { memo, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Eye, EyeOff } from "lucide-react";
import Ayuda from "./Ayuda.jsx";
import { estabilizarFilas, filaVista, filtrarYOrdenar, gravedadEfectiva, horaCorta, opcionesFiltro } from "../utils/ahora.js";

const CLASE_CELDA = {
  normal: "text-texto",
  evento: "bg-atencion/20 font-semibold text-atencion-texto",
  sin_contacto: "bg-critico/20 font-semibold text-critico-texto",
  sin_datos: "text-sin-datos",
};
const GRAVEDAD = { 3: "Sin contacto", 2: "Evento activo", 1: "Evento cerrado", 0: "Sin eventos" };
const claseCampo = "min-h-11 rounded border border-borde bg-fondo px-2 text-sm text-texto sm:min-h-9";

const Celda = ({ c, extra = "" }) => (
  <td title={c.titulo} aria-label={c.titulo} className={`px-1.5 py-1 text-center text-[13px] ${CLASE_CELDA[c.simbolo]} ${extra}`}>
    {c.texto}
  </td>
);

// Solo se vuelve a dibujar si cambió algo de la fila: estabilizarFilas reutiliza el objeto de la ronda anterior.
const FilaAp = memo(function FilaAp({ fila }) {
  return (
    <tr className="border-t border-borde">
      <th scope="row" className="sticky left-0 z-10 max-w-48 border-r border-borde bg-tarjeta px-2 py-1 text-left text-sm font-normal">
        <Link to={`/ap/${encodeURIComponent(fila.mac)}`} className="block truncate underline underline-offset-2">
          {fila.nombre ?? fila.mac}
        </Link>
        <span className="block truncate text-sm text-secundario">
          {fila.excluido ? "Excluido (no se evalúa)" : GRAVEDAD[fila.gravedad] ?? ""}{fila.torre ? ` · ${fila.torre}` : ""}
        </span>
      </th>
      {fila.celdas.map((c) => <Celda key={c.ts} c={c} />)}
      <Celda c={fila.ultimo} extra="border-l border-borde" />
    </tr>
  );
});

// Grilla de AP por tiempo: última hora en tramos de 5 min y el último valor aparte. Por defecto solo las AP con
// gravedad > 0; "Ver todos" muestra las demás. vigente = false deja todas las celdas en "sin datos".
function GrillaAps({ grilla, vigente }) {
  const [torre, setTorre] = useState("");
  const [red, setRed] = useState("");
  const [verTodos, setVerTodos] = useState(false);
  const previas = useRef(new Map());
  const filas = grilla?.filas;
  const pasos = grilla?.pasos;

  const opciones = useMemo(() => opcionesFiltro(filas), [filas]);
  const visibles = useMemo(() => {
    if (!filas || !pasos) return [];
    const vistas = filtrarYOrdenar(filas, { torre, red, verTodos }).map((f) => filaVista(f, pasos, vigente));
    return estabilizarFilas(previas.current, vistas);
  }, [filas, pasos, torre, red, verTodos, vigente]);
  // La referencia se actualiza fuera del render, ya con lo que se dibujó.
  useEffect(() => {
    previas.current = new Map(visibles.map((f) => [f.mac, f]));
  }, [visibles]);

  const total = filas?.length ?? 0;
  const ocultas = verTodos ? 0 : (filas ?? []).filter((f) => gravedadEfectiva(f) === 0 && (!torre || f.torre === torre) && (!red || f.red === red)).length;
  const columnas = visibles[0]?.celdas ?? [];

  return (
    <section aria-labelledby="titulo-grilla" className="mt-6">
      <div className="flex flex-wrap items-end gap-3">
        <h2 id="titulo-grilla" className="mr-auto flex items-center gap-1 text-lg font-semibold">AP en la última hora<Ayuda texto="Cada celda es un tramo de 5 min (mínimo de clientes). S/C: sin contacto. —: sin datos. !: con evento." /></h2>
        <label className="flex flex-col gap-1 text-sm text-secundario">
          Torre
          <select value={torre} onChange={(e) => setTorre(e.target.value)} className={claseCampo}>
            <option value="">Todas</option>
            {opciones.torres.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm text-secundario">
          Red
          <select value={red} onChange={(e) => setRed(e.target.value)} className={claseCampo}>
            <option value="">Todas</option>
            {opciones.redes.map((r) => <option key={r} value={r}>{r}</option>)}
          </select>
        </label>
        <button type="button" aria-pressed={verTodos} onClick={() => setVerTodos((v) => !v)}
          className="inline-flex min-h-11 items-center gap-1.5 rounded border border-borde px-3 text-sm hover:bg-tarjeta sm:min-h-9">
          {verTodos ? <EyeOff aria-hidden="true" size={16} /> : <Eye aria-hidden="true" size={16} />}
          {verTodos ? "Solo con alarma" : `Ver todos (${total})`}
        </button>
      </div>
      {ocultas > 0 && <p className="mt-2 text-sm text-secundario">{ocultas} AP sin eventos ocultas.</p>}

      {visibles.length === 0 ? (
        <p className="mt-3 rounded-xl border border-borde bg-tarjeta p-3 text-sm">
          {vigente ? "Ninguna AP con eventos en la última hora para este filtro." : "Sin datos vigentes."}
        </p>
      ) : (
        <div className="mt-3 overflow-x-auto rounded-xl border border-borde bg-tarjeta">
          <table className="w-full border-collapse">
            <caption className="solo-lector">Clientes por AP en la última hora, tramos de 5 minutos</caption>
            <thead>
              <tr className="text-sm text-secundario">
                <th scope="col" className="sticky left-0 z-10 border-r border-borde bg-tarjeta px-2 py-1 text-left font-normal">AP</th>
                {columnas.map((c) => <th key={c.ts} scope="col" className="px-1.5 py-1 text-center font-normal">{horaCorta(c.ts)}</th>)}
                <th scope="col" className="border-l border-borde px-1.5 py-1 text-center font-semibold text-texto">Ahora</th>
              </tr>
            </thead>
            <tbody>
              {visibles.map((f) => <FilaAp key={f.mac} fila={f} />)}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export default memo(GrillaAps);
