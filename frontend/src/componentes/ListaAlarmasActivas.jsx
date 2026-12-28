import { memo } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, ChevronRight } from "lucide-react";
import ChipGravedad from "./ChipGravedad.jsx";
import { useMinuto } from "../hooks/useMinuto.js";
import { ETIQUETA_TIPO } from "../utils/alarmasNoc.js";
import { formatoMiles } from "../utils/ahoraNoc.js";
import { formatearAntiguedad } from "../utils/formato.js";

// Clases completas por gravedad (Tailwind no ve nombres armados con texto).
const BORDE = { critica: "border-l-g-critica", alta: "border-l-g-alta", media: "border-l-g-media", info: "border-l-g-info" };
const hace = (ts, incierto = false, ahora = Date.now()) => (typeof ts === "number" ? `hace ${incierto ? "más de " : ""}${formatearAntiguedad((ahora - ts) / 1000)}` : "");

function textoPerdidos(a) {
  if (typeof a.clientesPerdidos !== "number") return "clientes perdidos: sin dato";
  return a.clientesPerdidos === 0 ? "sin clientes perdidos" : `−${formatoMiles(a.clientesPerdidos)} clientes`;
}

const DESTACADA = { nueva: "Nueva", empeoro: "Empeoró" };

function Item({ alarma, elegido, alElegir, ahora, destacada }) {
  const ap = alarma.apAfectados ?? alarma.macs?.length ?? null;
  return (
    <li>
      <button type="button" onClick={() => alElegir(alarma.id)} aria-current={elegido ? "true" : undefined}
        className={`block w-full rounded-lg border border-l-4 border-borde bg-tarjeta px-3 py-2 text-left hover:bg-fondo ${BORDE[alarma.gravedad] ?? BORDE.info} ${elegido ? "outline-2 outline-acento" : ""} ${destacada ? "pulso-nueva" : ""}`}>
        <span className="flex items-baseline gap-2">
          <span className="min-w-0 flex-1 truncate font-medium" title={alarma.nombre ?? ""}>{alarma.nombre ?? "sin nombre"}</span>
          {destacada && <span className="shrink-0 self-center rounded-full bg-[#DC2626] px-2 text-xs font-semibold leading-5 text-white">{DESTACADA[destacada]}</span>}
          {ap != null && <span className="numero shrink-0 text-sm text-secundario">{ap} AP</span>}
        </span>
        {alarma.rotulo && (
          <span className="mt-0.5 flex items-center gap-1 text-xs font-medium text-atencion-texto">
            <AlertTriangle aria-hidden="true" size={12} className="shrink-0" />{alarma.rotulo}
          </span>
        )}
        <span className="mt-0.5 block text-sm">
          <span className="numero font-semibold">{textoPerdidos(alarma)}</span>
          <span className="text-secundario"> · {hace(alarma.inicioTs, false, ahora)}</span>
        </span>
        <span className="mt-1 flex flex-wrap items-center gap-1.5 text-xs">
          <ChipGravedad gravedad={alarma.gravedad} />
          <span className="text-secundario">{ETIQUETA_TIPO[alarma.tipo] ?? alarma.tipo}</span>
          {alarma.estado === "reconocido" && <span className="text-secundario">· reconocida</span>}
        </span>
        {alarma.tipo === "torre_sin_contacto" && (
          <span className="mt-1 block text-xs text-secundario">Confirmar luz o enlace en las otras herramientas</span>
        )}
      </button>
    </li>
  );
}

// Sin contacto prolongado: AP que siguen sin responder hace mucho; lista compacta debajo de las activas.
function SinContacto({ lista, ahora }) {
  if (!lista?.length) return null;
  return (
    <details className="mt-3 rounded-lg border border-dashed border-borde bg-tarjeta">
      <summary className="flex min-h-11 cursor-pointer items-center gap-1 px-3 text-sm text-secundario sm:min-h-9">
        <ChevronRight aria-hidden="true" size={14} />Sin contacto prolongado ({lista.length})
      </summary>
      <ul className="border-t border-borde">
        {lista.map((e) => (
          <li key={e.id} className="border-t border-borde px-3 py-1.5 text-sm first:border-t-0">
            <Link to={`/alarmas/${encodeURIComponent(e.id)}`} className="font-medium underline underline-offset-2">{e.nombreAp ?? e.mac}</Link>
            <span className="block text-secundario">{e.torre ? `${e.torre} · ` : ""}sin contacto {hace(e.inicioTs, e.inicioIncierto === true, ahora)}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}

// Columna izquierda de Ahora: alarmas activas (ya ordenadas por gravedad y clientes perdidos) y el sin contacto prolongado.
// vigente = datos frescos: solo entonces se afirma que no hay alarmas. errorLectura: el servidor no pudo leerlas.
function ListaAlarmasActivas({ alarmas, elegidaId, alElegir, sinContacto, vigente, errorLectura = false, destacadas = null }) {
  const n = alarmas.length;
  const ahora = useMinuto(); // el «hace X» se renueva cada minuto aunque no llegue nada nuevo
  return (
    <section aria-labelledby="titulo-activas">
      <h2 id="titulo-activas" className="text-sm font-semibold uppercase tracking-wide text-secundario">
        {n === 0 ? "Alarmas activas" : `${n} ${n === 1 ? "alarma activa" : "alarmas activas"}`}
      </h2>
      {!vigente && n > 0 && <p className="mt-1 text-sm text-critico-texto">Sin datos vigentes: es lo último que se supo.</p>}
      {n === 0 && errorLectura ? (
        <p className="mt-2 flex items-center gap-2 rounded-lg border border-atencion bg-atencion-fondo p-3 text-sm font-medium text-atencion-texto">
          <AlertTriangle aria-hidden="true" size={16} className="shrink-0" />No se pudieron leer las alarmas activas.
        </p>
      ) : n === 0 ? (
        <p className="mt-2 rounded-lg border border-borde bg-tarjeta p-3 text-sm">
          {vigente ? "Ninguna alarma activa." : "Sin datos vigentes: no se puede confirmar si hay alarmas activas."}
        </p>
      ) : (
        <ul className="mt-2 space-y-1.5">
          {alarmas.map((a) => <Item key={a.id} alarma={a} elegido={a.id === elegidaId} alElegir={alElegir} ahora={ahora} destacada={destacadas?.get(a.id)?.tipo} />)}
        </ul>
      )}
      <SinContacto lista={sinContacto} ahora={ahora} />
    </section>
  );
}

export default memo(ListaAlarmasActivas);
