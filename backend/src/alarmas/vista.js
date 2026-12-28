// Reglas puras de la «vista» de una alarma (gravedad, tipo, motivo probable).
// Sin reloj, base ni red: `ahora` entra por parámetro.

import { VENTANA_CAMBIOS_MS } from "../comparador/evidencia.js";

export const GRAVEDADES = ["critica", "alta", "media", "info"];

const VENTANA_TORRE_SIN_CONTACTO_MS = 120000;

const cambio = (ev, campos) => (ev?.cambiosDiscretos ?? []).find((c) => campos.includes(c.campo)) ?? null;
const fuera = (ev, campos) => (ev?.valores ?? []).find((v) => campos.includes(v.campo) && v.estado === "fuera") ?? null;
const texto = (x) => (x == null ? null : String(x));
const flecha = (c) => `${texto(c.antes)} → ${texto(c.despues)}`;

// El orden del arreglo es la precedencia. `dado` devuelve { valor } si la señal se dio, o null.
const REGLAS = [
  { clave: "sin_respuesta", texto: "AP sin respuesta", dado: (ev, clase) => (clase === "ap_sin_contacto" ? { valor: null } : null) },
  {
    clave: "reinicio", texto: "El AP se reinició",
    dado: (ev, _clase, reinicioAlCaer) => {
      const c = (ev?.cambiosDiscretos ?? []).find((x) => x.campo === "rebCnt" && Number(x.despues) > Number(x.antes)) ?? reinicioAlCaer;
      return c ? { valor: flecha(c) } : null;
    },
  },
  {
    clave: "canal", texto: "Cambio de canal",
    dado: (ev) => {
      const c = cambio(ev, ["rfFreq", "chWidth"]);
      return c ? { valor: flecha(c) } : null;
    },
  },
  {
    clave: "dfs", texto: "DFS (radar)",
    dado: (ev) => {
      const c = cambio(ev, ["dfsSts"]);
      return c ? { valor: flecha(c) } : null;
    },
  },
  {
    clave: "gps", texto: "Pérdida de GPS / sincronismo",
    dado: (ev) => {
      // gpsSync perdido (cambio discreto) o gpsSats fuera de banda: basta una.
      const c = cambio(ev, ["gpsSync"]);
      if (c) return { valor: flecha(c) };
      const f = fuera(ev, ["gpsSats"]);
      return f ? { valor: texto(f.ultimo) } : null;
    },
  },
  {
    clave: "interferencia", texto: "Interferencia o canal saturado",
    dado: (ev) => {
      const f = fuera(ev, ["retransDl", "frameDl"]);
      return f ? { valor: texto(f.ultimo) } : null;
    },
  },
  {
    clave: "firmware", texto: "Cambio de firmware",
    dado: (ev) => {
      const c = cambio(ev, ["firmware"]);
      return c ? { valor: flecha(c) } : null;
    },
  },
];

const SIN_MOTIVO = { clave: "sin_motivo", texto: "Sin motivo visible" };
export const PRECEDENCIA = [...REGLAS.map((r) => r.clave), SIN_MOTIVO.clave];

// `inicioTs`: solo cuentan los cambios desde 30 min antes (la evidencia guarda los de unas 3 h); sin él, o en un cambio sin
// hora, cuentan todos. `reinicioAlCaer` { antes, despues }: reinicio que recién se vio en la primera métrica tras el inicio.
export function motivoDe(evidencia, clase, { inicioTs = null, reinicioAlCaer = null } = {}) {
  const reciente = (c) => inicioTs == null || c.ts == null || c.ts >= inicioTs - VENTANA_CAMBIOS_MS;
  const ev = evidencia ? { ...evidencia, cambiosDiscretos: (evidencia.cambiosDiscretos ?? []).filter(reciente) } : evidencia;
  const senales = REGLAS.map((r) => {
    const d = r.dado(ev, clase, reinicioAlCaer);
    return { clave: r.clave, texto: r.texto, ok: d === null, valor: d?.valor ?? null };
  });
  const primera = senales.find((s) => !s.ok);
  const motivo = primera ? { clave: primera.clave, texto: primera.texto } : SIN_MOTIVO;
  return { ...motivo, senales };
}

