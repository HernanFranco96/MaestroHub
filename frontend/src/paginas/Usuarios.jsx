import { useEffect, useId, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { CheckCircle2, KeyRound, Loader2, PowerOff, UserPlus } from "lucide-react";
import Avatar from "../componentes/Avatar.jsx";
import Ayuda from "../componentes/Ayuda.jsx";
import CampoTexto from "../componentes/CampoTexto.jsx";
import CargaApi from "../componentes/CargaApi.jsx";
import Etiqueta from "../componentes/Etiqueta.jsx";
import RequisitosClave from "../componentes/RequisitosClave.jsx";
import { useApi } from "../hooks/useApi.js";
import { useSesion } from "../hooks/useSesion.js";
import { ROLES, enviarUsuarios, etiquetaRol, validarClaveNueva, validarUsuarioNuevo } from "../utils/usuarios.js";
const VACIO = { usuario: "", nombre: "", rol: "operador", clave: "" };
// true mientras el componente sigue montado (StrictMode monta, desmonta y vuelve a montar).
function useVivo() {
  const vivo = useRef(true);
  useEffect(() => { vivo.current = true; return () => { vivo.current = false; }; }, []);
  return vivo;
}
const urlUsuario = (u) => `/api/usuarios/${encodeURIComponent(u)}`;

function Alta({ alCrear, alCancelar }) {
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
    <form onSubmit={enviar} noValidate aria-label="Crear usuario" aria-busy={enviando} className="mt-3 tarjeta p-4">
      <h2 className="flex items-center gap-1 text-base font-semibold">
        Crear usuario
        <Ayuda texto="El usuario va en minúsculas y sin espacios. La contraseña inicial necesita 10 caracteres o más; se la pasas a la persona y puede cambiarla desde su menú." />
      </h2>
      <div className="mt-2 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <CampoTexto etiqueta="Usuario" autoFocus value={v.usuario} onChange={poner("usuario")} autoComplete="off" autoCapitalize="none" spellCheck={false} maxLength={32} disabled={enviando} />
        <CampoTexto etiqueta="Nombre" value={v.nombre} onChange={poner("nombre")} autoComplete="off" maxLength={100} disabled={enviando} />
        <div>
          <label htmlFor={idRol} className="block text-sm font-medium">Rol</label>
          <select id={idRol} value={v.rol} onChange={poner("rol")} className="campo mt-1 block w-full" disabled={enviando}>
            {ROLES.map((r) => <option key={r.clave} value={r.clave}>{r.etiqueta}</option>)}
          </select>
        </div>
        <CampoTexto etiqueta="Contraseña inicial" type="password" value={v.clave} onChange={poner("clave")} autoComplete="new-password" disabled={enviando} />
      </div>
      {error && <p role="alert" className="mt-2 text-sm text-critico-texto">{error}</p>}
      <div className="mt-3 flex flex-wrap gap-2">
      <button type="submit" disabled={enviando} className="boton-principal">
        {enviando ? <Loader2 aria-hidden="true" size={16} className="animate-spin" /> : <UserPlus aria-hidden="true" size={16} />}
        Crear
      </button>
      <button type="button" disabled={enviando} onClick={alCancelar} className="boton">Cancelar</button>
      </div>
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
          <div className="mt-2"><RequisitosClave clave={clave} repetir={repetir} /></div>
        </>
      ) : (
        <p className="text-sm">¿Desactivar a <b>{nombre}</b>? No podrá entrar y se cierran sus sesiones abiertas. Se puede volver a activar.</p>
      )}
      {error && <p role="alert" className="mt-2 text-sm text-critico-texto">{error}</p>}
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="submit" disabled={enviando} className={tipo === "clave" ? "boton-principal" : "boton border-critico text-critico-texto"}>
          {enviando && <Loader2 aria-hidden="true" size={16} className="animate-spin" />}
          {tipo === "clave" ? "Confirmar nueva contraseña" : "Confirmar desactivación"}
        </button>
        <button type="button" disabled={enviando} onClick={alCancelar} className="boton">Cancelar</button>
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
      <tr className="border-t border-borde align-middle max-md:grid max-md:grid-cols-[1fr_auto] max-md:items-center max-md:gap-2 max-md:p-3">
        <th scope="row" className="min-w-0 px-4 py-2 text-left font-normal max-md:p-0">
          <span className="flex items-center gap-3">
            <Avatar nombre={nombre} className={`size-9 text-sm ${fila.activo ? "" : "opacity-50"}`} />
            <span className="min-w-0 break-words"><span className={`font-medium ${fila.activo ? "" : "text-secundario"}`}>{nombre}</span><span className="numero block text-xs text-secundario">{fila.usuario}{esYo ? " (tú)" : ""}</span></span>
          </span>
        </th>
        <td className="px-2 py-2 max-md:col-span-2 max-md:row-start-2 max-md:p-0">
          {esYo ? etiquetaRol(fila.rol) : (
            <select aria-label={`Rol de ${nombre}`} value={fila.rol} disabled={ocupado} onChange={(e) => cambiar(fila, { rol: e.target.value })}
              className="campo max-md:w-full">
              {ROLES.map((r) => <option key={r.clave} value={r.clave}>{r.etiqueta}</option>)}
            </select>
          )}
        </td>
        <td className="px-2 py-2 max-md:col-start-2 max-md:row-start-1 max-md:p-0">
          {fila.activo ? <Etiqueta tono="normal" icono={CheckCircle2}>Activo</Etiqueta> : <Etiqueta tono="neutro" icono={PowerOff}>Inactivo</Etiqueta>}
        </td>
        <td className="px-2 py-2 max-md:col-span-2 max-md:p-0">
          <div className="flex flex-wrap gap-2">
            {esYo ? (
              <Link to="/cuenta" className="boton"><KeyRound aria-hidden="true" size={16} />Mi cuenta</Link>
            ) : (
              <button type="button" ref={(el) => { botones.current.clave = el; }} disabled={ocupado} className="boton" onClick={() => setAccion({ usuario: fila.usuario, tipo: "clave" })}>
                <KeyRound aria-hidden="true" size={16} />Resetear contraseña<span className="solo-lector"> de {nombre}</span>
              </button>
            )}
            {fila.activo && !esYo && (
              <button type="button" ref={(el) => { botones.current.desactivar = el; }} disabled={ocupado} className="boton" onClick={() => setAccion({ usuario: fila.usuario, tipo: "desactivar" })}>
                <PowerOff aria-hidden="true" size={16} />Desactivar<span className="solo-lector"> a {nombre}</span>
              </button>
            )}
            {!fila.activo && (
              <button type="button" disabled={ocupado} className="boton" onClick={() => cambiar(fila, { activo: true }, `${nombre} activado.`)}>
                Activar<span className="solo-lector"> a {nombre}</span>
              </button>
            )}
          </div>
        </td>
      </tr>
      {abierta && (
        <tr className="max-md:block">
          <td colSpan={4} className="px-2 pb-2 max-md:block">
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
  const [creando, setCreando] = useState(false);
  const botonCrear = useRef(null);
  const vivo = useVivo();
  // Al cerrar el formulario, el foco vuelve al botón que lo abrió, cuando ya está dibujado de nuevo.
  const volverFoco = useRef(false);
  useEffect(() => { if (!creando && volverFoco.current) { volverFoco.current = false; botonCrear.current?.focus(); } }, [creando]);
  const cerrarAlta = () => { volverFoco.current = true; setCreando(false); };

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
      <div className="flex flex-wrap items-center justify-between gap-3">
      <h1 className="flex items-center gap-1 text-2xl font-semibold tracking-tight">
        Usuarios
        <Ayuda texto="Quién puede entrar y con qué rol. El administrador cambia ajustes y usuarios; el operador reconoce y clasifica alarmas. Siempre tiene que quedar un administrador activo." />
      </h1>
      {!creando && <button ref={botonCrear} type="button" onClick={() => { setAviso(null); setCreando(true); }} className="boton-principal"><UserPlus aria-hidden="true" size={16} />Crear usuario</button>}
      </div>
      {usuarios && <p className="mt-1 text-sm text-secundario">{usuarios.filter((u) => u.activo).length} con acceso de {usuarios.length}.</p>}
      {creando && <Alta alCancelar={cerrarAlta} alCrear={(u) => { cerrarAlta(); setAviso({ tipo: "ok", texto: `Usuario ${u} creado.` }); api.reintentar(); }} />}
      <div role="status" aria-live="polite" className="mt-3 text-sm">
        {aviso?.tipo === "ok" && <p className="flex items-center gap-1.5"><CheckCircle2 aria-hidden="true" size={16} />{aviso.texto}</p>}
      </div>
      {aviso?.tipo === "error" && <p role="alert" className="mt-1 text-sm text-critico-texto">{aviso.texto}</p>}
      {!usuarios ? (
        <div className="mt-3"><CargaApi datos={api.datos} error={api.error} cargando={api.cargando} reintentar={api.reintentar} queEs="Los usuarios" /></div>
      ) : (
        <div className="mt-2 overflow-x-auto tarjeta" aria-busy={ocupado}>
          <table className="w-full border-collapse text-sm max-md:block md:min-w-[40rem]">
            <caption className="solo-lector">Usuarios</caption>
            <thead className="max-md:hidden">
              <tr className="text-left text-secundario">
                {["Usuario", "Rol", "Estado", "Acciones"].map((c) => <th key={c} scope="col" className="px-2 py-2 font-normal first:px-4">{c}</th>)}
              </tr>
            </thead>
            <tbody className="max-md:block">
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
