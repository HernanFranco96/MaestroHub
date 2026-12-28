import { useEffect, useState } from "react";
import { Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { AlertTriangle, Clock, Loader2, LogIn } from "lucide-react";
import { useSesion } from "../hooks/useSesion.js";
import { volverSeguro } from "../utils/sesion.js";

const MENSAJES = {
  credenciales: "Usuario o contraseña incorrectos.",
  red: "No se pudo conectar con el servidor. Revisa la conexión e intenta de nuevo.",
  servidor: "El servidor no pudo atender el ingreso. Intenta de nuevo en un momento.",
};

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

  const hayAviso = Boolean(error) || espera > 0;
  return (
    <main className="flex min-h-screen items-center justify-center bg-fondo px-4 py-8">
      <div className="w-full max-w-sm rounded-[10px] border border-borde bg-tarjeta p-6 shadow-sm">
        <div className="flex flex-col items-center gap-2 text-center">
          <img src="/vigia.svg" alt="" width="48" height="48" />
          <h1 className="text-2xl font-semibold tracking-tight text-texto">Vigía ePMP</h1>
          <p className="text-sm text-secundario">Entra con tu usuario</p>
        </div>
        <form onSubmit={enviar} className="mt-6 flex flex-col gap-4" noValidate>
          <div className="flex flex-col gap-1">
            <label htmlFor="usuario" className="text-sm font-medium text-texto">Usuario</label>
            <input
              id="usuario"
              name="usuario"
              type="text"
              autoComplete="username"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              required
              autoFocus
              value={nombre}
              onChange={(e) => setNombre(e.target.value)}
              aria-invalid={error ? "true" : undefined}
              aria-describedby={hayAviso ? "entrar-aviso" : undefined}
              className="min-h-11 rounded-lg border border-sin-datos bg-tarjeta px-3 text-base text-texto"
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="clave" className="text-sm font-medium text-texto">Contraseña</label>
            <input
              id="clave"
              name="clave"
              type="password"
              autoComplete="current-password"
              required
              value={clave}
              onChange={(e) => setClave(e.target.value)}
              aria-invalid={error ? "true" : undefined}
              aria-describedby={hayAviso ? "entrar-aviso" : undefined}
              className="min-h-11 rounded-lg border border-sin-datos bg-tarjeta px-3 text-base text-texto"
            />
          </div>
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
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-acento px-4 text-base font-semibold text-sobre-acento disabled:cursor-not-allowed disabled:opacity-60"
          >
            {enviando ? <Loader2 aria-hidden="true" size={18} className="animate-spin" /> : <LogIn aria-hidden="true" size={18} />}
            {enviando ? "Entrando" : "Entrar"}
          </button>
        </form>
      </div>
    </main>
  );
}
