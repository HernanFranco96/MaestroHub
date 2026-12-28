import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { AppWindow, Radio, Search, TowerControl } from "lucide-react";
import { useApi } from "../hooks/useApi.js";
import { abrirModal } from "../utils/dialogo.js";
import { moverActivo, resultadosPaleta } from "../utils/paleta.js";

const ICONOS = { Pantallas: AppWindow, Torres: TowerControl, AP: Radio };

// Cuadro de búsqueda (Ctrl+K): se escribe, se elige con las flechas y Enter abre. El foco queda siempre en el campo; la
// opción activa se anuncia con aria-activedescendant.
export default function BuscadorRapido({ paginas, alCerrar }) {
  const ref = useRef(null);
  const base = useId();
  const navegar = useNavigate();
  const aps = useApi("/api/aps");
  const [texto, setTexto] = useState("");
  const [activo, setActivo] = useState(0);
  const lista = useMemo(() => resultadosPaleta(texto, { aps: aps.datos, paginas }), [texto, aps.datos, paginas]);
  const cerrar = useRef(alCerrar);
  useEffect(() => { cerrar.current = alCerrar; });

  useEffect(() => {
    const previo = document.activeElement;
    const limpiar = abrirModal(ref.current, () => cerrar.current(), () => cerrar.current());
    return () => {
      limpiar();
      if (previo instanceof HTMLElement && previo.isConnected) previo.focus();
    };
  }, []);
  useEffect(() => { document.getElementById(`${base}-${activo}`)?.scrollIntoView({ block: "nearest" }); }, [activo, base]);

  const abrir = (r) => { if (r) { alCerrar(); navegar(r.a); } };
  const teclear = (e) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      setActivo((i) => moverActivo(i, e.key === "ArrowDown" ? 1 : -1, lista.length));
    } else if (e.key === "Enter") {
      e.preventDefault();
      abrir(lista[activo]);
    }
  };
  const buscando = texto.trim() !== "";
  const mensaje = buscando && aps.error ? "No se pudo cargar la lista de AP; solo se buscan pantallas."
    : buscando && !aps.datos ? "Cargando los AP"
      : lista.length === 0 ? "Nada coincide con esa búsqueda." : null;

  return (
    <dialog ref={ref} aria-label="Buscar" className="mx-auto mt-[12vh] w-[min(36rem,calc(100vw-2rem))] overflow-hidden tarjeta p-0 text-texto shadow-flotante backdrop:bg-black/50">
      <div className="flex items-center gap-2 border-b border-borde px-4">
        <Search aria-hidden="true" size={18} className="shrink-0 text-secundario" />
        <input
          type="text" role="combobox" aria-label="Buscar un AP, una torre o una pantalla" aria-expanded={lista.length > 0} aria-controls={`${base}-lista`}
          aria-activedescendant={lista[activo] ? `${base}-${activo}` : undefined} aria-autocomplete="list" autoComplete="off" spellCheck={false} autoFocus
          value={texto} onChange={(e) => { setTexto(e.target.value); setActivo(0); }} onKeyDown={teclear}
          placeholder="Buscar AP, torre, IP o MAC" className="min-h-14 min-w-0 flex-1 bg-transparent text-base outline-none!"
        />
        <kbd className="rounded border border-borde px-1.5 py-0.5 text-xs text-secundario">Esc</kbd>
      </div>
      <ul id={`${base}-lista`} role="listbox" aria-label="Resultados" className="max-h-[50vh] overflow-y-auto p-2">
        {lista.map((r, i) => {
          const Icono = ICONOS[r.grupo];
          return (
            <li key={r.clave} id={`${base}-${i}`} role="option" aria-selected={i === activo} onClick={() => abrir(r)} onMouseMove={() => setActivo(i)}
              className={`flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-3 text-sm ${i === activo ? "bg-acento text-sobre-acento" : ""}`}>
              <Icono aria-hidden="true" size={16} className="shrink-0" />
              <span className="min-w-0 truncate font-medium">{r.texto}</span>
              <span className={`ml-auto shrink-0 text-xs ${i === activo ? "" : "text-secundario"}`}>{r.detalle ?? (r.grupo === "Pantallas" ? "Pantalla" : r.grupo)}</span>
            </li>
          );
        })}
      </ul>
      <p role="status" className={mensaje ? "px-4 pb-4 text-sm text-secundario" : "solo-lector"}>{mensaje ?? `${lista.length} resultados`}</p>
    </dialog>
  );
}
