import { useCallback, useEffect, useState } from "react";
import { ESTADO_INICIAL, alFallar, alLlegar, alReintentar } from "../utils/apiEstado.js";

// error.tipo: "sin_sesion" (HTTP 401), "no_encontrado" (HTTP 404), "servidor" (otro HTTP no exitoso) o "red" (sin respuesta).
// Aviso global de sesión perdida (401 de la API o corte del socket): SesionProvider lo escucha.
export const EVENTO_SIN_SESION = "vigia:sin_sesion";
export const avisarSinSesion = () => window.dispatchEvent(new Event(EVENTO_SIN_SESION));

// Escritura (POST/PUT/DELETE) con fetch directo: igual que pedirJson, un 401 avisa que no hay sesión; la respuesta se
// devuelve tal cual para que quien llama traduzca sus mensajes.
export async function pedirEscritura(url, opciones) {
  const res = await fetch(url, opciones);
  if (res.status === 401) avisarSinSesion();
  return res;
}

export class ErrorApi extends Error {
  constructor(tipo, mensaje, status = null) {
    super(mensaje);
    this.tipo = tipo;
    this.status = status;
  }
}

// GET de JSON con cancelación. Lo usan useApi y useTiempoReal.
export async function pedirJson(url, signal) {
  let res;
  try {
    res = await fetch(url, { signal, headers: { Accept: "application/json" } });
  } catch (err) {
    if (err?.name === "AbortError") throw err;
    throw new ErrorApi("red", "No se pudo conectar con el servidor");
  }
  if (res.status === 401) {
    avisarSinSesion();
    throw new ErrorApi("sin_sesion", "La sesión venció; vuelve a entrar", 401);
  }
  if (res.status === 404) throw new ErrorApi("no_encontrado", "No se encontró lo pedido", 404);
  if (res.status === 503) {
    const json = await res.json().catch(() => null);
    if (json?.error === "calculo_en_curso") throw new ErrorApi("servidor", "Hay otro cálculo en curso; reintenta en un momento.", 503);
  }
  if (!res.ok) throw new ErrorApi("servidor", `El servidor respondió con error ${res.status}`, res.status);
  try {
    return await res.json();
  } catch {
    throw new ErrorApi("servidor", "El servidor devolvió una respuesta ilegible", res.status);
  }
}

// useApi(url, { conservar }) -> { datos, error, errorRecarga, actualizadoTs, cargando, reintentar }. Con url nula no pide nada.
// Al cambiar la url o al desmontar cancela el pedido en curso; los datos de otra url no se muestran.
// Con `conservar`, una recarga (no la primera carga) que falla deja los datos anteriores y expone el fallo en
// `errorRecarga` para avisar sin reemplazar la pantalla; sin la opción, el fallo reemplaza los datos (`error`).
export function useApi(url, { conservar = false } = {}) {
  const [estado, setEstado] = useState(ESTADO_INICIAL);
  const [intento, setIntento] = useState(0);

  useEffect(() => {
    if (!url) return undefined;
    const control = new AbortController();
    pedirJson(url, control.signal).then(
      (datos) => setEstado(alLlegar(url, datos, Date.now())),
      (error) => {
        if (error?.name === "AbortError") return;
        setEstado((e) => alFallar(e, url, error, conservar));
      },
    );
    return () => control.abort();
  }, [url, intento, conservar]);

  const reintentar = useCallback(() => {
    // Conserva los datos previos mientras recarga: la pantalla no se borra tras una acción.
    setEstado(alReintentar);
    setIntento((n) => n + 1);
  }, []);

  const vigente = estado.url === url;
  return {
    datos: vigente ? estado.datos : null,
    error: vigente ? estado.error : null,
    errorRecarga: vigente ? estado.errorRecarga : null,
    actualizadoTs: vigente ? estado.ts : null,
    cargando: Boolean(url) && !vigente,
    reintentar,
  };
}