export function motivoDeGrupo(motivos) {
  if (!motivos.length) return { ...SIN_MOTIVO };
  const cuenta = new Map();
  for (const m of motivos) cuenta.set(m.clave, { texto: m.texto, n: (cuenta.get(m.clave)?.n ?? 0) + 1 });
  // Más frecuente; en empate gana el de mayor precedencia.
  const [clave, { texto: t, n }] = [...cuenta.entries()].sort(
    (a, b) => b[1].n - a[1].n || PRECEDENCIA.indexOf(a[0]) - PRECEDENCIA.indexOf(b[0]),
  )[0];
  return { clave, texto: motivos.length > 1 ? `${n} de ${motivos.length} AP: ${t}` : t };
}

const CON_CONFIRMAR = new Set(["reinicio", "canal", "dfs", "gps", "interferencia", "firmware"]);
export const causaSugerida = (claveMotivo) => (CON_CONFIRMAR.has(claveMotivo) ? "radio_ap" : null);

export function esTorreSinContacto(eventos) {
  if (eventos.length < 2 || !eventos.every((e) => e.clase === "ap_sin_contacto")) return false;
  const t = eventos.map((e) => e.inicioTs);
  return Math.max(...t) - Math.min(...t) <= VENTANA_TORRE_SIN_CONTACTO_MS;
}

export function tipoDe({ torreSinContacto, todaLaTorre, clases }) {
  if (torreSinContacto) return "torre_sin_contacto";
  if (todaLaTorre) return "toda_la_torre";
  if (clases.length > 0 && clases.every((c) => c === "ap_sin_contacto")) return "ap_sin_respuesta";
  if (clases.length > 0 && clases.every((c) => c === "gradual")) return "progresiva";
  return "caida_clientes";
}

export function gravedadDe({ clientesAntes, clientesAhora, todaLaTorre, causa, tipo }) {
  if (causa === "corte_luz") return "info";
  // Pérdida progresiva: siempre Media (sin sonido con la preferencia por defecto); decisión de Hernán, 30/11.
  if (tipo === "progresiva") return "media";
  const perdidos = clientesAntes != null && clientesAhora != null ? Math.max(0, clientesAntes - clientesAhora) : null;
  if (todaLaTorre) return "critica";
  if (clientesAhora === 0 && clientesAntes != null && clientesAntes >= 5) return "critica";
  if (perdidos != null && perdidos >= 50) return "critica";
  if (perdidos != null && perdidos >= 20) return "alta";
  return "media";
}

// Suma, o null si algún sumando falta (un dato desconocido no vale 0).
const sumar = (xs) => (xs.some((x) => x == null) ? null : xs.reduce((a, b) => a + b, 0));

function causaMasRepetida(eventos, clasificaciones) {
  const cuenta = new Map();
  for (const e of eventos) {
    const c = clasificaciones?.get(e._id)?.causa;
    if (c) cuenta.set(c, (cuenta.get(c) ?? 0) + 1);
  }
  let mejor = null;
  for (const [c, n] of cuenta) if (!mejor || n > mejor[1]) mejor = [c, n];
  return mejor ? mejor[0] : null;
}

// El mapa promedia y las referencias pueden traer decimales: la pantalla muestra clientes enteros.
const entero = (n) => (n == null ? null : Math.round(n));

const primero = (xs, f) => xs.map(f).find((x) => x != null) ?? null;

