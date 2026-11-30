import { aplicarAlarma, aplicarDelta } from "./grilla.js";

// Estado base a partir de la respuesta de /api/ahora.
export function rondaDeFoto(foto) {
  // Un error del colector posterior a la última muestra buena es ceguera vigente: el aviso aparece al cargar.
  const err = foto.salud?.ultimoError;
  const corte = foto.salud?.ultimaExitosaTs;
  const ciega = Boolean(err && (typeof err.ts !== "number" || typeof corte !== "number" || err.ts >= corte));
  return {
    ultimaTs: foto.salud?.ultimaExitosaTs ?? null,
    hueco: false,
    ceguera: ciega,
    errorTipo: ciega ? err.tipo ?? null : null,
    resumen: foto.resumen ?? null,
    salud: foto.salud ?? null,
    grilla: foto.grilla ?? null,
    sinContactoProlongado: foto.sinContactoProlongado ?? [],
  };
}

// Aplica un evento "ronda" del socket. Sin estado previo no hay nada que actualizar.
// ultimaTs nunca retrocede; una ronda con hueco o ceguera no toca la grilla ni el resumen (vendría en ceros).
export function aplicarRonda(previa, r) {
  if (!previa || !r || typeof r !== "object") return previa;
  const conDatos = r.hueco !== true;
  const ultimaTs = conDatos && typeof r.ts === "number" ? Math.max(r.ts, previa.ultimaTs ?? r.ts) : previa.ultimaTs;
  return {
    ...previa,
    ultimaTs,
    hueco: r.hueco === true,
    ceguera: r.ceguera === true,
    errorTipo: r.hueco === true || r.ceguera === true ? r.error?.tipo ?? null : null,
    resumen: conDatos && r.ceguera !== true ? r.resumen ?? previa.resumen : previa.resumen,
    grilla: conDatos ? aplicarDelta(previa.grilla, r.deltaGrilla, r.ts) : previa.grilla,
  };
}

// Une la foto de /api/ahora con lo que llego por socket mientras se pedia (bufer, en orden de llegada:
// {tipo: "ronda"|"alarma", datos}). Las rondas se reaplican solo si son posteriores a la foto
// (ts > salud.ultimaExitosaTs); las alarmas siempre, por id, porque la foto puede ser mas vieja que el cambio.
// alarmasActivas (vistas del NOC) se toman tal cual de la foto: el socket no las trae, se renuevan recargando.
export function fusionarFoto(foto, bufer = []) {
  const corte = foto.salud?.ultimaExitosaTs ?? -Infinity;
  let ronda = rondaDeFoto(foto);
  let alarmas = Array.isArray(foto.alarmas) ? foto.alarmas : [];
  for (const ev of bufer) {
    if (ev.tipo === "ronda" && typeof ev.datos?.ts === "number" && ev.datos.ts > corte) ronda = aplicarRonda(ronda, ev.datos);
    else if (ev.tipo === "alarma" && ev.datos?.id != null) alarmas = aplicarAlarma(alarmas, ev.datos);
  }
  return {
    ronda, alarmas,
    alarmasActivas: Array.isArray(foto.alarmasActivas) ? foto.alarmasActivas : [],
    alarmasActivasError: foto.alarmasActivasError === true, // el servidor no pudo leerlas: la lista vacía no es «sin alarmas»
  };
}
