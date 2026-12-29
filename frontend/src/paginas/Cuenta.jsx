import { useState, useSyncExternalStore } from "react";
import { CheckCircle2, Loader2, Monitor, Moon, Sun } from "lucide-react";
import Avatar from "../componentes/Avatar.jsx";
import CampoTexto from "../componentes/CampoTexto.jsx";
import RequisitosClave from "../componentes/RequisitosClave.jsx";
import { useSesion } from "../hooks/useSesion.js";
import { enviarUsuarios, etiquetaRol, validarClaveNueva } from "../utils/usuarios.js";
import { guardarPreferenciasAviso, leerPreferenciasAviso } from "../utils/avisos.js";
import { gestorTema } from "../utils/temaApp.js";
import { avisarCambioAudio, desbloquearAudio, notificacionesDisponibles, sonar } from "../hooks/useAvisos.js";

// Avisos de alarmas nuevas y de pérdida de contacto: preferencias del operador en este navegador (el sonido debe activarlo él con un clic).
function PreferenciasAviso() {
  const [p, setP] = useState(() => leerPreferenciasAviso());
  const [permiso, setPermiso] = useState(() => (notificacionesDisponibles() ? Notification.permission : null));
  const cambiar = (cambio) => {
    const nuevo = { ...p, ...cambio };
    setP(nuevo);
    guardarPreferenciasAviso(nuevo);
    // Activar el sonido es un gesto del operador: es cuando el navegador deja arrancar el audio.
    if (cambio.sonido === true || cambio.contacto === true) desbloquearAudio();
    else avisarCambioAudio(); // el aviso «Sonido bloqueado» se vuelve a calcular
  };
  // El gesto del clic crea o reanuda el audio; se espera a que quede listo antes de sonar.
  const probar = async (aviso) => {
    await desbloquearAudio();
    await sonar(aviso);
  };
  return (
    <section className="tarjeta p-4">
      <h2 className="text-lg font-semibold">Avisos</h2>
      <p className="text-sm text-secundario">Valen solo en este navegador.</p>
      <div className="mt-3 space-y-3 text-sm">
        <label className="flex min-h-11 items-center gap-2 sm:min-h-9">
          <input type="checkbox" checked={p.sonido} onChange={(e) => cambiar({ sonido: e.target.checked })} />
          Sonido al aparecer una alarma nueva
        </label>
        <label className="block">
          <span className="block">Avisar desde la gravedad</span>
          <select value={p.minimo} onChange={(e) => cambiar({ minimo: e.target.value })} className="mt-1 campo w-full">
            <option value="critica">Crítica</option>
            <option value="alta">Alta</option>
            <option value="media">Media</option>
          </select>
        </label>
        <div>
          <label className="flex min-h-11 items-center gap-2 sm:min-h-9">
            <input type="checkbox" checked={p.contacto} onChange={(e) => cambiar({ contacto: e.target.checked })} aria-describedby="ayuda-contacto" />
            Sonido al perder el contacto con cnMaestro
          </label>
          <p id="ayuda-contacto" className="text-secundario">Suena si pasan más de 90 segundos sin lecturas nuevas.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => probar("alarma")} className="boton">Probar sonido de alarma</button>
          <button type="button" onClick={() => probar("contacto")} className="boton">Probar sonido de contacto</button>
        </div>
        {permiso === null && <p className="text-secundario">Las notificaciones del navegador necesitan HTTPS; con esta conexión no están disponibles.</p>}
        {permiso === "default" && (
          <button type="button" onClick={() => Notification.requestPermission().then(setPermiso)} className="boton">
            Permitir notificaciones
          </button>
        )}
        {permiso === "granted" && <p className="text-secundario">Notificaciones del navegador permitidas.</p>}
        {permiso === "denied" && <p className="text-secundario">Las notificaciones están bloqueadas en este navegador.</p>}
      </div>
    </section>
  );
}

