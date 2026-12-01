import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { AlertTriangle, Check, Loader2, X } from "lucide-react";
import ChipGravedad from "./ChipGravedad.jsx";
import DialogoReconocer from "./DialogoReconocer.jsx";
import { pedirJson } from "../hooks/useApi.js";
import { accionSobreVista, baseVista, confirmarMotivo, enlaceDetalleVista, esIncidenteVista, mismaRuta, valoresCorreccion } from "../utils/alarma.js";
import { ETIQUETA_TIPO, textoClientes, textoDonde, textoEstado } from "../utils/alarmasNoc.js";

const BOTON = "inline-flex min-h-11 items-center gap-1.5 rounded border border-borde px-3 text-sm hover:bg-fondo disabled:opacity-60 sm:min-h-9";

// Resumen de una alarma (VistaAlarma): qué pasa, motivo probable con sus señales y las acciones para confirmarlo o corregirlo.
// props: vista, alCambiar (se llama tras una escritura, o tras un 409, para recargar).
export default function ResumenAlarma({ vista, alCambiar }) {
  const [corrigiendo, setCorrigiendo] = useState(null); // valores con que abre el diálogo, o null
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState(null);
  const montado = useRef(true);
  useEffect(() => { montado.current = true; return () => { montado.current = false; }; }, []);
  const { pathname } = useLocation();
  const incidente = esIncidenteVista(vista);
  const reconocida = accionSobreVista(vista) === "clasificar"; // reconocida o cerrada: Corregir solo clasifica
  const eventoId = vista.eventoIds?.[0] ?? vista.id;
  // Desde la pantalla de ese mismo detalle el enlace no se ofrece (llevaría a la misma página).
  const detalle = enlaceDetalleVista(vista);
  const esMismaPagina = mismaRuta(pathname, detalle);

  async function confirmar() {
    setEnviando(true);
    setError(null);
    const r = await confirmarMotivo(vista);
    setEnviando(false);
    if (r.ok || r.recargar) alCambiar?.();
    if (!r.ok) setError(r.mensaje);
  }

  // En Guardar causa de un evento se lee primero la clasificación vigente: guardar sin su nota la borraría.
  async function corregir() {
    let alarma = null;
    let fallo = null;
    if (reconocida && !incidente) {
      setEnviando(true);
      try { alarma = await pedirJson(`/api/alarmas/${encodeURIComponent(eventoId)}`); } catch (err) { fallo = err; /* se avisa en el diálogo, según el fallo */ }
      if (!montado.current) return; // se fue de la pantalla durante la lectura: no hay a quién avisar
      setEnviando(false);
    }
    setCorrigiendo(valoresCorreccion(vista, alarma, fallo));
  }

  return (
    <section aria-label={`Alarma ${vista.nombre}`} className="rounded-xl border border-borde bg-tarjeta p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-base font-semibold">{textoDonde(vista)}</h2>
        <ChipGravedad gravedad={vista.gravedad} />
      </div>
      {vista.rotulo && (
        <p className="mt-1 flex items-center gap-1.5 text-sm font-medium text-atencion-texto">
          <AlertTriangle aria-hidden="true" size={16} className="shrink-0" />{vista.rotulo}
        </p>
      )}
      <p className="mt-1 text-sm text-secundario">
        {ETIQUETA_TIPO[vista.tipo] ?? vista.tipo} · {textoEstado(vista)} · Clientes <span className="numero">{textoClientes(vista)}</span>
      </p>
      <p className="mt-2 text-sm"><span className="font-medium">Motivo probable:</span> {vista.motivo?.texto ?? "sin dato"}</p>
      {vista.senales?.length > 0 && (
        <ul className="mt-2 space-y-1 text-sm">
          {vista.senales.map((s) => (
            <li key={s.clave} className="flex items-start gap-2">
              {s.ok ? <Check aria-hidden="true" size={16} className="mt-0.5 shrink-0" /> : <X aria-hidden="true" size={16} className="mt-0.5 shrink-0" />}
              <span>
                <span className="sr-only">{s.ok ? "Sí: " : "No: "}</span>
                {s.texto}{s.valor != null && s.valor !== "" && <span className="numero text-secundario"> · {String(s.valor)}</span>}
              </span>
            </li>
          ))}
        </ul>
      )}
      {vista.tipo === "torre_sin_contacto" && <p className="mt-2 text-sm text-secundario">Confirmar luz o enlace en las otras herramientas</p>}
      {error && <p role="alert" className="mt-2 text-sm text-critico-texto">{error}</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        {vista.causaSugerida && (
          <button type="button" className={`${BOTON} bg-acento text-sobre-acento hover:bg-acento/90`} disabled={enviando} onClick={confirmar}>
            {enviando && <Loader2 aria-hidden="true" size={16} className="animate-spin" />}
            Confirmar motivo
          </button>
        )}
        <button type="button" className={BOTON} disabled={enviando} onClick={corregir}>Corregir</button>
        {!esMismaPagina && <Link to={detalle} className={BOTON}>Abrir detalle</Link>}
      </div>
      {corrigiendo && (
        <DialogoReconocer
          base={baseVista(vista)} alarmaId={incidente ? null : eventoId} incidenteId={incidente ? vista.id : null} reconocida={reconocida}
          actual={corrigiendo.actual} causaInicial={corrigiendo.causaInicial} aviso={corrigiendo.avisoNota}
          alCerrar={() => setCorrigiendo(null)} alHecho={() => alCambiar?.()}
        />
      )}
    </section>
  );
}
