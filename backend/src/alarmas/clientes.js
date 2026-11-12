// Historia de los clientes de una alarma: qué agregar de una ronda según lo último guardado. Pura: sin reloj, base ni red.
// `cambios` suma [ts, enLinea, motivo] solo cuando cambia el estado o el motivo; `radio` suma una fila (con lstUpd y upTime)
// cuando cambia lstUpd o algún valor.
import { CAMPOS_RADIO } from "./extraer.js";

// Último estado conocido de un cliente: { enLinea, motivo, lstUpd, upTime, radio: { <campo>: valor } }.
function filaDe(sm, ts) {
  return { ts, lstUpd: sm.lstUpd ?? null, upTime: sm.upTime ?? null, ...Object.fromEntries(CAMPOS_RADIO.map((c) => [c, sm.radio?.[c] ?? null])) };
}

function radioDistinto(previo, sm) {
  if ((sm.lstUpd ?? null) !== previo.lstUpd || (sm.upTime ?? null) !== previo.upTime) return true;
  return CAMPOS_RADIO.some((c) => (sm.radio?.[c] ?? null) !== previo.radio[c]);
}

// Devuelve { cambio, fila, estado } o null si no hay nada que agregar.
export function compararCliente(previo, sm, ts) {
  const motivo = sm.motivo ?? null;
  const enLinea = sm.enLinea ?? null;
  const cambio = !previo || previo.enLinea !== enLinea || previo.motivo !== motivo ? [ts, enLinea, motivo] : null;
  const fila = !previo || radioDistinto(previo, sm) ? filaDe(sm, ts) : null;
  if (!cambio && !fila) return null;
  const estado = {
    enLinea, motivo,
    lstUpd: fila ? fila.lstUpd : previo.lstUpd,
    upTime: fila ? fila.upTime : previo.upTime,
    radio: fila ? Object.fromEntries(CAMPOS_RADIO.map((c) => [c, fila[c]])) : previo.radio,
  };
  return { cambio, fila, estado };
}

// Filas de radio en columnas: { ts[], lstUpd[], <campos>[], upTime[] }.
export function columnas(filas) {
  const col = { ts: [], lstUpd: [], ...Object.fromEntries(CAMPOS_RADIO.map((c) => [c, []])), upTime: [] };
  for (const f of filas ?? []) for (const k of Object.keys(col)) col[k].push(f[k] ?? null);
  return col;
}

// Cliente nuevo en el documento: { mac, cambios, radio: { ts[], lstUpd[], <campos>[] }, upTime[] }.
export function clienteNuevo(mac, { cambios, filas }) {
  const { upTime, ...radio } = columnas(filas);
  return { mac, cambios: cambios ?? [], radio, upTime };
}

// Estado de cada cliente a partir de lo guardado (al retomar una alarma después de un reinicio): Map mac -> estado.
export function estadosDesdeDoc(clientes) {
  const mapa = new Map();
  for (const c of clientes ?? []) {
    const ultimo = c.cambios?.at(-1);
    const n = (c.radio?.ts?.length ?? 0) - 1;
    mapa.set(c.mac, {
      enLinea: ultimo ? ultimo[1] : undefined,
      motivo: ultimo ? ultimo[2] : undefined,
      lstUpd: n >= 0 ? c.radio.lstUpd?.[n] ?? null : undefined,
      upTime: n >= 0 ? c.upTime?.[n] ?? null : undefined,
      radio: Object.fromEntries(CAMPOS_RADIO.map((k) => [k, n >= 0 ? c.radio[k]?.[n] ?? null : undefined])),
    });
  }
  return mapa;
}
