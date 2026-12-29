import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { CheckCircle2, ChevronRight, Loader2 } from "lucide-react";
import AvisoSinGuardar from "../componentes/AvisoSinGuardar.jsx";
import Ayuda from "../componentes/Ayuda.jsx";
import CargaApi from "../componentes/CargaApi.jsx";
import CampoAjuste, { MensajeError } from "../componentes/CampoAjuste.jsx";
import HistorialAjustes from "../componentes/HistorialAjustes.jsx";
import TarjetaCopias from "../componentes/TarjetaCopias.jsx";
import { CajaListaNegra, TablaModelos } from "../componentes/ListasAjustes.jsx";
import { pedirEscritura, useApi } from "../hooks/useApi.js";
import { aFormulario, erroresDeServidor, agruparCampos, hayCambios, validarFormulario } from "../utils/ajustes.js";

// PUT de los ajustes. Devuelve { config } si se guardó o { mensaje, errores? } si no.
async function guardarAjustes(cuerpo, form) {
  let res;
  try {
    res = await pedirEscritura("/api/config", { method: "PUT", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify(cuerpo) });
  } catch {
    return { mensaje: "No se pudo conectar con el servidor. No se guardó nada." };
  }
  if (res.status === 401) {
    return { mensaje: "Hace falta iniciar sesión con un usuario autorizado para cambiar ajustes. No se guardó nada." };
  }
  const json = await res.json().catch(() => null);
  if (res.status === 400 && Array.isArray(json?.errores)) {
    return { mensaje: "El servidor rechazó algunos valores. Corrígelos y vuelve a guardar.", errores: erroresDeServidor(json.errores, form) };
  }
  if (!res.ok) return { mensaje: `No se pudo guardar (error ${res.status}). Sigue vigente la configuración anterior.` };
  return json?.umbrales ? { config: json } : { mensaje: "El servidor devolvió una respuesta ilegible." };
}

const SECCIONES_VISTA = agruparCampos();

// Una sección de umbrales. Las plegadas arrancan cerradas, pero se abren solas si un campo suyo tiene error
// (si no, un error de validación quedaría escondido y el guardado parecería no hacer nada).
function Seccion({ seccion, form, errores, onCambio }) {
  const hayError = seccion.campos.some((c) => errores[`umbrales.${c.clave}`]);
  const [abierta, setAbierta] = useState(!seccion.plegada);
  useEffect(() => { if (hayError) setAbierta(true); }, [hayError]);
  const lista = (
    <div className="divide-y divide-borde tarjeta px-3">
      {seccion.campos.map((c) => (
        <CampoAjuste key={c.clave} campo={c} valor={form.campos[c.clave]} error={errores[`umbrales.${c.clave}`]} onCambio={onCambio} />
      ))}
    </div>
  );
  if (!seccion.plegada) {
    return (
      <section className="mt-6">
        <h2 className="text-lg font-semibold">{seccion.titulo}</h2>
        {seccion.nota && <p className="mb-2 text-sm text-secundario">{seccion.nota}</p>}
        {lista}
      </section>
    );
  }
  return (
    <details className="group mt-6" open={abierta} onToggle={(e) => setAbierta(e.currentTarget.open)}>
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1 sm:min-h-9">
        <ChevronRight aria-hidden="true" size={18} className="transition-transform group-open:rotate-90" />
        <h2 className="text-lg font-semibold">{seccion.titulo}</h2>
      </summary>
      {seccion.nota && <p className="mb-2 text-sm text-secundario">{seccion.nota}</p>}
      {lista}
    </details>
  );
}

