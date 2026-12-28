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

// Tono según cuánto cayó contra el máximo de la hora; evento y sin contacto tienen su propio color.
const CALOR = ["", "calor-1", "calor-2", "calor-3"];
const Celda = ({ c, extra = "" }) => (
  <td title={c.titulo} aria-label={c.titulo}
    className={`border-l border-tarjeta px-1.5 py-1 text-center text-[0.8125rem] ${CLASE_CELDA[c.simbolo]} ${CALOR[c.nivel ?? 0]} ${extra}`}>
    {c.texto}
  </td>
);

// Solo se vuelve a dibujar si cambió algo de la fila: estabilizarFilas reutiliza el objeto de la ronda anterior.
// conAlarma: el AP es parte de una alarma activa; se marca con un borde y con texto (el color solo no alcanza).
const FilaAp = memo(function FilaAp({ fila, conAlarma }) {
  const nombre = fila.nombre ?? fila.mac;
  const detalle = `${GRAVEDAD[fila.gravedad] ?? ""}${fila.torre ? ` · ${fila.torre}` : ""}`;
  return (
    <tr className="border-t border-borde">
      <th scope="row" title={`${nombre}${fila.torre ? ` · ${fila.torre}` : ""}${conAlarma ? " · alarma activa" : ""}`}
        className={`sticky left-0 z-10 max-w-48 border-r border-borde px-2 py-1 text-left text-sm font-normal ${conAlarma ? "border-l-4 border-l-g-critica bg-[color-mix(in_srgb,var(--color-g-critica-fondo)_40%,var(--color-tarjeta))]" : "bg-tarjeta"}`}>
        <Link to={`/ap/${encodeURIComponent(fila.mac)}`} className="block truncate underline underline-offset-2">
          {nombre}
        </Link>
        <span className="block truncate text-sm text-secundario">
          {conAlarma ? <span className="font-medium text-g-critica-texto">Alarma activa · </span> : null}{detalle}
        </span>
      </th>
      {fila.celdas.map((c) => <Celda key={c.ts} c={c} />)}
      <Celda c={fila.ultimo} extra="border-l-borde! font-semibold" />
    </tr>
  );
});

// Grilla de AP por tiempo: última hora en tramos de 5 min y el último valor aparte. Por defecto solo las AP con
// gravedad > 0; "Ver todos" muestra las demás. vigente = false deja todas las celdas en "sin datos".
// macsConAlarma: Set de MAC con alarma activa (se resaltan sus filas).
// monitor: sin filtros y ocupando el alto que sobra; el título dice cuántas son por si no entran todas.
function GrillaAps({ grilla, vigente, macsConAlarma = null, monitor = false }) {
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
    <section aria-labelledby="titulo-grilla" className={monitor ? "mt-4 flex min-h-60 flex-1 flex-col" : "mt-6"}>
      <div className="flex flex-wrap items-end gap-3">
        <h2 id="titulo-grilla" className="mr-auto flex items-center gap-1 text-lg font-semibold">{monitor ? `AP con eventos en la última hora: ${visibles.length}` : "AP en la última hora"}<Ayuda texto="Cada celda es un tramo de 5 min (mínimo de clientes). Azul más fuerte: más lejos del máximo de la hora de ese AP. S/C: sin contacto. —: sin datos. !: con evento." /></h2>
        {!monitor && <>
        <label className="flex flex-col gap-1 text-sm text-secundario">
          Torre
          <select value={torre} onChange={(e) => setTorre(e.target.value)} className="campo">
            <option value="">Todas</option>
            {opciones.torres.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm text-secundario">
          Red
          <select value={red} onChange={(e) => setRed(e.target.value)} className="campo">
            <option value="">Todas</option>
            {opciones.redes.map((r) => <option key={r} value={r}>{r}</option>)}
          </select>
        </label>
        <button type="button" aria-pressed={verTodos} onClick={() => setVerTodos((v) => !v)}
          className="boton">
          {verTodos ? <EyeOff aria-hidden="true" size={16} /> : <Eye aria-hidden="true" size={16} />}
          {verTodos ? "Solo con eventos" : `Ver todos (${total})`}
        </button>
        </>}
      </div>
      <p className="mt-2 text-sm text-secundario">
        Mínimo de clientes cada 5 min. Bajo el máximo de la hora:{" "}
        {[["calor-1", "10 %"], ["calor-2", "25 %"], ["calor-3", "50 % o más"]].map(([clase, t]) => (
          <span key={clase} className="mr-2 inline-flex items-center gap-1 whitespace-nowrap"><span aria-hidden="true" className={`size-3 rounded-sm border border-borde ${clase}`} />{t}</span>
        ))}
        · <span className="font-semibold text-critico-texto">S/C</span> sin contacto ·
        {" "}<span className="font-semibold text-atencion-texto">12!</span> con evento · — sin datos.
        {ocultas > 0 && !monitor && ` ${ocultas} AP sin eventos ocultas.`}
      </p>

      {visibles.length === 0 ? (
        <p className="mt-3 tarjeta p-3 text-sm">
          {vigente ? "Ninguna AP con eventos en la última hora para este filtro." : "Sin datos vigentes."}
        </p>
      ) : (
        <div className={`mt-3 tarjeta ${monitor ? "min-h-0 overflow-auto" : "overflow-x-auto"}`}>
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
              {visibles.map((f) => <FilaAp key={f.mac} fila={f} conAlarma={macsConAlarma?.has(f.mac) === true} />)}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export default memo(GrillaAps);