export function armarVista({ unidad, eventos, clientesPorMac, apsDeTorre, clasificaciones, minimos, ahora }) {
  const esIncidente = Array.isArray(unidad.eventoIds);
  const alcance = esIncidente ? unidad.alcance : "ap";
  // Un incidente de red abarca varias torres: no tiene torre ni un total de AP de «la» torre.
  const deRed = alcance === "red";
  const cerrada = unidad.estado === "cerrado";
  const macs = [...new Set(eventos.map((e) => e.mac))];

  // Cerradas: lo guardado al cierre; activas: lo que dice el mapa. Ausente del mapa = sin dato (null), salvo un AP sin contacto:
  // sin respuesta no tiene clientes en línea, así que cuenta 0 (el mapa trae 0 solo si el AP figura en la ronda).
  const ahoraDe = (e) => {
    if (cerrada || e.estado === "cerrado") return e.clientesAlCierre ?? null;
    return clientesPorMac?.get(e.mac) ?? (e.clase === "ap_sin_contacto" ? 0 : null);
  };
  const aps = eventos.map((e) => ({
    eventoId: e._id, mac: e.mac, nombre: e.nombreAp ?? null, antes: entero(e.referencia), ahora: entero(ahoraDe(e)),
  }));
  // Cerradas: el mínimo que alcanzó cada AP (resumen.clientesMin de su alarma); es la caída máxima, no lo que había al cerrar.
  for (const a of aps) a.min = cerrada ? entero(minimos?.get(a.eventoId) ?? null) : null;
  const clientesAntes = sumar(aps.map((a) => a.antes));
  const clientesAhora = sumar(aps.map((a) => a.ahora));
  const clientesMin = cerrada ? sumar(aps.map((a) => a.min)) : null;
  // Con el mínimo conocido, la pérdida y la gravedad salen de la caída máxima; sin él, de lo de siempre.
  const clientesBase = clientesMin ?? clientesAhora;
  const clientesPerdidos = clientesAntes != null && clientesBase != null ? Math.max(0, clientesAntes - clientesBase) : null;

  const apAfectados = macs.length;
  const apTorre = deRed ? null : apsDeTorre ?? null;
  const todaLaTorre = alcance === "torre" && apTorre != null && apAfectados >= apTorre && apTorre >= 2;
  const torreSinContacto = esTorreSinContacto(eventos);
  const tipo = tipoDe({ torreSinContacto, todaLaTorre, clases: eventos.map((e) => e.clase) });
  const causa = causaMasRepetida(eventos, clasificaciones);
  const gravedad = gravedadDe({ clientesAntes, clientesAhora: clientesBase, todaLaTorre, causa, tipo });

  // Motivo de cada evento: evidencia del primer episodio (puede faltar).
  const motivos = eventos.map((e) => motivoDe(e.episodios?.[0]?.evidencia ?? null, e.clase, {
    inicioTs: e.episodios?.[0]?.inicioTs ?? e.inicioTs, reinicioAlCaer: e.reinicioAlCaer,
  }));
  const motivo = motivoDeGrupo(motivos.map((m) => ({ clave: m.clave, texto: m.texto })));
  const representante = motivos.find((m) => m.clave === motivo.clave) ?? motivos[0] ?? motivoDe(null, "caida_clientes");

  return {
    _id: unidad._id,
    alcance,
    torre: deRed ? null : primero(eventos, (e) => e.torre) ?? (alcance === "torre" ? unidad.clave ?? null : null),
    red: primero(eventos, (e) => e.red),
    nombre: esIncidente ? (deRed ? "Toda la red" : unidad.clave || null) : (unidad.nombreAp || unidad.mac),
    // El rótulo del incidente es una advertencia (p. ej. «Posible falla de cnMaestro o de su enlace»), no un nombre.
    rotulo: esIncidente ? unidad.rotulo || null : null,
    macs,
    eventoIds: eventos.map((e) => e._id),
    estado: unidad.estado,
    inicioTs: unidad.inicioTs,
    finTs: unidad.finTs ?? null,
    cierre: unidad.cierre ?? null, // recuperado | sin_recuperacion | operador | excluido | absorbido | unidad_borrada
    clientesAntes,
    clientesAhora,
    clientesMin,
    clientesPerdidos,
    apAfectados,
    apTorre,
    // Prolongado: todos sus eventos llevan la marca de sin contacto prolongado (no entra en las alarmas activas de /ahora).
    prolongado: eventos.length > 0 && eventos.every((e) => e.sinContactoProlongado === true),
    todaLaTorre,
    torreSinContacto,
    tipo,
    gravedad,
    motivo,
    senales: representante.senales,
    causaSugerida: causaSugerida(motivo.clave),
    causa,
    reconocidoPor: primero(eventos, (e) => clasificaciones?.get(e._id)?.usuario),
    clasificadoPor: primero(eventos, (e) => clasificaciones?.get(e._id)?.clasificadoPor),
    aps,
    actualizada: ahora,
  };
}