function Formulario({ config, alGuardar }) {
  const [form, setForm] = useState(() => aFormulario(config));
  const [errores, setErrores] = useState({});
  const [estado, setEstado] = useState({ fase: "quieto" }); // quieto | guardando | ok | error

  const sucio = hayCambios(form, config);
  const descartar = () => { setForm(aFormulario(config)); setErrores({}); setEstado({ fase: "quieto" }); };

  const enviar = async (e) => {
    e.preventDefault();
    const { errores: locales, cuerpo } = validarFormulario(form);
    setErrores(locales);
    if (!cuerpo) {
      setEstado({ fase: "error", mensaje: "Hay valores que corregir. Revisa los campos marcados." });
      return;
    }
    setEstado({ fase: "guardando" });
    const r = await guardarAjustes(cuerpo, form);
    if (!r.config) {
      setErrores(r.errores ?? {});
      setEstado({ fase: "error", mensaje: r.mensaje });
      return;
    }
    setForm(aFormulario(r.config));
    setErrores({});
    setEstado({ fase: "ok" });
    alGuardar(r.config);
  };

  const cambiarCampo = (clave, valor) => setForm((f) => ({ ...f, campos: { ...f.campos, [clave]: valor } }));

  return (
    <form onSubmit={enviar} noValidate aria-busy={estado.fase === "guardando"}>
      {SECCIONES_VISTA.map((s) => <Seccion key={s.titulo} seccion={s} form={form} errores={errores} onCambio={cambiarCampo} />)}
      <TablaModelos modelos={form.modelos} errores={errores} onCambio={(modelos) => setForm((f) => ({ ...f, modelos }))} />
      <CajaListaNegra lista={form.excluidos} nombres={config.nombresExcluidos} error={errores.excluidos} onCambio={(excluidos) => setForm((f) => ({ ...f, excluidos }))} />
      <AvisoSinGuardar activo={sucio} />
      <MensajeError id="error-general" texto={errores.general} />

      <div className="sticky bottom-0 z-10 mt-8 flex flex-wrap items-center gap-3 border-t border-borde bg-fondo py-3">
        <button type="submit" disabled={estado.fase === "guardando"}
          className="boton-principal">
          {estado.fase === "guardando" && <Loader2 aria-hidden="true" size={16} className="animate-spin" />}
          {estado.fase === "guardando" ? "Guardando" : "Guardar cambios"}
        </button>
        {sucio && estado.fase !== "guardando" && <button type="button" className="boton" onClick={descartar}>Descartar</button>}
        <div role="status" aria-live="polite" className="text-sm">
          {sucio && estado.fase !== "error" && <p className="font-medium text-atencion-texto">Hay cambios sin guardar.</p>}
          {!sucio && estado.fase === "ok" && (
            <p className="flex items-center gap-1.5"><CheckCircle2 aria-hidden="true" size={16} />Guardado. Se aplica desde la próxima ronda, sin reiniciar.</p>
          )}
          {estado.fase === "error" && <p role="alert" className="text-critico-texto">{estado.mensaje}</p>}
        </div>
      </div>
    </form>
  );
}

// Ajustes: umbrales del comparador, umbrales por modelo y lista negra de AP, con historial de cambios.
export default function Ajustes() {
  const api = useApi("/api/config");
  const [guardada, setGuardada] = useState(null);
  const config = guardada ?? api.datos;

  return (
    <div>
      <h1 className="flex items-center gap-1 text-2xl font-semibold tracking-tight">
        Ajustes
        <Ayuda texto="Estos valores deciden cuándo se avisa. Los cambios se aplican en la ronda siguiente, sin reiniciar, y quedan registrados con quién los hizo." />
      </h1>
      <p className="mt-1 text-sm"><Link to="/ajustes/usuarios" className="underline underline-offset-2">Usuarios</Link></p>
      <TarjetaCopias />
      {config ? (
        <>
          <Formulario config={config} alGuardar={setGuardada} />
          <HistorialAjustes historial={config.historial ?? []} />
        </>
      ) : (
        <div className="mt-4"><CargaApi datos={api.datos} error={api.error} cargando={api.cargando} reintentar={api.reintentar} queEs="Los ajustes" /></div>
      )}
    </div>
  );
}
