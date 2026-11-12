import { createContext, createElement, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { EVENTO_SIN_SESION, ErrorApi } from "./useApi.js";
import { segundosDeEspera } from "../utils/sesion.js";

// Sesión de la interfaz. La cookie vigia_sesion es HttpOnly: la página no la ve, solo pregunta a GET /api/sesion.
// usuario: { usuario, nombre, rol } | null. cargando: true hasta saber si hay sesión.
// Cualquier pedido a la API (o el socket) que reciba 401 avisa con EVENTO_SIN_SESION: acá se borra el usuario y
// RutaProtegida (App.jsx) lleva a /entrar?volver=<ruta actual>.
const Contexto = createContext(null);

async function leerJson(res) {
  return res.json().catch(() => null);
}

export function SesionProvider({ children }) {
  const [usuario, setUsuario] = useState(null);
  const [cargando, setCargando] = useState(true);

  useEffect(() => {
    const control = new AbortController();
    (async () => {
      try {
        const res = await fetch("/api/sesion", { signal: control.signal, headers: { Accept: "application/json" } });
        const datos = res.ok ? await leerJson(res) : null;
        setUsuario(datos?.usuario ? datos : null);
      } catch (err) {
        if (err?.name !== "AbortError") setUsuario(null);
      } finally {
        if (!control.signal.aborted) setCargando(false);
      }
    })();
    return () => control.abort();
  }, []);

  useEffect(() => {
    const alPerder = () => setUsuario(null);
    window.addEventListener(EVENTO_SIN_SESION, alPerder);
    return () => window.removeEventListener(EVENTO_SIN_SESION, alPerder);
  }, []);

  // Lanza ErrorApi: tipo "credenciales" (401), "espera" (429, con .segundos), "red" o "servidor".
  const entrar = useCallback(async (nombre, clave) => {
    let res;
    try {
      res = await fetch("/api/sesion", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ usuario: nombre, clave }),
      });
    } catch {
      throw new ErrorApi("red", "No se pudo conectar con el servidor");
    }
    if (res.status === 401) throw new ErrorApi("credenciales", "Usuario o contraseña incorrectos", 401);
    if (res.status === 429) {
      const err = new ErrorApi("espera", "Demasiados intentos", 429);
      err.segundos = segundosDeEspera(await leerJson(res), res.headers.get("Retry-After"));
      throw err;
    }
    const datos = res.ok ? await leerJson(res) : null;
    if (!datos?.usuario) throw new ErrorApi("servidor", "No se pudo iniciar sesión; intenta de nuevo", res.status);
    setUsuario(datos);
    return datos;
  }, []);

  const salir = useCallback(async () => {
    try {
      await fetch("/api/sesion", { method: "DELETE" });
    } catch {
      // Sin red igual se sale de la pantalla; la sesión vence sola en el servidor.
    }
    setUsuario(null);
  }, []);

  const valor = useMemo(
    () => ({ usuario: usuario?.usuario ?? null, nombre: usuario?.nombre ?? null, rol: usuario?.rol ?? null, entrar, salir, cargando }),
    [usuario, entrar, salir, cargando],
  );
  return createElement(Contexto.Provider, { value: valor }, children);
}

export function useSesion() {
  const valor = useContext(Contexto);
  if (!valor) throw new Error("useSesion se usa dentro de SesionProvider");
  return valor;
}
