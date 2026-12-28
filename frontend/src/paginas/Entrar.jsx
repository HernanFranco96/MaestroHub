import { useEffect, useRef, useState } from "react";
import { Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { AlertTriangle, Clock, Loader2, LogIn } from "lucide-react";
import CampoTexto from "../componentes/CampoTexto.jsx";
import { useSesion } from "../hooks/useSesion.js";
import { nombreRuta } from "../utils/rutas.js";
import { volverSeguro } from "../utils/sesion.js";

const MENSAJES = {
  credenciales: "Usuario o contraseña incorrectos.",
  red: "No se pudo conectar con el servidor. Revisa la conexión e intenta de nuevo.",
  servidor: "El servidor no pudo atender el ingreso. Intenta de nuevo en un momento.",
};

// Panel de marca, solo en pantallas anchas: el ojo de Vigía con ondas de radio.
function Marca() {
  return (
    <div aria-hidden="true" className="relative hidden overflow-hidden bg-lateral lg:flex lg:items-center lg:justify-center">
      <svg viewBox="0 0 600 600" className="absolute size-[56rem] max-w-none text-[#60A5FA]" fill="none" stroke="currentColor">
        {[115, 170, 225, 280].map((r, i) => <circle key={r} cx="300" cy="300" r={r} strokeOpacity={0.32 - i * 0.07} />)}
      </svg>
      <div className="relative flex flex-col items-center gap-4 text-center">
        <img src="/vigia.svg" alt="" width="88" height="88" />
        <p className="text-lg text-lateral-texto">Monitoreo de los AP ePMP</p>
      </div>
    </div>
  );
}

const CAMPO = "min-h-11! border-sin-datos bg-tarjeta text-base";

// Pantalla de ingreso (/entrar?volver=<ruta>). Tras entrar vuelve a la ruta pedida si es interna.
export default function Entrar() {
  const { usuario, entrar, cargando } = useSesion();
  const [params] = useSearchParams();
  const navegar = useNavigate();
  const destino = volverSeguro(params.get("volver"));
  const [nombre, setNombre] = useState("");
  const [clave, setClave] = useState("");
  const [error, setError] = useState(null);
  const [enviando, setEnviando] = useState(false);
  const [espera, setEspera] = useState(0);
  const formulario = useRef(null);
  // Con la contraseña rechazada, el foco vuelve al campo para escribirla de nuevo.
  useEffect(() => { if (error) formulario.current?.elements.clave?.focus(); }, [error]);

  // Cuenta regresiva de la espera por intentos fallidos (429).
  useEffect(() => {
    if (espera <= 0) return undefined;
    const id = setTimeout(() => setEspera((s) => s - 1), 1000);
    return () => clearTimeout(id);
  }, [espera]);

  if (cargando) return <p role="status" className="p-8 text-center text-secundario">Cargando</p>;
  if (usuario) return <Navigate to={destino} replace />;

  const enviar = async (e) => {
    e.preventDefault();
    if (enviando || espera > 0) return;
    setEnviando(true);
    setError(null);
    try {
      await entrar(nombre.trim(), clave);
      navegar(destino, { replace: true });
    } catch (err) {
      setClave("");
      if (err?.tipo === "espera") setEspera(err.segundos);
      else setError(MENSAJES[err?.tipo] ?? MENSAJES.servidor);
      setEnviando(false);
    }
  };

  const pagina = destino === "/" ? null : nombreRuta(destino.split(/[?#]/)[0]);
  const hayAviso = Boolean(error) || espera > 0;
  return (
    <main className="grid min-h-screen bg-fondo lg:grid-cols-2">
      <Marca />
      <div className="flex items-center justify-center px-4 py-8">
      <div className="w-full max-w-sm tarjeta p-6">
        <div className="flex flex-col items-center gap-2 text-center">
          <img src="/vigia.svg" alt="" width="48" height="48" className="lg:hidden" />
          <h1 className="text-2xl font-semibold tracking-tight text-texto">Vigía ePMP</h1>
          <p className="text-sm text-secundario">{pagina ? `Entra con tu usuario para ir a ${pagina}` : "Entra con tu usuario"}</p>
        </div>
        <form ref={formulario} onSubmit={enviar} className="mt-6 flex flex-col gap-4" noValidate>
          <CampoTexto etiqueta="Usuario" id="usuario" name="usuario" autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} required autoFocus
            value={nombre} onChange={(e) => setNombre(e.target.value)} disabled={enviando} claseCampo={CAMPO}
            aria-invalid={error ? "true" : undefined} aria-describedby={hayAviso ? "entrar-aviso" : undefined} />
          <CampoTexto etiqueta="Contraseña" type="password" id="clave" name="clave" autoComplete="current-password" required
            value={clave} onChange={(e) => setClave(e.target.value)} disabled={enviando} claseCampo={CAMPO}
            aria-invalid={error ? "true" : undefined} aria-describedby={hayAviso ? "entrar-aviso" : undefined} />
          <div id="entrar-aviso">
            {error && (
              <p role="alert" className="flex items-start gap-2 text-sm font-medium text-critico-texto">
                <AlertTriangle aria-hidden="true" size={16} className="mt-0.5 shrink-0" />
                {error}
              </p>
            )}
            {espera > 0 && (
              <p role="alert" className="flex items-start gap-2 text-sm font-medium text-atencion-texto">
                <Clock aria-hidden="true" size={16} className="mt-0.5 shrink-0" />
                <span>Demasiados intentos. Espera <span className="numero">{espera}</span> s para volver a intentar.</span>
              </p>
            )}
          </div>
          <button
            type="submit"
            disabled={enviando || espera > 0 || !nombre.trim() || !clave}
            className="boton-principal min-h-11! justify-center text-base"
          >
            {enviando ? <Loader2 aria-hidden="true" size={18} className="animate-spin" /> : <LogIn aria-hidden="true" size={18} />}
            {enviando ? "Entrando" : "Entrar"}
          </button>
        </form>
      </div>
      </div>
    </main>
  );
}
