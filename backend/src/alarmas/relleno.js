// Relleno único de alarmas para eventos anteriores al despliegue del armador: usa las series de AP y las rondas crudas que
// todavía existan. Reusa el armador (mismas escrituras con guarda optimista, así que puede correr junto al del backend).
import { crearArmadorAlarmas } from "./armador.js";
import loggerPorDefecto from "../config/logger.js";

const MAX_VUELTAS = 200; // tope de seguridad: más de lo que tardan en distribuirse las 24 h de rondas retenidas

export function leerArgs(argv) {
  const valores = {};
  for (let i = 0; i < argv.length; i += 2) {
    const clave = argv[i];
    if (clave !== "--desde" && clave !== "--rondas") throw new Error(`Argumento desconocido: ${clave}`);
    if (argv[i + 1] === undefined || argv[i + 1].startsWith("--")) throw new Error(`Falta el valor de ${clave}`);
    valores[clave] = argv[i + 1];
  }
  const desdeTs = Date.parse(valores["--desde"] ?? "");
  if (!Number.isFinite(desdeTs)) throw new Error("Falta --desde con una fecha válida, por ejemplo --desde 2026-11-10T21:58:00Z");
  return { desdeTs, dirRondas: valores["--rondas"] ?? "/rondas" };
}

// Devuelve un resumen por alarma de los eventos con inicioTs >= desdeTs.
export async function rellenarAlarmas({ repos, dirRondas, desdeTs, leerConfig, reloj = Date.now, logger = loggerPorDefecto, maxRondasPorTick, rondas }) {
  const armador = crearArmadorAlarmas({
    repos, dirRondas, reloj, logger, leerConfig, ...(maxRondasPorTick ? { maxRondasPorTick } : {}), ...(rondas ? { rondas } : {}),
  });

  async function alarmasDelRango() {
    const eventos = (await repos.leerEventosParaAlarmas(desdeTs)).filter((e) => e.inicioTs >= desdeTs);
    const lista = [];
    for (const e of eventos) { // de a una, nunca en paralelo
      const al = await repos.leerAlarma(e._id);
      if (al) lista.push(al);
    }
    return lista;
  }
  const huella = (lista) => JSON.stringify(lista.map((a) => [a._id, a.cerrada, a.rondasHasta, a.huecosRondas, a.completo?.ap, a.completo?.clientes]).sort());

  let lista = [];
  let previa = null;
  for (let i = 0; i < MAX_VUELTAS; i++) {
    await armador.tick({ desdeTs });
    lista = await alarmasDelRango();
    const h = huella(lista);
    if (h === previa || !lista.some((a) => !a.cerrada)) break; // sin avance entre dos ticks, o nada abierto
    previa = h;
  }
  return lista
    .sort((a, b) => a.inicioTs - b.inicioTs)
    .map((a) => ({
      id: a._id, mac: a.mac, nombre: a.nombre, inicioTs: a.inicioTs, cerrada: a.cerrada, completo: a.completo, huecosRondas: a.huecosRondas ?? 0, rondasDesde: a.rondasDesde ?? null,
    }));
}

export function lineaResumen(r) {
  return `${r.id} | ${r.nombre ?? r.mac} | inicio ${new Date(r.inicioTs).toISOString()} | completo.ap=${r.completo.ap} completo.clientes=${r.completo.clientes} | huecosRondas=${r.huecosRondas}`;
}