const OPCIONES_TEMA = [
  { valor: "claro", texto: "Claro", Icono: Sun },
  { valor: "oscuro", texto: "Oscuro", Icono: Moon },
  { valor: "sistema", texto: "Del sistema", Icono: Monitor },
];

// Tema de este navegador. «Del sistema» borra la elección guardada y sigue prefers-color-scheme.
function PreferenciaTema() {
  // La elección la lleva el gestor: si se cambia desde el menú (o en otra pestaña), el radio la sigue.
  const eleccion = useSyncExternalStore(gestorTema.suscribir, gestorTema.eleccion);
  const elegir = (valor) => gestorTema.elegir(valor);
  return (
    <section className="tarjeta p-4" aria-labelledby="cuenta-tema">
      <h2 id="cuenta-tema" className="text-lg font-semibold">Tema</h2>
      <p className="text-sm text-secundario">Vale solo en este navegador.</p>
      <div role="group" aria-labelledby="cuenta-tema" className="segmentos mt-3">
        {OPCIONES_TEMA.map(({ valor, texto, Icono }) => (
          <button key={valor} type="button" aria-pressed={eleccion === valor} onClick={() => elegir(valor)}><Icono aria-hidden="true" size={16} />{texto}</button>
        ))}
      </div>
    </section>
  );
}

// Cambiar la propia contraseña (todos los roles). El servidor cierra las demás sesiones y abre una nueva para esta.
export default function Cuenta() {
  const { usuario, nombre, rol } = useSesion();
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
    <h1 className="text-2xl font-semibold tracking-tight">Mi cuenta</h1>
    <div className="mt-3 flex max-w-5xl items-center gap-4 tarjeta p-4">
      <Avatar nombre={nombre ?? usuario} className="size-14 text-xl" />
      <div className="min-w-0">
        <p className="break-words text-lg font-semibold">{nombre ?? usuario}</p>
        <p className="text-sm text-secundario"><span className="numero">{usuario}</span> · {etiquetaRol(rol)}</p>
      </div>
    </div>
    <div className="mt-4 grid max-w-5xl items-start gap-4 lg:grid-cols-2">
    <section className="tarjeta p-4">
      <h2 className="text-lg font-semibold">Contraseña</h2>
      <p className="text-sm text-secundario">Al cambiarla se cierran tus otras sesiones.</p>
      <form onSubmit={enviar} noValidate aria-busy={enviando} className="mt-3 space-y-3">
        {/* Para que el gestor de contraseñas sepa de qué usuario es. */}
        <input type="text" autoComplete="username" value={usuario ?? ""} readOnly hidden />
        <CampoTexto etiqueta="Contraseña actual" type="password" autoComplete="current-password" value={v.actual} onChange={poner("actual")} error={errores.actual} disabled={enviando} />
        <CampoTexto etiqueta="Contraseña nueva" type="password" autoComplete="new-password" value={v.nueva} onChange={poner("nueva")} error={errores.nueva} disabled={enviando} />
        <CampoTexto etiqueta="Repetir la contraseña nueva" type="password" autoComplete="new-password" value={v.confirmar} onChange={poner("confirmar")} error={errores.confirmar} disabled={enviando} />
        <RequisitosClave clave={v.nueva} repetir={v.confirmar} />
        {estado.fase === "error" && !errores.actual && <p role="alert" className="text-sm text-critico-texto">{estado.mensaje}</p>}
        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" disabled={enviando} className="boton-principal">
            {enviando && <Loader2 aria-hidden="true" size={16} className="animate-spin" />}
            {enviando ? "Guardando" : "Cambiar contraseña"}
          </button>
          <div role="status" aria-live="polite" className="text-sm">
            {estado.fase === "ok" && <p className="flex items-center gap-1.5"><CheckCircle2 aria-hidden="true" size={16} />Contraseña cambiada.</p>}
          </div>
        </div>
      </form>
    </section>
    <div className="grid gap-4">
      <PreferenciaTema />
      <PreferenciasAviso />
    </div>
    </div>
    </>
  );
}
