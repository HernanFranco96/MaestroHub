// Arma las alarmas guardadas con su propio temporizador, aparte del colector y del motor: un error acá se registra y nunca
// llega a una ronda. Un tick: (1) crea la alarma de cada evento reciente que no la tiene (salvo AP excluidos) y reabre las
// cerradas cuyo evento se reabrió; (2) recalcula la ventana de cada alarma abierta con su evento; (3) lee cada ronda grabada
// una sola vez y la reparte a las alarmas cuya ventana la contiene; (4) reescribe la parte del AP y cierra las que terminaron.
// Nunca corren dos ticks a la vez.
import * as modRondas from "../colector/rondas.js";
import loggerPorDefecto from "../config/logger.js";
import { ventanaAlarma, inicioEvento } from "./ventana.js";
import { smsPorAp } from "./extraer.js";
import { serieAp, serieMetricas, listaTransiciones } from "./series.js";
import { compararCliente, estadosDesdeDoc } from "./clientes.js";

const HORA_MS = 3600000;
const MARGEN_MS = 60000; // una ronda de diferencia en los bordes de la ventana
// Pasada esta espera después de `hasta`, las rondas que faltan ya no van a llegar (se graban en el momento): cierra igual.
const ESPERA_RONDAS_MS = HORA_MS;
const RONDAS_POR_ESCRITURA = 30;
// Rondas leídas como mucho por tick (2 h de historia): acota la CPU de un tick; lo que falta sigue en el próximo.
export const MAX_RONDAS_POR_TICK = 240;

const mayus = (m) => (typeof m === "string" ? m.toUpperCase() : m);

export function docAlarmaNueva(evento, identidad, ahora) {
  const { desde, hasta, recortada } = ventanaAlarma(evento);
  const id = identidad
    ? { nombre: identidad.nombre ?? null, ip: identidad.ip ?? null, modelo: identidad.modelo ?? null, firmware: identidad.firmware ?? null, torre: identidad.torre ?? null, red: identidad.red ?? null }
    : null;
  return {
    _id: evento._id, mac: evento.mac, nombre: id?.nombre ?? evento.nombreAp ?? null, torre: evento.torre ?? id?.torre ?? null, red: id?.red ?? null,
    identidad: id, clase: evento.clase ?? null, inicioTs: evento.inicioTs ?? inicioEvento(evento), finTs: evento.finTs ?? null,
    desde, hasta, recortada, cerrada: false, creada: ahora,
    ap: serieAp([], desde, hasta), metricas: serieMetricas([]), transiciones: [], clientes: [],
    rondasDesde: null, rondasHasta: null, huecosRondas: 0, completo: { ap: false, clientes: false },
    evento: { estado: evento.estado ?? null, cierre: evento.cierre ?? null, episodios: evento.episodios ?? [], referencia: evento.referencia ?? null, incidenteId: evento.incidenteId ?? null },
    resumen: { clientesAntes: null, clientesMin: null },
    clasificacion: null, historialClasificacion: [], reconocidoPor: null, reconocidoTs: null,
  };
}

