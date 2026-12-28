import { useEffect, useReducer, useRef, useState } from "react";
import { avisoSonido, contadorPestana, deberiaSonar, decidirAvisos, decidirDestacadas, leerPreferenciasAviso, textoAviso } from "../utils/avisos.js";
import { fijarContador, fijarPantalla } from "./useTitulo.js";

// Audio. El navegador solo deja arrancar un AudioContext dentro de un gesto del operador (clic, tecla): por eso se crea o se
// reanuda al activar el sonido, en «Probar sonido» y en el primer clic en la página (useAvisos). Los oyentes se enteran de
// cada cambio de estado para mostrar o quitar el aviso «Sonido bloqueado».
let contexto = null;
const oyentes = new Set();
export const avisarCambioAudio = () => { for (const f of oyentes) f(); };

function obtenerContexto() {
  const Audio = globalThis.AudioContext ?? globalThis.webkitAudioContext;
  if (!Audio) return null;
  if (!contexto) {
    contexto = new Audio();
    contexto.addEventListener?.("statechange", avisarCambioAudio);
  }
  return contexto;
}

// "running" | "suspended" | "closed" | null (aún no se creó) | "sin_audio" (el navegador no tiene audio).
export function estadoAudio() {
  if (!globalThis.AudioContext && !globalThis.webkitAudioContext) return "sin_audio";
  return contexto?.state ?? null;
}

// Llamar dentro de un gesto del operador: crea o reanuda el contexto. Devuelve una promesa que se cumple cuando el contexto
// ya quedó reanudado (o falló): quien quiera sonar enseguida (Probar sonido) la espera.
export async function desbloquearAudio() {
  try {
    const ctx = obtenerContexto();
    if (ctx?.state === "suspended") {
      avisarCambioAudio();
      // Sin espera acotada, un resume() que nunca se resuelve dejaría colgada la activación del sonido.
      await Promise.race([ctx.resume?.().catch(() => {}), new Promise((r) => { setTimeout(r, ESPERA_RESUME_MS); })]);
    }
  } catch {
    // sin audio disponible: el aviso visual basta
  }
  avisarCambioAudio();
}

const ESPERA_RESUME_MS = 500;

// Beep corto (~0.2 s, 880 Hz, volumen bajo). Antes de sonar espera a que el contexto se reanude (sin gesto previo resume()
// puede quedar pendiente: no se espera más de medio segundo). Devuelve true si sonó; si el navegador lo sigue bloqueando,
// false y el aviso «Sonido bloqueado» queda a la vista.
export async function sonar() {
  try {
    const ctx = obtenerContexto();
    if (!ctx) return false;
    if (ctx.state === "suspended") {
      await Promise.race([ctx.resume?.().catch(() => {}), new Promise((r) => { setTimeout(r, ESPERA_RESUME_MS); })]);
    }
    avisarCambioAudio();
    if (ctx.state !== "running") return false;
    const osc = ctx.createOscillator();
    const ganancia = ctx.createGain();
    osc.frequency.value = 880;
    ganancia.gain.value = 0.08;
    osc.connect(ganancia).connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.2);
    return true;
  } catch {
    return false; // sin audio disponible: el aviso visual basta
  }
}

export const notificacionesDisponibles = () =>
  typeof window !== "undefined" && window.isSecureContext === true && "Notification" in window;

function notificar(texto) {
  try {
    if (notificacionesDisponibles() && Notification.permission === "granted") new Notification("Vigía", { body: texto, icon: "/vigia.svg" });
  } catch {
    // algunos navegadores móviles lanzan al construirla
  }
}

// Favicon con punto rojo: se dibuja el SVG original en un canvas y se agrega el punto. Sin canvas, no se toca.
// Cada llamada toma un turno: si llega otra mientras se decodifica la imagen, el dibujo viejo se descarta (si no, un punto
// tardío podía quedar puesto con 0 alarmas).
let hrefOriginal = null;
let turnoPunto = 0;
async function ponerPunto(conPunto) {
  const turno = ++turnoPunto;
  try {
    const enlace = document.querySelector('link[rel="icon"]');
    if (!enlace) return;
    hrefOriginal ??= enlace.getAttribute("href");
    if (!conPunto) { enlace.setAttribute("href", hrefOriginal); enlace.setAttribute("type", "image/svg+xml"); return; }
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 64;
    const ctx = canvas.getContext?.("2d");
    if (!ctx) return;
    const img = new Image();
    img.src = hrefOriginal;
    await img.decode();
    if (turno !== turnoPunto) return;
    ctx.drawImage(img, 0, 0, 64, 64);
    const rojo = getComputedStyle(document.documentElement).getPropertyValue("--color-critico").trim() || "#DC2626";
    ctx.fillStyle = rojo;
    ctx.beginPath();
    ctx.arc(48, 16, 14, 0, Math.PI * 2);
    ctx.fill();
    enlace.setAttribute("type", "image/png");
    enlace.setAttribute("href", canvas.toDataURL("image/png"));
  } catch {
    // sin canvas o imagen no decodificable: queda el ícono original
  }
}

