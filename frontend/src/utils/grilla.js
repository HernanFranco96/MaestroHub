// Funciones puras para mantener en el navegador la grilla y las alarmas a partir de lo que publica el socket.
const PASO_MS = 30000;
const VACIO = "sin_datos";

// delta: [{mac, valor, estado}] con lo que cambió en la última ronda. Con `ts` posterior al último paso la ventana
// avanza (el largo no cambia) y las filas sin cambio arrastran su último valor; sin `ts`, o con un `ts` que no es
// posterior, solo se corrige el último paso. Un salto de varios pasos deja los intermedios como sin datos.
export function aplicarDelta(grilla, delta, ts) {
  if (!grilla || !Array.isArray(grilla.pasos) || !Array.isArray(grilla.filas)) return { pasos: [], filas: [] };
  const largo = grilla.pasos.length;
  if (largo === 0) return grilla;
  const paso = largo > 1 ? grilla.pasos[1] - grilla.pasos[0] : PASO_MS;
  const ultimo = grilla.pasos[largo - 1];
  const avance = typeof ts === "number" && ts > ultimo ? Math.max(1, Math.round((ts - ultimo) / paso)) : 0;
  const cambios = new Map((delta ?? []).map((d) => [d.mac, d]));

  const pasos = avance ? [...grilla.pasos, ...Array.from({ length: avance }, (_, i) => ultimo + (i + 1) * paso)].slice(-largo) : [...grilla.pasos];
  const nueva = (valores, estados, d) => {
    let v = [...valores];
    let e = [...estados];
    if (avance) {
      const arrastreV = v[largo - 1] ?? null;
      const arrastreE = e[largo - 1] ?? VACIO;
      const extraV = Array.from({ length: avance }, (_, i) => (i === avance - 1 ? arrastreV : null));
      const extraE = Array.from({ length: avance }, (_, i) => (i === avance - 1 ? arrastreE : VACIO));
      v = [...v, ...extraV].slice(-largo);
      e = [...e, ...extraE].slice(-largo);
    }
    if (d) {
      v[largo - 1] = d.valor ?? null;
      e[largo - 1] = d.estado ?? VACIO;
    }
    return { valores: v, estados: e };
  };

  const filas = grilla.filas.map((f) => {
    const d = cambios.get(f.mac);
    cambios.delete(f.mac);
    const fila = { ...f, ...nueva(f.valores, f.estados, d) };
    if (d) {
      if (d.excluido === true) fila.excluido = true;
      else delete fila.excluido;
    }
    return fila;
  });
  for (const d of cambios.values()) {
    const vacios = Array(largo).fill(null);
    filas.push({ mac: d.mac, nombre: null, torre: null, red: null, gravedad: 0, ...nueva(vacios, Array(largo).fill(VACIO), d), ...(d.excluido === true ? { excluido: true } : {}) });
  }
  return { pasos, filas };
}

// Una alarma retirada o cerrada sale de la lista abierta; cualquier otra se agrega o reemplaza por id.
export function aplicarAlarma(lista, alarma) {
  const resto = (lista ?? []).filter((a) => a.id !== alarma.id);
  if (alarma.retirada === true || alarma.estado === "cerrado") return resto;
  const i = (lista ?? []).findIndex((a) => a.id === alarma.id);
  if (i === -1) return [...resto, alarma];
  const copia = [...lista];
  copia[i] = alarma;
  return copia;
}
