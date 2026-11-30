import { useState } from "react";
import { CheckCircle2, Loader2 } from "lucide-react";
import CampoTexto from "../componentes/CampoTexto.jsx";
import { useSesion } from "../hooks/useSesion.js";
import { enviarUsuarios, validarClaveNueva } from "../utils/usuarios.js";
import { guardarPreferenciasAviso, leerPreferenciasAviso } from "../utils/avisos.js";
import { avisarCambioAudio, desbloquearAudio, notificacionesDisponibles, sonar } from "../hooks/useAvisos.js";

// Cambiar la propia contraseña (todos los roles). El servidor cierra las demás sesiones y abre una nueva para esta.
// Avisos de alarmas nuevas: preferencias del operador en este navegador (el sonido debe activarlo él con un clic).
function PreferenciasAviso() {
  const [p, setP] = useState(() => leerPreferenciasAviso());
  const [permiso, setPermiso] = useState(() => (notificacionesDisponibles() ? Notification.permission : null));
  const cambiar = (cambio) => {
    const nuevo = { ...p, ...cambio };
    setP(nuevo);
    guardarPreferenciasAviso(nuevo);
    // Activar el sonido es un gesto del operador: es cuando el navegador deja arrancar el audio.
    if (cambio.sonido === true) desbloquearAudio();
    else avisarCambioAudio(); // el aviso «Sonido bloqueado» se vuelve a calcular
  };
  const probar = () => {
    desbloquearAudio();
    sonar();
  };
  return (
    <section className="mt-6 max-w-md">
      <h2 className="text-lg font-semibold">Avisos de alarmas</h2>
      <div className="mt-3 space-y-3 rounded-xl border border-borde bg-tarjeta p-4 text-sm">
        <label className="flex min-h-11 items-center gap-2 sm:min-h-9">
          <input type="checkbox" checked={p.sonido} onChange={(e) => cambiar({ sonido: e.target.checked })} />
          Sonido al aparecer una alarma nueva
        </label>
        <label className="block">
          <span className="block">Avisar desde la gravedad</span>
          <select value={p.minimo} onChange={(e) => cambiar({ minimo: e.target.value })} className="mt-1 min-h-11 w-full rounded border border-borde bg-fondo px-2 sm:min-h-9">
            <option value="critica">Crítica</option>
            <option value="alta">Alta</option>
            <option value="media">Media</option>
          </select>
        </label>
        <button type="button" onClick={probar} className="inline-flex min-h-11 items-center rounded border border-borde px-4 font-semibold sm:min-h-9">
          Probar sonido
        </button>
        {permiso === null && <p className="text-secundario">Las notificaciones del navegador necesitan HTTPS; con esta conexión no están disponibles.</p>}
        {permiso === "default" && (
          <button type="button" onClick={() => Notification.requestPermission().then(setPermiso)} className="inline-flex min-h-11 items-center rounded border border-borde px-4 font-semibold sm:min-h-9">
            Permitir notificaciones
          </button>
        )}
        {permiso === "granted" && <p className="text-secundario">Notificaciones del navegador permitidas.</p>}
        {permiso === "denied" && <p className="text-secundario">Las notificaciones están bloqueadas en este navegador.</p>}
      </div>
    </section>
  );
}

export default function Cuenta() {
  const { usuario, nombre } = useSesion();
  const [v, setV] = useState({ actual: "", nueva: "", confirmar: "" });
  const [errores, setErrores] = useState({});
  const [estado, setEstado] = useState({ fase: "quieto" }); // quieto | enviando | ok | error
  const poner = (k) => (e) => setV((x) => ({ ...x, [k]: e.target.value }));

  async function enviar(ev) {
    ev.preventDefault();
    const e = {};
    if (!v.actual) e.actual = "Escribe tu contraseña actual.";
    const malNueva = validarClaveNueva(v.nueva, v.confirmar);
    if (malNueva) e[malNueva.includes("coinciden") ? "confirmar" : "nueva"] = malNueva;
    setErrores(e);
    if (Object.keys(e).length) { setEstado({ fase: "quieto" }); return; }
    setEstado({ fase: "enviando" });
    const r = await enviarUsuarios("/api/sesion/clave", "PUT", { actual: v.actual, nueva: v.nueva });
    if (r.ok) {
      setV({ actual: "", nueva: "", confirmar: "" });
      setEstado({ fase: "ok" });
      return;
    }
    if (r.codigo === "clave_actual") setErrores({ actual: r.mensaje });
    setEstado({ fase: "error", mensaje: r.mensaje });
  }

  const enviando = estado.fase === "enviando";
  return (
    <>
    <section className="max-w-md">
      <h1 className="text-xl font-semibold">Mi contraseña</h1>
      <p className="mt-1 text-sm text-secundario">{nombre ?? usuario}</p>
      <form onSubmit={enviar} noValidate aria-busy={enviando} className="mt-3 space-y-3 rounded-xl border border-borde bg-tarjeta p-4">
        <CampoTexto etiqueta="Contraseña actual" type="password" autoComplete="current-password" value={v.actual} onChange={poner("actual")} error={errores.actual} disabled={enviando} />
        <CampoTexto etiqueta="Contraseña nueva (10 caracteres o más)" type="password" autoComplete="new-password" value={v.nueva} onChange={poner("nueva")} error={errores.nueva} disabled={enviando} />
        <CampoTexto etiqueta="Repetir la contraseña nueva" type="password" autoComplete="new-password" value={v.confirmar} onChange={poner("confirmar")} error={errores.confirmar} disabled={enviando} />
        {estado.fase === "error" && !errores.actual && <p role="alert" className="text-sm text-critico-texto">{estado.mensaje}</p>}
        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" disabled={enviando} className="inline-flex min-h-11 items-center gap-2 rounded border border-borde bg-texto px-4 text-sm font-semibold text-fondo disabled:opacity-60 sm:min-h-9">
            {enviando && <Loader2 aria-hidden="true" size={16} className="animate-spin" />}
            {enviando ? "Guardando" : "Cambiar contraseña"}
          </button>
          <div role="status" aria-live="polite" className="text-sm">
            {estado.fase === "ok" && <p className="flex items-center gap-1.5"><CheckCircle2 aria-hidden="true" size={16} />Contraseña cambiada.</p>}
          </div>
        </div>
      </form>
    </section>
    <PreferenciasAviso />
    </>
  );
}
