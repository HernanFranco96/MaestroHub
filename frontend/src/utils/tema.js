import { almacenLocal } from "./almacen.js";
// Tema claro/oscuro por operador: se guarda en localStorage y se marca en <html data-tema="...">.
export const CLAVE = "vigia-tema";
const VALIDOS = ["claro", "oscuro"];

// Valor guardado si es válido; si no (o si el almacén falla), la preferencia del sistema.
export function leerTema(almacen = almacenLocal(), prefiereOscuro = false) {
  try {
    const guardado = almacen?.getItem(CLAVE);
    if (VALIDOS.includes(guardado)) return guardado;
  } catch {
    // almacén bloqueado (modo privado, datos del sitio bloqueados): se usa la preferencia del sistema
  }
  return prefiereOscuro ? "oscuro" : "claro";
}

export function guardarTema(tema, almacen = almacenLocal()) {
  try {
    almacen?.setItem(CLAVE, tema);
  } catch {
    // sin almacén el tema vale solo para esta visita
  }
}

export function aplicarTema(tema, raiz = document.documentElement) {
  raiz.setAttribute("data-tema", tema);
}

// Elección de la persona: "claro", "oscuro" o "sistema" (sin valor guardado: sigue prefers-color-scheme).
export function leerEleccion(almacen = almacenLocal()) {
  try {
    const guardado = almacen?.getItem(CLAVE);
    if (VALIDOS.includes(guardado)) return guardado;
  } catch {
    // almacén bloqueado: se trata como «del sistema»
  }
  return "sistema";
}

// «Del sistema» borra la elección guardada; claro y oscuro la escriben. -> el tema que corresponde aplicar ahora.
export function guardarEleccion(eleccion, prefiereOscuro = false, almacen = almacenLocal()) {
  if (eleccion === "sistema") {
    try {
      almacen?.removeItem(CLAVE);
    } catch {
      // sin almacén no hay nada que borrar
    }
    return prefiereOscuro ? "oscuro" : "claro";
  }
  guardarTema(eleccion, almacen);
  return eleccion;
}

// Gestor del tema de la sesión: una sola fuente para el botón del menú, el radio de Mi cuenta, los cambios del sistema
// (prefers-color-scheme) y los de otra pestaña (evento storage). Todo entra por parámetro para poder probarlo.
//  - `almacen`: localStorage (puede fallar o estar bloqueado).
//  - `raiz`: <html>, donde se marca data-tema.
//  - `prefiereOscuro()`: lee prefers-color-scheme en el momento.
// La elección hecha en esta sesión se recuerda en memoria: con el almacenamiento bloqueado no se pierde y el sistema no
// la pisa. Un cambio en otra pestaña (storage) la reemplaza por lo que haya guardado.
export function crearGestorTema({ almacen, raiz, prefiereOscuro = () => false }) {
  let sesion = null; // elección de esta sesión; null = leer del almacén
  const oyentes = new Set();
  const eleccion = () => sesion ?? leerEleccion(almacen);
  const temaPara = (e) => (e === "sistema" ? (prefiereOscuro() ? "oscuro" : "claro") : e);
  const temaActual = () => (raiz.getAttribute?.("data-tema") === "oscuro" ? "oscuro" : "claro");
  const aplicar = () => {
    aplicarTema(temaPara(eleccion()), raiz);
    oyentes.forEach((f) => f());
  };
  return {
    eleccion,
    temaActual,
    iniciar: aplicar,
    elegir(valor) {
      sesion = valor;
      guardarEleccion(valor, prefiereOscuro(), almacen); // si el almacén falla, queda en memoria
      aplicar();
    },
    // prefers-color-scheme cambió: solo importa si la elección es «del sistema».
    alCambiarSistema() {
      if (eleccion() === "sistema") aplicar();
    },
    // Evento storage: `clave` null = se vació el almacén. Lo de otra pestaña manda sobre la memoria de esta.
    alCambiarAlmacen(clave) {
      if (clave !== null && clave !== CLAVE) return;
      sesion = null;
      aplicar();
    },
    suscribir(f) {
      oyentes.add(f);
      return () => oyentes.delete(f);
    },
  };
}
