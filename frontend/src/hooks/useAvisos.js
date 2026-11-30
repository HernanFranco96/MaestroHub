import { useEffect, useRef } from "react";
import { decidirAvisos, leerPreferenciasAviso, sinReconocer, textoAviso, tituloPestana } from "../utils/avisos.js";

let contexto = null;

// Beep corto (~0.2 s, 880 Hz, volumen bajo). El AudioContext se crea al primer uso; si el navegador lo mantiene
// suspendido (el operador aún no hizo clic en la página), se omite en silencio.
export function sonar() {
  try {
    const Audio = globalThis.AudioContext ?? globalThis.webkitAudioContext;
    if (!Audio) return;
    contexto ??= new Audio();
    if (contexto.state === "suspended") contexto.resume?.().catch(() => {});
    if (contexto.state !== "running") return;
    const osc = contexto.createOscillator();
    const ganancia = contexto.createGain();
    osc.frequency.value = 880;
    ganancia.gain.value = 0.08;
    osc.connect(ganancia).connect(contexto.destination);
    osc.start();
    osc.stop(contexto.currentTime + 0.2);
  } catch {
    // sin audio disponible: el aviso visual basta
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
let hrefOriginal = null;
async function ponerPunto(conPunto) {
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

// Avisos en la pestaña: título con el contador, punto rojo en el ícono, sonido opcional y notificación del navegador.
// Se monta en Marco para que corra en todas las pantallas. Las preferencias se leen en cada cambio (las edita Cuenta).
export function useAvisos(alarmasActivas, listo = true) {
  const previas = useRef(null); // null = aún no hubo una primera carga
  const avisadas = useRef(new Set());
  const cargado = useRef(false);

  useEffect(() => {
    // Hasta la primera foto de /api/ahora la lista está vacía por defecto: eso no es la "primera carga".
    if (!listo || !Array.isArray(alarmasActivas)) return;
    const { sonido, minimo } = leerPreferenciasAviso();
    const r = decidirAvisos({ previas: cargado.current ? previas.current : null, actuales: alarmasActivas, avisadas: avisadas.current, minimo });
    cargado.current = true;
    avisadas.current = r.avisadas;
    previas.current = alarmasActivas;
    if (r.avisar.length) {
      if (sonido) sonar();
      for (const a of r.avisar) notificar(textoAviso(a));
    }
  }, [alarmasActivas, listo]);

  const n = sinReconocer(alarmasActivas);
  useEffect(() => {
    document.title = tituloPestana(n);
    ponerPunto(n > 0);
  }, [n]);
  useEffect(() => () => { document.title = "Vigía"; ponerPunto(false); }, []);
}
