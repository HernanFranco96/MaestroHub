// Motor de eventos: por cada ronda del colector corre el detector y el agrupador, persiste los cambios
// y publica. Un error de una ronda se registra y nunca llega al colector.
import { estadoInicial, evaluar } from "../comparador/detector.js";
import { agrupar, estadoInicialAgrupador } from "../comparador/agrupador.js";
import { clasificarRonda } from "../comparador/salud.js";
import { umbrales as umbralesIniciales } from "../config/umbrales.js";
import loggerPorDefecto from "../config/logger.js";
import { alarmaDeEvento } from "../repos/eventos.js";
import { crearCambiosEvento, idEvento, inicioSinRefinar } from "./cambiosEvento.js";
import { crearCambiosIncidente, incidenteDeEvento } from "./cambiosIncidente.js";

const ESTADO_CADA_MS = 300000;
const PROLONGADO_MS = 86400000;
const ROTULO_DUDA = "Posible falla de cnMaestro o de su enlace";

const resumir = (aps) => ({
  aps: aps.length,
  apsEnLinea: aps.filter((a) => a.enLinea === true).length,
  apsSinContacto: aps.filter((a) => a.enLinea === false).length,
  clientes: aps.reduce((s, a) => s + (a.clientesOnline ?? 0), 0),
});