export function crearArmadorAlarmas({
  repos, dirRondas, reloj = Date.now, logger = loggerPorDefecto, leerConfig, cadaMs = 300000, buscarDesdeMs = 25 * HORA_MS, rondas = modRondas,
  maxRondasPorTick = MAX_RONDAS_POR_TICK, refrescarVistas = async () => {},
}) {
  const estados = new Map(); // id de alarma -> Map(mac -> último estado del cliente); se rehace del documento si falta
  // Los SM por AP de cada ronda: del índice que graba el colector (barato) o, si el módulo de rondas no lo ofrece, de la
  // ronda entera. Leer la ronda entera por cada alarma era el ~90 % de la CPU del backend.
  const leerSms = rondas.leerSmsPorAp
    ? (d, ts) => rondas.leerSmsPorAp(d, ts)
    : async (d, ts) => { const r = await rondas.leerRonda(d, ts); return r ? smsPorAp(r) : null; };
  let enCurso = null;
  let temporizador = null;
  let parando = false;

  // null si no se pudo leer la configuración: sin la lista de excluidos no se crea ninguna alarma en este tick.
  async function excluidos() {
    try {
      const cfg = leerConfig ? await leerConfig() : null;
      return new Set((cfg?.excluidos ?? []).map(mayus));
    } catch (err) {
      logger.error({ err }, "Alarmas: no se pudo leer la configuración; este tick no crea alarmas nuevas");
      return null;
    }
  }

  // (1) Crear las que faltan y reabrir las cerradas cuyo evento siguió.
  async function crearYReabrir(ahora, desde) {
    const fuera = await excluidos();
    const eventos = await repos.leerEventosParaAlarmas(desde);
    const previas = new Map((await repos.leerEstadoAlarmas(eventos.map((e) => e._id))).map((a) => [a._id, a]));
    for (const ev of eventos) {
      if (parando) return;
      try {
        const previa = previas.get(ev._id);
        if (!previa) {
          if (!fuera || !(ev.inicioTs >= desde) || fuera.has(mayus(ev.mac))) continue;
          const completo = await repos.leerEvento(ev._id);
          if (!completo) continue;
          const identidad = await repos.leerIdentidad(ev.mac);
          if (await repos.crearAlarmaSiFalta(docAlarmaNueva(completo, identidad, ahora))) logger.info({ id: ev._id }, "Alarmas: alarma creada");
        } else if (previa.cerrada && ventanaAlarma(ev).hasta > previa.hasta) {
          if (await repos.reabrirAlarma(ev._id)) logger.info({ id: ev._id }, "Alarmas: el evento siguió; la alarma se reabre");
        }
      } catch (err) {
        logger.error({ err, id: ev._id }, "Alarmas: no se pudo crear o reabrir la alarma");
      }
    }
  }

  // (2) Ventana vigente de cada alarma abierta.
  async function preparar() {
    const trabajo = [];
    for (const al of await repos.leerAlarmasAbiertas()) {
      try {
        const evento = await repos.leerEvento(al._id);
        const { desde, hasta, recortada } = evento ? ventanaAlarma(evento) : al;
        trabajo.push({ al, evento, desde, hasta, recortada: recortada === true, rondasDesde: al.rondasDesde ?? null, rondasHasta: al.rondasHasta ?? null,
          lote: new Map(), loteRondas: 0, loteDesde: null, pendiente: null, falla: false, quedan: false,
        });
      } catch (err) {
        logger.error({ err, id: al._id }, "Alarmas: no se pudo leer el evento de la alarma");
      }
    }
    return trabajo;
  }

  async function estadoClientes(id) {
    let mapa = estados.get(id);
    if (!mapa) {
      mapa = estadosDesdeDoc((await repos.leerClientesAlarma(id))?.clientes);
      estados.set(id, mapa);
    }
    return mapa;
  }

  // Junta en memoria lo que cambió; se escribe cada RONDAS_POR_ESCRITURA rondas (cada escritura reescribe el documento).
  async function aplicarRonda(t, porAp, ts) {
    const mapa = await estadoClientes(t.al._id);
    const vistos = new Set();
    for (const sm of Object.hasOwn(porAp, t.al.mac) ? porAp[t.al.mac] : []) {
      if (vistos.has(sm.mac)) continue;
      vistos.add(sm.mac);
      const r = compararCliente(mapa.get(sm.mac), sm, ts);
      if (!r) continue;
      let c = t.lote.get(sm.mac);
      if (!c) t.lote.set(sm.mac, (c = { mac: sm.mac, nuevo: !mapa.has(sm.mac), cambios: [], filas: [] }));
      if (r.cambio) c.cambios.push(r.cambio);
      if (r.fila) c.filas.push(r.fila);
      mapa.set(sm.mac, r.estado);
    }
    if (t.rondasDesde == null && t.loteDesde == null) t.loteDesde = ts;
    t.pendiente = ts;
    if (++t.loteRondas >= RONDAS_POR_ESCRITURA) await escribirLote(t);
  }

  async function escribirLote(t) {
    if (t.pendiente == null) return;
    const ok = await repos.agregarRondaClientes(t.al._id, t.pendiente, [...t.lote.values()], t.loteDesde != null ? { rondasDesde: t.loteDesde } : {});
    if (!ok) throw new Error("la alarma ya tenía esta ronda (otro armador)");
    if (t.loteDesde != null) t.rondasDesde = t.loteDesde;
    t.rondasHasta = t.pendiente;
    t.pendiente = null;
    t.loteDesde = null;
    t.loteRondas = 0;
    t.lote = new Map();
  }

  function fallo(t, err, mensaje, ts) {
    t.falla = true;
    estados.delete(t.al._id); // lo de memoria quedó adelantado: se rehace del documento
    logger.error({ err, id: t.al._id, ts }, mensaje);
  }

  // (3) Cada ronda se lee una vez, de a una (no se cargan todas juntas), y se reparte.
  async function repartirRondas(trabajo, ahora) {
    if (!dirRondas || !trabajo.length) return;
    const piso = (t) => t.rondasHasta ?? t.desde - 1;
    const pisos = new Map(trabajo.map((t) => [t, piso(t)]));
    const desde = Math.min(...pisos.values());
    const hasta = Math.min(ahora, Math.max(...trabajo.map((t) => t.hasta)));
    if (!(hasta > desde)) return;
    const lista = await rondas.listarRondas(dirRondas, desde + 1, hasta);
    let leidas = 0;
    for (const ts of lista) {
      if (parando) break;
      const quienes = trabajo.filter((t) => !t.falla && ts > pisos.get(t) && ts >= t.desde && ts <= t.hasta);
      if (!quienes.length) continue;
      if (leidas >= maxRondasPorTick) {
        for (const t of quienes) t.quedan = true; // siguen en el próximo tick: todavía no se pueden cerrar
        continue;
      }
      leidas++;
      const porAp = await leerSms(dirRondas, ts);
      for (const t of quienes) {
        try {
          if (porAp) await aplicarRonda(t, porAp, ts);
          else {
            await escribirLote(t);
            await repos.marcarHuecoRondas(t.al._id, ts);
            t.rondasHasta = ts;
          }
        } catch (err) {
          fallo(t, err, "Alarmas: no se pudo agregar la ronda; se retoma en el próximo tick", ts);
        }
      }
    }
    for (const t of trabajo) {
      if (t.falla) continue;
      try {
        await escribirLote(t);
      } catch (err) {
        fallo(t, err, "Alarmas: no se pudo agregar la ronda; se retoma en el próximo tick");
      }
    }
  }

  // (4) Parte del AP desde estado_ap, metricas_ap y transiciones_sm; cierra si la ventana terminó y las rondas la cubren.
  async function guardarAp(t, ahora) {
    const { al, evento, desde, hasta } = t;
    const tope = Math.min(ahora, hasta);
    const estadosAp = await repos.leerEstadosDeAp(al.mac, desde, tope);
    const metricasAp = await repos.leerMetricasDeAp(al.mac, desde, tope);
    const transiciones = await repos.leerTransicionesAp(al.mac, desde, tope);
    const ap = serieAp(estadosAp, desde, hasta);
    const rondasCubren = t.rondasHasta != null && t.rondasHasta >= hasta - MARGEN_MS;
    const cerrada = !t.falla && !t.quedan && ahora > hasta && (rondasCubren || ahora > hasta + ESPERA_RONDAS_MS);
    const completo = {
      ap: ap.ts.length > 0 && ap.ts[0] <= desde + MARGEN_MS,
      clientes: t.rondasDesde != null && t.rondasDesde <= desde + MARGEN_MS && (!cerrada || rondasCubren),
    };
    await repos.guardarParteAp(al._id, {
      ap, metricas: serieMetricas(metricasAp), transiciones: listaTransiciones(transiciones), evento, desde, hasta, recortada: t.recortada, cerrada, completo,
    });
    if (cerrada) {
      estados.delete(al._id);
      logger.info({ id: al._id }, "Alarmas: alarma cerrada");
      // clientesMin se sigue escribiendo hasta que la alarma se cierra, después de que el motor armó la vista del evento cerrado.
      try {
        await refrescarVistas({ ids: [al._id], clientesPorMac: null });
      } catch (err) {
        logger.error({ err, id: al._id }, "Alarmas: no se pudo refrescar la vista");
      }
    }
  }

  async function correr(desdeTs) {
    const ahora = reloj();
    await crearYReabrir(ahora, Number.isFinite(desdeTs) ? desdeTs : ahora - buscarDesdeMs);
    if (parando) return;
    const trabajo = await preparar();
    try {
      await repartirRondas(trabajo, ahora);
    } catch (err) {
      // Sin rondas (directorio ilegible) igual se guarda la parte del AP; ninguna se cierra en este tick.
      for (const t of trabajo) t.falla = true;
      estados.clear();
      logger.error({ err }, "Alarmas: no se pudieron listar las rondas");
    }
    for (const t of trabajo) {
      if (parando) return;
      try {
        await guardarAp(t, ahora);
      } catch (err) {
        logger.error({ err, id: t.al._id }, "Alarmas: no se pudo guardar la parte del AP");
      }
    }
  }

  function tick({ desdeTs } = {}) {
    if (enCurso) return Promise.resolve();
    enCurso = correr(desdeTs)
      .catch((err) => logger.error({ err }, "Alarmas: falló el armado; se reintenta en el próximo tick"))
      .finally(() => { enCurso = null; });
    return enCurso;
  }

  function programar() {
    temporizador = setTimeout(async () => {
      await tick();
      if (!parando) programar();
    }, cadaMs);
    temporizador.unref?.();
  }

  function iniciar() {
    if (temporizador) return;
    parando = false;
    programar();
  }

  async function detener() {
    parando = true;
    clearTimeout(temporizador);
    temporizador = null;
    await enCurso;
  }

  return { iniciar, detener, tick };
}
