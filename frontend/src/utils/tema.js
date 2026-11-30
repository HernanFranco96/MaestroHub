// Tema claro/oscuro por operador: se guarda en localStorage y se marca en <html data-tema="...">.
const CLAVE = "vigia-tema";
const VALIDOS = ["claro", "oscuro"];

// Valor guardado si es válido; si no (o si el almacén falla), la preferencia del sistema.
export function leerTema(almacen = globalThis.localStorage, prefiereOscuro = false) {
  try {
    const guardado = almacen?.getItem(CLAVE);
    if (VALIDOS.includes(guardado)) return guardado;
  } catch {
    // almacén bloqueado (modo privado, datos del sitio bloqueados): se usa la preferencia del sistema
  }
  return prefiereOscuro ? "oscuro" : "claro";
}

export function guardarTema(tema, almacen = globalThis.localStorage) {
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
export function leerEleccion(almacen = globalThis.localStorage) {
  try {
    const guardado = almacen?.getItem(CLAVE);
    if (VALIDOS.includes(guardado)) return guardado;
  } catch {
    // almacén bloqueado: se trata como «del sistema»
  }
  return "sistema";
}

// «Del sistema» borra la elección guardada; claro y oscuro la escriben. -> el tema que corresponde aplicar ahora.
export function guardarEleccion(eleccion, prefiereOscuro = false, almacen = globalThis.localStorage) {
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
