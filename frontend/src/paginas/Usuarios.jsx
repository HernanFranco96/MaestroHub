import { useEffect, useId, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { CheckCircle2, KeyRound, Loader2, PowerOff, UserPlus } from "lucide-react";
import Ayuda from "../componentes/Ayuda.jsx";
import CampoTexto from "../componentes/CampoTexto.jsx";
import CargaApi from "../componentes/CargaApi.jsx";
import Etiqueta from "../componentes/Etiqueta.jsx";
import { useApi } from "../hooks/useApi.js";
import { useSesion } from "../hooks/useSesion.js";
import { ROLES, enviarUsuarios, etiquetaRol, validarClaveNueva, validarUsuarioNuevo } from "../utils/usuarios.js";

const BOTON = "inline-flex min-h-11 items-center gap-1.5 rounded border border-borde px-3 text-sm hover:bg-fondo disabled:opacity-60 sm:min-h-9";
const CAMPO = "mt-1 block min-h-11 w-full rounded border border-borde bg-fondo px-2 text-sm sm:min-h-9";
const VACIO = { usuario: "", nombre: "", rol: "operador", clave: "" };
// true mientras el componente sigue montado (StrictMode monta, desmonta y vuelve a montar).
function useVivo() {
  const vivo = useRef(true);
  useEffect(() => { vivo.current = true; return () => { vivo.current = false; }; }, []);
  return vivo;
}
const urlUsuario = (u) => `/api/usuarios/${encodeURIComponent(u)}`;

function Alta({ alCrear }) {
  const idRol = useId();
  const [v, setV] = useState(VACIO);
  const [error, setError] = useState(null);
  const [enviando, setEnviando] = useState(false);
  const vivo = useVivo();
  const poner = (k) => (e) => setV((x) => ({ ...x, [k]: e.target.value }));

  async function enviar(ev) {
    ev.preventDefault();
    const datos = { ...v, usuario: v.usuario.trim() };
    const malo = validarUsuarioNuevo(datos);
    if (malo) { setError(malo); return; }
    setError(null);
    setEnviando(true);
    const r = await enviarUsuarios("/api/usuarios", "POST", { ...datos, nombre: datos.nombre.trim() });
    if (!vivo.current) return;
    setEnviando(false);
    if (!r.ok) { setError(r.mensaje); return; }
    setV(VACIO);
    alCrear(datos.usuario);
  }

  return (
    <form onSubmit={enviar} noValidate aria-label="Crear usuario" aria-busy={enviando} className="mt-3 rounded-xl border border-borde bg-tarjeta p-4">
      <h2 className="flex items-center gap-1 text-base font-semibold">
        Crear usuario
        <Ayuda texto="El usuario va en minúsculas y sin espacios. La contraseña inicial necesita 10 caracteres o más; se la pasas a la persona y puede cambiarla desde su menú." />
      </h2>
      <div className="mt-2 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <CampoTexto etiqueta="Usuario" value={v.usuario} onChange={poner("usuario")} autoComplete="off" autoCapitalize="none" spellCheck={false} maxLength={32} disabled={enviando} />
        <CampoTexto etiqueta="Nombre" value={v.nombre} onChange={poner("nombre")} autoComplete="off" maxLength={100} disabled={enviando} />
        <div>
          <label htmlFor={idRol} className="block text-sm font-medium">Rol</label>
          <select id={idRol} value={v.rol} onChange={poner("rol")} className={CAMPO} disabled={enviando}>
            {ROLES.map((r) => <option key={r.clave} value={r.clave}>{r.etiqueta}</option>)}
          </select>
        </div>
        <CampoTexto etiqueta="Contraseña inicial" type="password" value={v.clave} onChange={poner("clave")} autoComplete="new-password" disabled={enviando} />
      </div>
      {error && <p role="alert" className="mt-2 text-sm text-critico-texto">{error}</p>}
      <button type="submit" disabled={enviando} className={`${BOTON} mt-3 border-acento bg-acento font-semibold text-sobre-acento hover:bg-acento/90`}>
        {enviando ? <Loader2 aria-hidden="true" size={16} className="animate-spin" /> : <UserPlus aria-hidden="true" size={16} />}
        Crear
      </button>
    </form>
  );
}

// Confirmación en la página (sin ventanas del navegador) de desactivar o de resetear la contraseña.
function Confirmar({ fila, tipo, alTerminar, alCancelar }) {
  const [clave, setClave] = useState("");
  const [repetir, setRepetir] = useState("");
  const [error, setError] = useState(null);
  const [enviando, setEnviando] = useState(false);
  const vivo = useVivo();
  const ref = useRef(null);
  const nombre = fila.nombre || fila.usuario;

  // Al abrir, el foco va al primer campo o botón; al cancelar, el botón que la abrió lo recupera (alCancelar).
  useEffect(() => { ref.current?.querySelector("input, button")?.focus(); }, []);

  async function enviar(ev) {
    ev.preventDefault();
    if (tipo === "clave") {
      const malo = validarClaveNueva(clave, repetir);
      if (malo) { setError(malo); return; }
    }
    setError(null);
    setEnviando(true);
    const r = await enviarUsuarios(urlUsuario(fila.usuario), "PUT", tipo === "clave" ? { clave } : { activo: false });
    if (!vivo.current) return;
    setEnviando(false);
    if (!r.ok) { setError(r.mensaje); return; }
    alTerminar(tipo === "clave" ? `Contraseña de ${nombre} cambiada; sus sesiones se cerraron.` : `${nombre} desactivado; sus sesiones se cerraron.`);
  }

  return (
    <form ref={ref} onSubmit={enviar} noValidate role="group" aria-label={tipo === "clave" ? `Resetear la contraseña de ${nombre}` : `Desactivar a ${nombre}`}
      className="rounded-xl border border-atencion bg-tarjeta p-3">
      {tipo === "clave" ? (
        <>
          <p className="text-sm">Nueva contraseña para <b>{nombre}</b>. Se cierran sus sesiones abiertas.</p>
          <div className="mt-2 grid gap-3 sm:grid-cols-2">
            <CampoTexto etiqueta="Contraseña nueva (10 o más)" type="password" autoComplete="new-password" value={clave} onChange={(e) => setClave(e.target.value)} disabled={enviando} />
            <CampoTexto etiqueta="Repetir" type="password" autoComplete="new-password" value={repetir} onChange={(e) => setRepetir(e.target.value)} disabled={enviando} />
          </div>
        </>
      ) : (
        <p className="text-sm">¿Desactivar a <b>{nombre}</b>? No podrá entrar y se cierran sus sesiones abiertas. Se puede volver a activar.</p>
      )}
      {error && <p role="alert" className="mt-2 text-sm text-critico-texto">{error}</p>}
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="submit" disabled={enviando} className={BOTON}>
          {enviando && <Loader2 aria-hidden="true" size={16} className="animate-spin" />}
          {tipo === "clave" ? "Confirmar nueva contraseña" : "Confirmar desactivación"}
        </button>
        <button type="button" disabled={enviando} onClick={alCancelar} className={BOTON}>Cancelar</button>
      </div>
    </form>
  );
}

function Fila({ fila, yo, ocupado, accion, setAccion, cambiar, alTerminar }) {
  const esYo = fila.usuario === yo;
  const abierta = accion?.usuario === fila.usuario;
  const nombre = fila.nombre || fila.usuario;
  const botones = useRef({});
  const cancelar = () => {
    const tipo = accion.tipo;
    setAccion(null);
    setTimeout(() => botones.current[tipo]?.focus(), 0);
  };
  return (
    <>
      <tr className="border-t border-borde align-middle">
        <th scope="row" className="px-2 py-1 text-left font-normal">
          <span className="font-medium">{nombre}</span>
          <span className="numero block text-xs text-secundario">{fila.usuario}{esYo ? " (tú)" : ""}</span>
        </th>
        <td className="px-2 py-1">
          {esYo ? etiquetaRol(fila.rol) : (
            <select aria-label={`Rol de ${nombre}`} value={fila.rol} disabled={ocupado} onChange={(e) => cambiar(fila, { rol: e.target.value })}
              className="min-h-11 rounded border border-borde bg-fondo px-2 text-sm sm:min-h-9">
              {ROLES.map((r) => <option key={r.clave} value={r.clave}>{r.etiqueta}</option>)}
            </select>
          )}
        </td>
        <td className="px-2 py-1">
          {fila.activo ? <Etiqueta tono="normal" icono={CheckCircle2}>Activo</Etiqueta> : <Etiqueta tono="neutro" icono={PowerOff}>Inactivo</Etiqueta>}
        </td>
        <td className="px-2 py-1">
          <div className="flex flex-wrap gap-2">
            {esYo ? (
              <Link to="/cuenta" className={BOTON}><KeyRound aria-hidden="true" size={16} />Mi cuenta</Link>
            ) : (
              <button type="button" ref={(el) => { botones.current.clave = el; }} disabled={ocupado} className={BOTON} onClick={() => setAccion({ usuario: fila.usuario, tipo: "clave" })}>
                <KeyRound aria-hidden="true" size={16} />Resetear contraseña<span className="solo-lector"> de {nombre}</span>
              </button>
            )}
            {fila.activo && !esYo && (
              <button type="button" ref={(el) => { botones.current.desactivar = el; }} disabled={ocupado} className={BOTON} onClick={() => setAccion({ usuario: fila.usuario, tipo: "desactivar" })}>
                <PowerOff aria-hidden="true" size={16} />Desactivar<span className="solo-lector"> a {nombre}</span>
              </button>
            )}
            {!fila.activo && (
              <button type="button" disabled={ocupado} className={BOTON} onClick={() => cambiar(fila, { activo: true }, `${nombre} activado.`)}>
                Activar<span className="solo-lector"> a {nombre}</span>
              </button>
            )}
          </div>
        </td>
      </tr>
      {abierta && (
        <tr>
          <td colSpan={4} className="px-2 pb-2">
            <Confirmar fila={fila} tipo={accion.tipo} alTerminar={alTerminar} alCancelar={cancelar} />
          </td>
        </tr>
      )}
    </>
  );
}

// Usuarios (solo administrador): crear, cambiar rol, desactivar o activar y resetear la contraseña.
export default function Usuarios() {
  const { usuario: yo } = useSesion();
  const api = useApi("/api/usuarios");
  const [accion, setAccion] = useState(null);
  const [aviso, setAviso] = useState(null); // { tipo: "ok" | "error", texto }
  const [ocupado, setOcupado] = useState(false);
  const vivo = useVivo();

  const alTerminar = (texto) => { setAccion(null); setAviso({ tipo: "ok", texto }); api.reintentar(); };

  async function cambiar(fila, cambios, textoOk) {
    setOcupado(true);
    setAviso(null);
    const r = await enviarUsuarios(urlUsuario(fila.usuario), "PUT", cambios);
    if (!vivo.current) return;
    setOcupado(false);
    if (r.ok) { setAviso({ tipo: "ok", texto: textoOk ?? `Rol de ${fila.nombre || fila.usuario} cambiado.` }); api.reintentar(); return; }
    setAviso({ tipo: "error", texto: r.mensaje });
    api.reintentar(); // vuelve a mostrar el valor que sigue vigente en el servidor
  }

  const usuarios = Array.isArray(api.datos?.usuarios) ? api.datos.usuarios : null;
  return (
    <section>
      <h1 className="flex items-center gap-1 text-xl font-semibold">
        Usuarios
        <Ayuda texto="Quién puede entrar y con qué rol. El administrador cambia ajustes y usuarios; el operador reconoce y clasifica alarmas. Siempre tiene que quedar un administrador activo." />
      </h1>
      <Alta alCrear={(u) => { setAviso({ tipo: "ok", texto: `Usuario ${u} creado.` }); api.reintentar(); }} />
      <div role="status" aria-live="polite" className="mt-3 text-sm">
        {aviso?.tipo === "ok" && <p className="flex items-center gap-1.5"><CheckCircle2 aria-hidden="true" size={16} />{aviso.texto}</p>}
      </div>
      {aviso?.tipo === "error" && <p role="alert" className="mt-1 text-sm text-critico-texto">{aviso.texto}</p>}
      {!usuarios ? (
        <div className="mt-3"><CargaApi datos={api.datos} error={api.error} cargando={api.cargando} reintentar={api.reintentar} queEs="Los usuarios" /></div>
      ) : (
        <div className="mt-2 overflow-x-auto rounded-xl border border-borde bg-tarjeta" aria-busy={ocupado}>
          <table className="w-full min-w-[40rem] border-collapse text-sm">
            <caption className="solo-lector">Usuarios</caption>
            <thead>
              <tr className="text-left text-secundario">
                {["Usuario", "Rol", "Estado", "Acciones"].map((c) => <th key={c} scope="col" className="px-2 py-1 font-normal">{c}</th>)}
              </tr>
            </thead>
            <tbody>
              {usuarios.map((f) => (
                <Fila key={f.usuario} fila={f} yo={yo} ocupado={ocupado} accion={accion} setAccion={setAccion} cambiar={cambiar} alTerminar={alTerminar} />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