const DESTACAR_MS = 60000;
const NINGUNA = new Map();

// Avisos en la pestaña: título con el contador, punto rojo en el ícono, sonido opcional y notificación del navegador.
// Se monta en Marco para que corra en todas las pantallas. Las preferencias se leen en cada cambio (las edita Cuenta).
// error: el servidor no pudo leer las alarmas activas; la lista vacía no se toma como «sin alarmas» (ni avisos ni título).
// destacadas: Map id -> { tipo: "nueva" | "empeoro" } de las alarmas que cambiaron en el último minuto (aviso visual).
// Devuelve { avisoSonido, destacadas }. avisoSonido: texto a mostrar si el sonido está activo pero el navegador lo bloquea, o null.
export function useAvisos(alarmasActivas, listo = true, { error = false } = {}) {
  const previas = useRef(null); // null = aún no hubo una primera carga
  const avisadas = useRef(new Set());
  const maximas = useRef(new Map());
  const cargado = useRef(false);
  const [, redibujar] = useReducer((n) => n + 1, 0);
  const [destacadas, setDestacadas] = useState(NINGUNA);
  const temporizadores = useRef(new Set());
  useEffect(() => {
    const t = temporizadores.current;
    return () => { for (const id of t) clearTimeout(id); t.clear(); };
  }, []);

  // Un solo oyente en el documento: el primer clic o tecla desbloquea el audio si el operador pidió sonido.
  useEffect(() => {
    oyentes.add(redibujar);
    const alTocar = () => {
      if (estadoAudio() !== "running" && leerPreferenciasAviso().sonido) desbloquearAudio();
    };
    document.addEventListener("pointerdown", alTocar, true);
    document.addEventListener("keydown", alTocar, true);
    return () => {
      oyentes.delete(redibujar);
      document.removeEventListener("pointerdown", alTocar, true);
      document.removeEventListener("keydown", alTocar, true);
    };
  }, []);

  useEffect(() => {
    // Hasta la primera foto de /api/ahora la lista está vacía por defecto: eso no es la "primera carga".
    if (!listo || error || !Array.isArray(alarmasActivas)) return;
    const { sonido, minimo } = leerPreferenciasAviso();
    const datos = { previas: cargado.current ? previas.current : null, actuales: alarmasActivas, avisadas: avisadas.current, maximas: maximas.current };
    const r = decidirAvisos({ ...datos, minimo });
    const cambios = decidirDestacadas(datos);
    if (cambios.length) {
      const marca = cambios.map((c) => [c.id, { tipo: c.tipo }]); // objeto propio: al vencer solo se quita si nadie la renovó
      setDestacadas((m) => new Map([...m, ...marca]));
      const t = setTimeout(() => {
        temporizadores.current.delete(t);
        setDestacadas((m) => new Map([...m].filter(([id, v]) => !marca.some(([i, w]) => i === id && w === v))));
      }, DESTACAR_MS);
      temporizadores.current.add(t);
    }
    cargado.current = true;
    avisadas.current = r.avisadas;
    maximas.current = r.maximas;
    previas.current = alarmasActivas;
    if (r.avisar.length) {
      if (sonido) sonar();
      for (const a of r.avisar) notificar(textoAviso(a));
    }
  }, [alarmasActivas, listo, error]);

  const n = contadorPestana(alarmasActivas, error);
  useEffect(() => {
    if (n === null) return; // lectura fallida: queda el último contador
    fijarContador(n);
    ponerPunto(n > 0);
  }, [n]);
  useEffect(() => () => { fijarPantalla(null); fijarContador(0); ponerPunto(false); }, []);

  const { sonido, minimo } = leerPreferenciasAviso();
  return { destacadas, avisoSonido: avisoSonido({ sonido, estadoAudio: estadoAudio(), hayAlarma: !error && deberiaSonar(alarmasActivas, minimo) }) };
}