export function crearMotor({ repos, umbrales = umbralesIniciales, publicar, anillo, logger = loggerPorDefecto }) {
  const eventos = crearCambiosEvento({ repos, anillo, logger });
  const incidentes = crearCambiosIncidente({ repos, logger });

  let detectores = {}; // mac -> EstadoDetector
  let agrupador = estadoInicialAgrupador();
  let dudaTs = null; // ts de la última ronda en duda sobre cnMaestro
  let ultimoEstadoTs = null;
  const ultimaGrilla = new Map(); // mac -> { valor, estado } publicado
  const prolongados = new Set(); // eventos ya marcados

  async function emitir(evento, datos) {
    try {
      await publicar?.(evento, datos);
    } catch (err) {
      logger.error({ err, evento }, "Motor: falló publicar");
    }
  }

  async function guardarEstado(ts, hayCambios) {
    if (!hayCambios && ultimoEstadoTs != null && ts - ultimoEstadoTs < ESTADO_CADA_MS) return;
    try {
      await repos.guardarEstadoMotor({
        ts, detectores, agrupador, confirmaciones: eventos.confirmaciones(), dudaTs,
      });
      ultimoEstadoTs = ts;
    } catch (err) {
      logger.error({ err }, "Motor: no se pudo guardar el estado");
    }
  }

  async function apsConocidos() {
    try {
      return await repos.contarAps();
    } catch (err) {
      logger.warn({ err }, "Motor: no se pudo contar los AP conocidos");
      return Object.keys(detectores).length;
    }
  }

  // Estaba en línea en la última muestra válida; sobrevive al reinicio porque sale del detector.
  const estabaEnLinea = (st) => st != null && st.ultimoTs != null && st.falsas === 0;

  // Sin datos: cada AP recibe una muestra hueco (el detector no cambia con ella, no hace falta evaluarla).
  async function rondaCiega(ronda, aps, replay) {
    const { ts } = ronda;
    try {
      await repos.marcarHuecos(ts, [...new Set([...Object.keys(detectores), ...aps.map((a) => a.mac)])]);
    } catch (err) {
      logger.error({ err }, "Motor: no se pudieron marcar los huecos");
    }
    await guardarEstado(ts, false);
    if (!replay) await emitir("ronda", { ts, hueco: true, ceguera: true, resumen: resumir(aps), deltaGrilla: [] });
  }

  // Corre el detector de cada AP. Si falla una escritura el estado de ese AP no avanza: la ronda siguiente
  // vuelve a detectar el cambio. Devuelve los efectos (para alarmas) y los cambios para el agrupador.
  async function correrDetectores(aps, ts) {
    const efectos = [];
    const paraAgrupar = [];
    for (const ap of aps) {
      try {
        const { estado, cambios } = evaluar(detectores[ap.mac] ?? estadoInicial(), {
          ts, clientes: ap.clientesOnline, offline: ap.clientesOffline, nosta: ap.nosta, enLinea: ap.enLinea, lstUpd: ap.lstUpd, hueco: false,
        }, umbrales);
        const hechos = [];
        for (const cambio of cambios) hechos.push(await eventos.aplicar(ap, cambio, ts));
        detectores[ap.mac] = estado;
        efectos.push(...hechos);
        for (const cambio of cambios) {
          paraAgrupar.push({ mac: ap.mac, torre: ap.torre ?? null, eventoId: idEvento(ap.mac, cambio.inicioTs), cambio });
        }
      } catch (err) {
        logger.error({ err, mac: ap?.mac }, "Motor: no se pudo procesar el AP");
      }
    }
    return { efectos, paraAgrupar };
  }

  // Regla de avisos: abrir, cerrar y a lo sumo un aviso de reapertura. La alarma es del incidente si lo hay.
  async function alarmasDeEfectos(efectos, previo, nuevo) {
    const salida = [];
    for (const ef of efectos) {
      if (!ef.efectivo || ef.tipo === "reclasifica") continue;
      try {
        const inc = incidenteDeEvento(nuevo, ef.id) ?? (ef.tipo === "cierra" ? incidenteDeEvento(previo, ef.id) : null);
        if (ef.tipo === "reabre") {
          if (inc) {
            const alarma = await incidentes.recaida(inc.id);
            if (alarma) salida.push(alarma);
            continue;
          }
          if (ef.incidenteId) await repos.quitarIncidente(ef.id); // su incidente ya cerró
          if (ef.avisoReabre || !["cerrado", "reconocido"].includes(ef.estadoPrevio)) continue;
          await repos.marcarAvisoReabre(ef.id);
        } else if (inc) {
          continue;
        }
        salida.push(alarmaDeEvento(await repos.leerEvento(ef.id)));
      } catch (err) {
        logger.error({ err, id: ef.id }, "Motor: no se pudo armar la alarma");
      }
    }
    return salida;
  }

  async function marcarProlongados(ts) {
    for (const [mac, st] of Object.entries(detectores)) {
      const ev = st.evento;
      if (ev?.clase !== "ap_sin_contacto" || ts - ev.inicioTs < PROLONGADO_MS) continue;
      const id = idEvento(mac, ev.inicioTs);
      if (prolongados.has(id)) continue;
      try {
        await repos.marcarProlongado(id);
        prolongados.add(id);
      } catch (err) {
        logger.error({ err, id }, "Motor: no se pudo marcar sin contacto prolongado");
      }
    }
  }

  function deltaGrilla(aps) {
    const delta = [];
    for (const a of aps) {
      const estado = a.enLinea === false ? "sin_contacto"
        : detectores[a.mac]?.evento ? "evento"
        : a.enLinea == null || a.clientesOnline == null ? "sin_datos" : "normal";
      const previo = ultimaGrilla.get(a.mac);
      if (previo?.valor === a.clientesOnline && previo?.estado === estado) continue;
      ultimaGrilla.set(a.mac, { valor: a.clientesOnline, estado });
      delta.push({ mac: a.mac, valor: a.clientesOnline, estado });
    }
    return delta;
  }

  async function ejecutarRonda(ronda, { replay }) {
    const { ts, error, hueco } = ronda;
    const aps = ronda.aps ?? [];
    const conocidos = await apsConocidos();
    const sinContactoNuevos = aps.filter((a) => a.enLinea === false && estabaEnLinea(detectores[a.mac])).length;
    const salud = clasificarRonda({
      error: error || hueco, apsRecibidos: aps.length, apsConocidos: conocidos, sinContactoNuevos,
    }, umbrales);
    if (salud === "ceguera") return rondaCiega(ronda, aps, replay);

    // Los eventos de contacto abren recién en la 2.ª muestra false, cuando ya no son "nuevos":
    // la duda sigue vigente durante la ventana del incidente.
    if (salud === "duda_cnmaestro") dudaTs = ts;
    else if (dudaTs != null && ts - dudaTs > umbrales.incidenteVentanaMs) dudaTs = null;

    const { efectos, paraAgrupar } = await correrDetectores(aps, ts);

    const previo = agrupador;
    const { estado: nuevo, cambios } = agrupar(previo, paraAgrupar, ts, conocidos || aps.length, umbrales, dudaTs != null ? { rotulo: ROTULO_DUDA } : {});
    agrupador = nuevo;
    const alarmasIncidente = await incidentes.aplicar(cambios, ts, previo, nuevo);
    const alarmas = [...alarmasIncidente, ...(await alarmasDeEfectos(efectos, previo, nuevo))];

    await marcarProlongados(ts);
    const confirmo = await eventos.revisarConfirmaciones(aps, ts);
    await guardarEstado(ts, paraAgrupar.length > 0 || cambios.length > 0 || confirmo);

    for (const a of alarmas) await emitir("alarma", a);
    if (!replay) await emitir("ronda", { ts, hueco: false, ceguera: false, resumen: resumir(aps), deltaGrilla: deltaGrilla(aps) });
    return undefined;
  }

  async function procesarRonda(ronda) {
    try {
      await ejecutarRonda(ronda, { replay: false });
    } catch (err) {
      logger.error({ err, ts: ronda?.ts }, "Motor: error en la ronda");
    }
  }

  // Sin estado guardado: se conservan los abiertos de la base. El detector de ese AP arranca vacío salvo por
  // su evento, así que cierra con el 90 % de la referencia guardada, sin duplicar. Los incidentes siguen.
  async function arrancarSinEstado() {
    for (const ev of await repos.leerEventosAbiertos()) {
      agrupador.abiertos.push(ev._id);
      if (detectores[ev.mac]) continue; // el más reciente de ese AP
      detectores[ev.mac] = {
        ...estadoInicial(),
        evento: { clase: ev.clase, inicioTs: inicioSinRefinar(ev._id), referencia: ev.referencia ?? null, recup: 0, enLineaDesde: null },
      };
    }
    for (const inc of await repos.leerIncidentesAbiertos()) {
      const estado = { id: inc._id, clave: inc.clave, eventoIds: inc.eventoIds, ultimoCierreTs: null, aperturaTs: inc.inicioTs, ...(inc.rotulo ? { rotulo: inc.rotulo } : {}) };
      if (inc.alcance === "red") agrupador.red = estado;
      else agrupador.torres[String(inc.clave)] = estado;
    }
  }

  // Muestras de estado_ap posteriores al estado guardado, como rondas. Las huecas no cuentan.
  async function rondasPosteriores(desdeTs) {
    const porMac = await repos.leerEstadosDesde(desdeTs);
    if (porMac.size === 0) return [];
    const torres = new Map((await repos.leerIdentidades()).map((i) => [i._id, i.torre ?? null]));
    const porTs = new Map();
    for (const [mac, lista] of porMac) {
      for (const m of lista) {
        if (m.ts <= desdeTs || m.hueco === true) continue;
        if (!porTs.has(m.ts)) porTs.set(m.ts, []);
        porTs.get(m.ts).push({
          mac, torre: torres.get(mac) ?? null, enLinea: m.enLinea, clientesOnline: m.clientes, clientesOffline: m.offline, nosta: m.nosta, lstUpd: m.lstUpd,
        });
      }
    }
    return [...porTs.keys()].sort((a, b) => a - b).map((ts) => ({ ts, hueco: false, error: null, aps: porTs.get(ts) }));
  }

  async function reconstruir() {
    try {
      const guardado = await repos.leerEstadoMotor();
      if (!guardado) {
        await arrancarSinEstado();
        return;
      }
      detectores = guardado.detectores ?? {};
      agrupador = guardado.agrupador;
      dudaTs = guardado.dudaTs ?? null;
      ultimoEstadoTs = guardado.ts;
      eventos.cargarConfirmaciones(guardado.confirmaciones);
      for (const r of await rondasPosteriores(guardado.ts)) await ejecutarRonda(r, { replay: true });
    } catch (err) {
      logger.error({ err }, "Motor: error al reconstruir; se sigue con lo que haya");
    }
  }

  return { reconstruir, procesarRonda, esperarTareas: () => eventos.esperarBandas() };
}
