import { aplicarAlarma, aplicarDelta } from "./grilla.js";

// Estado base a partir de la respuesta de /api/ahora.
export function rondaDeFoto(foto) {
  return {
    ultimaTs: foto.salud?.ultimaExitosaTs ?? null,
    hueco: false,
    ceguera: false,
    resumen: foto.resumen ?? null,
    salud: foto.salud ?? null,
    grilla: foto.grilla ?? null,
    sinContactoProlongado: foto.sinContactoProlongado ?? [],
  };
}

// Aplica un evento "ronda" del socket. Sin estado previo no hay nada que actualizar.
// ultimaTs nunca retrocede; una ronda con hueco no toca la grilla.
export function aplicarRonda(previa, r) {
  if (!previa || !r || typeof r !== "object") return previa;
  const conDatos = r.hueco !== true;
  const ultimaTs = conDatos && typeof r.ts === "number" ? Math.max(r.ts, previa.ultimaTs ?? r.ts) : previa.ultimaTs;
  return {
    ...previa,
    ultimaTs,
    hueco: r.hueco === true,
    ceguera: r.ceguera === true,
    resumen: r.resumen ?? previa.resumen,
    grilla: conDatos ? aplicarDelta(previa.grilla, r.deltaGrilla, r.ts) : previa.grilla,
  };
}

// Une la foto de /api/ahora con lo que llego por socket mientras se pedia (bufer, en orden de llegada:
// {tipo: "ronda"|"alarma", datos}). Las rondas se reaplican solo si son posteriores a la foto
// (ts > salud.ultimaExitosaTs); las alarmas siempre, por id, porque la foto puede ser mas vieja que el cambio.
export function fusionarFoto(foto, bufer = []) {
  const corte = foto.salud?.ultimaExitosaTs ?? -Infinity;
  let ronda = rondaDeFoto(foto);
  let alarmas = Array.isArray(foto.alarmas) ? foto.alarmas : [];
  for (const ev of bufer) {
    if (ev.tipo === "ronda" && typeof ev.datos?.ts === "number" && ev.datos.ts > corte) ronda = aplicarRonda(ronda, ev.datos);
    else if (ev.tipo === "alarma" && ev.datos?.id != null) alarmas = aplicarAlarma(alarmas, ev.datos);
  }
  return { ronda, alarmas };
}
