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
export const ROTULO_DUDA = "Posible falla de cnMaestro o de su enlace";
// Un refresco de vistas más lento que esto se registra (para medirlo en producción).
const REFRESCO_VISTAS_LENTO_MS = 2000;
const ARRANQUE_INTENTOS = 5;
const RONDA_MS = 30000;

// aps = AP conocidos (como /api/ahora), no los que llegaron en esta ronda. Quien llama ya sacó a los de la lista negra
// de las dos cosas: no cuentan en ningún total.
const resumir = (aps, conocidos = 0) => ({
  aps: Math.max(conocidos, aps.length),
  apsEnLinea: aps.filter((a) => a.enLinea === true).length,
  apsSinContacto: aps.filter((a) => a.enLinea === false).length,
  clientes: aps.reduce((s, a) => s + (a.clientesOnline ?? 0), 0),
});

// El colector escribe el error como "tipo: mensaje"; la interfaz solo necesita el tipo.
const tipoDeError = (error) => {
  const m = typeof error === "string" ? /^([a-z_]+):/.exec(error) : null;
  return m ? { tipo: m[1] } : null;
};

export function crearMotor({
  repos, umbrales = umbralesIniciales, leerConfig, publicar, anillo, logger = loggerPorDefecto, esperaReintentoMs = 2000, refrescarVistas = async () => {},
  medirMs = () => performance.now(),
}) {
  // Configuración vigente: umbrales, umbrales por modelo y lista negra (`excluidos`). Se relee al comienzo de cada ronda;
  // si la lectura falla o devuelve algo inservible se sigue con la última buena.
  let cfg = { umbrales, porModelo: {}, excluidos: [] };
  let excluidos = new Set();
  // Las MAC guardadas van en mayúsculas; las del colector llegan como las informa cnMaestro.
  const esExcluido = (mac) => typeof mac === "string" && excluidos.has(mac.toUpperCase());
  const eventos = crearCambiosEvento({ repos, anillo, logger });
  const incidentes = crearCambiosIncidente({ repos, logger });

  let detectores = {}; // mac -> EstadoDetector
  let agrupador = estadoInicialAgrupador();
  let dudaTs = null; // ts de la última ronda en duda sobre cnMaestro
  let ultimoEstadoTs = null;
  let rachas = {}; // mac -> ts de la primera muestra de la racha sin contacto actual
  let enCurso = false; // una sola ronda a la vez: el estado nunca se guarda con detectores a medio avanzar
  const ultimaGrilla = new Map(); // mac -> { valor, estado } publicado
  const prolongados = new Set(); // eventos ya marcados
  const alarmasApVivas = new Set(); // ids de eventos con alarma de AP publicada y sin retirar (solo en memoria)
  const vistasPendientes = new Set(); // ids cuya vista falta rearmar: se vacía recién cuando el refresco anduvo
  const aOlvidar = new Map(); // mac -> id del evento que el operador cerró; se aplica al comienzo de la ronda siguiente

  async function cargarConfig() {
    if (!leerConfig) return;
    try {
      const c = await leerConfig();
      if (c?.umbrales && typeof c.umbrales === "object" && Array.isArray(c.excluidos)) {
        cfg = { umbrales: c.umbrales, porModelo: c.porModelo ?? {}, excluidos: c.excluidos };
        excluidos = new Set(c.excluidos);
      }
    } catch (err) {
      logger.error({ err }, "Motor: no se pudo leer la configuración; se sigue con la última");
    }
  }

  // Umbrales de un AP: los generales, con caidaPct y caidaMin propios si su modelo los define.
  const umbralesDe = (ap) => {
    const propios = typeof ap.modelo === "string" && Object.hasOwn(cfg.porModelo, ap.modelo) ? cfg.porModelo[ap.modelo] : null;
    return propios ? { ...cfg.umbrales, ...propios } : cfg.umbrales;
  };

  async function emitir(evento, datos) {
    try {
      await publicar?.(evento, datos);
    } catch (err) {
      logger.error({ err, evento }, "Motor: falló publicar");
    }
  }

  // Un evento que ya tenía alarma de AP y pasa a un incidente: el navegador la quita, la alarma del incidente la reemplaza.
  async function retirarAlarmasDeAp(cambios) {
    for (const c of cambios) {
      if (c.tipo !== "abre" && c.tipo !== "suma") continue;
      for (const id of c.eventoIds ?? []) {
        if (!alarmasApVivas.delete(id)) continue;
        const corte = id.lastIndexOf("|");
        await emitir("alarma", {
          id, alcance: "ap", clave: id.slice(0, corte), estado: "cerrado", inicioTs: Number(id.slice(corte + 1)),
          cantidadAps: 1, retirada: true,
        });
      }
    }
  }

  async function emitirAlarma(a) {
    if (a.alcance === "ap") {
      if (a.estado === "cerrado") alarmasApVivas.delete(a.id);
      else alarmasApVivas.add(a.id);
    }
    await emitir("alarma", a);
  }

  async function guardarEstado(ts, hayCambios) {
    if (!hayCambios && ultimoEstadoTs != null && ts - ultimoEstadoTs < ESTADO_CADA_MS) return;
    try {
      await repos.guardarEstadoMotor({
        ts, detectores, agrupador, confirmaciones: eventos.confirmaciones(), dudaTs, rachas,
      });
      ultimoEstadoTs = ts;
    } catch (err) {
      logger.error({ err }, "Motor: no se pudo guardar el estado");
    }
  }

  // { todos, medibles }: `todos` mide la salud del feed (clasificarRonda); `medibles` deja afuera a la lista negra y es el
  // que va a los totales y al porcentaje de red del agrupador.
  async function apsConocidos() {
    try {
      const todos = await repos.contarAps();
      const enLista = excluidos.size && repos.contarApsEn ? await repos.contarApsEn([...excluidos]) : 0;
      return { todos, medibles: Math.max(0, todos - enLista) };
    } catch (err) {
      logger.warn({ err }, "Motor: no se pudo contar los AP conocidos");
      const macs = Object.keys(detectores);
      return { todos: macs.length, medibles: macs.filter((m) => !esExcluido(m)).length };
    }
  }

  // Estaba en línea en la última muestra válida; sobrevive al reinicio porque sale del detector.
  const estabaEnLinea = (st) => st != null && st.ultimoTs != null && st.falsas === 0;

  // Sin datos: cada AP recibe una muestra hueco (el detector no cambia con ella, no hace falta evaluarla).
  async function rondaCiega(ronda, aps, replay, medibles) {
    const { ts } = ronda;
    try {
      await repos.marcarHuecos(ts, [...new Set([...Object.keys(detectores), ...aps.map((a) => a.mac)])]);
    } catch (err) {
      logger.error({ err }, "Motor: no se pudieron marcar los huecos");
    }
    await guardarEstado(ts, false);
    const resumen = resumir(aps.filter((a) => !esExcluido(a.mac)), medibles);
    if (!replay) await emitir("ronda", { ts, hueco: true, ceguera: true, error: tipoDeError(ronda.error), resumen, deltaGrilla: [] });
    return { salud: "ceguera" };
  }

  // El operador cerró un evento: el detector lo suelta sin cerrarlo en la base (ya está cerrado) y el agrupador
  // lo recibe como un cierre, así su incidente puede terminar. Solo si el evento abierto del detector es ese.
  function aplicarOlvidos(aps, ts) {
    const cambios = [];
    for (const [mac, id] of aOlvidar) {
      const st = detectores[mac];
      if (!st?.evento) continue;
      const eventoId = idEvento(mac, st.evento.inicioTs);
      if (id != null && id !== eventoId) continue;
      cambios.push({
        mac, torre: aps.find((a) => a.mac === mac)?.torre ?? null, eventoId,
        cambio: { tipo: "cierra", clase: st.evento.clase, inicioTs: st.evento.inicioTs, finTs: ts, referencia: st.evento.referencia, cierre: "operador" },
      });
      // Si sigue sin contacto: cuenta las falsas (no es una caída nueva) y no abre otro evento hasta verlo en línea.
      // Si estaba en línea, una caída posterior sí es nueva. Va en el estado guardado.
      detectores[mac] = {
        ...estadoInicial(), ultimoTs: st.ultimoTs, ultimoEnLineaTs: st.ultimoEnLineaTs ?? null,
        falsas: st.falsas, primeraFalsaTs: st.primeraFalsaTs, cerradoOperador: st.falsas > 0,
      };
      delete rachas[mac];
      prolongados.delete(eventoId);
    }
    aOlvidar.clear();
    return cambios;
  }

  // Corre el detector de cada AP. Si falla una escritura el estado de ese AP no avanza: la ronda siguiente
  // vuelve a detectar el cambio. Devuelve los efectos (para alarmas) y los cambios para el agrupador.
  async function correrDetectores(aps, ts) {
    const efectos = [];
    const paraAgrupar = [];
    for (const ap of aps) {
      if (esExcluido(ap.mac)) continue;
      try {
        const { estado, cambios } = evaluar(detectores[ap.mac] ?? estadoInicial(), {
          ts, clientes: ap.clientesOnline, enLinea: ap.enLinea, dnTime: ap.dnTime, hueco: false,
        }, umbralesDe(ap));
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

  // Un AP en lista negra no se evalúa: su evento abierto se cierra con cierre "excluido" y el detector vuelve a cero
  // (si se lo saca de la lista empieza limpio). Si la escritura falla el detector no avanza y se reintenta en la ronda siguiente.
  async function cerrarExcluidos(aps, ts) {
    const efectos = [];
    const paraAgrupar = [];
    for (const [mac, st] of Object.entries(detectores)) {
      if (!esExcluido(mac)) continue;
      const ap = aps.find((a) => a.mac === mac) ?? { mac };
      try {
        if (st.evento) {
          const cambio = { tipo: "cierra", clase: st.evento.clase, inicioTs: st.evento.inicioTs, finTs: ts, referencia: st.evento.referencia, cierre: "excluido" };
          efectos.push(await eventos.aplicar(ap, cambio, ts));
          paraAgrupar.push({ mac, torre: ap.torre ?? null, eventoId: idEvento(mac, cambio.inicioTs), cambio });
          prolongados.delete(idEvento(mac, cambio.inicioTs));
        }
        detectores[mac] = { ...estadoInicial(), ultimoTs: st.ultimoTs };
        delete rachas[mac];
      } catch (err) {
        logger.error({ err, mac }, "Motor: no se pudo cerrar el evento del AP excluido");
      }
    }
    return { efectos, paraAgrupar };
  }

  // Regla de avisos: abrir, cerrar y a lo sumo un aviso de reapertura. La alarma es del incidente si lo hay.
  async function alarmasDeEfectos(efectos, previo, nuevo, ts) {
    const salida = [];
    for (const ef of efectos) {
      if (!ef.efectivo || ef.tipo === "reclasifica") continue;
      try {
        const inc = incidenteDeEvento(nuevo, ef.id) ?? (ef.tipo === "cierra" ? incidenteDeEvento(previo, ef.id) : null);
        if (ef.tipo === "reabre") {
          if (inc) {
            const alarma = await incidentes.recaida(inc.id, ts);
            if (alarma) salida.push(alarma);
            continue;
          }
          if (ef.incidenteId) await repos.quitarIncidente(ef.id); // su incidente ya cerró
          if (ef.avisoReabre || !["cerrado", "reconocido"].includes(ef.estadoPrevio)) continue;
          await repos.marcarAvisoReabre(ef.id);
        } else if (inc) {
          continue;
        }
        salida.push(alarmaDeEvento(await repos.leerResumenEvento(ef.id)));
      } catch (err) {
        logger.error({ err, id: ef.id }, "Motor: no se pudo armar la alarma");
      }
    }
    return salida;
  }

  // La racha sale de las muestras y no del inicio del evento: una reapertura conserva el inicio original.
  // Sobrevive a los huecos de recolección porque solo la toca una muestra con enLinea conocido.
  // Devuelve los cambios para el agrupador: un evento prolongado deja de retener su incidente.
  async function revisarProlongados(aps, ts) {
    const paraAgrupar = [];
    const anotar = (mac, torre, id, inicioTs, activo) => paraAgrupar.push({ mac, torre: torre ?? null, eventoId: id, cambio: { tipo: "prolongado", activo, inicioTs } });
    for (const ap of aps) {
      if (ap.enLinea === false && rachas[ap.mac] == null && detectores[ap.mac]?.cerradoOperador !== true) rachas[ap.mac] = ts;
      if (ap.enLinea !== true || rachas[ap.mac] == null) continue;
      try {
        const ev = detectores[ap.mac]?.evento;
        if (ev && ts - rachas[ap.mac] >= PROLONGADO_MS) {
          const id = idEvento(ap.mac, ev.inicioTs);
          await repos.desmarcarProlongado(id);
          prolongados.delete(id);
          anotar(ap.mac, ap.torre, id, ev.inicioTs, false);
        }
        delete rachas[ap.mac];
      } catch (err) {
        logger.error({ err, mac: ap.mac }, "Motor: no se pudo limpiar sin contacto prolongado");
      }
    }
    for (const [mac, desde] of Object.entries(rachas)) {
      const ev = detectores[mac]?.evento;
      if (ev?.clase !== "ap_sin_contacto" || ts - desde < PROLONGADO_MS) continue;
      const id = idEvento(mac, ev.inicioTs);
      if (prolongados.has(id)) continue;
      try {
        await repos.marcarProlongado(id);
        prolongados.add(id);
        anotar(mac, aps.find((a) => a.mac === mac)?.torre, id, ev.inicioTs, true);
      } catch (err) {
        logger.error({ err, id }, "Motor: no se pudo marcar sin contacto prolongado");
      }
    }
    return paraAgrupar;
  }

  // Un AP conocido (publicado antes o con detector) que no llegó en la ronda pasa a sin_datos: si no, el navegador
  // arrastraría su último valor como vigente. Un AP en lista negra no va en el delta; si el navegador ya lo tenía
  // (entró a la lista ahora), va una sola vez { mac, quitar: true } para que lo saque de la grilla.
  function deltaGrilla(aps) {
    const delta = [];
    for (const mac of [...ultimaGrilla.keys()]) {
      if (!esExcluido(mac)) continue;
      ultimaGrilla.delete(mac);
      delta.push({ mac, quitar: true });
    }
    const llegaron = new Set(aps.map((a) => a.mac));
    for (const mac of new Set([...ultimaGrilla.keys(), ...Object.keys(detectores)])) {
      if (esExcluido(mac) || llegaron.has(mac) || ultimaGrilla.get(mac)?.estado === "sin_datos") continue;
      ultimaGrilla.set(mac, { valor: null, estado: "sin_datos" });
      delta.push({ mac, valor: null, estado: "sin_datos" });
    }
    for (const a of aps) {
      if (esExcluido(a.mac)) continue;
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

  // Clientes en línea de la ronda por MAC: sin conexión cuenta 0; un AP sin dato queda afuera (la vista conserva lo anterior).
  async function refrescarVistasDeRonda(evaluables) {
    const ids = [...vistasPendientes];
    try {
      const clientesPorMac = new Map();
      for (const a of evaluables) {
        if (a.enLinea === false) clientesPorMac.set(a.mac, 0);
        else if (typeof a.clientesOnline === "number") clientesPorMac.set(a.mac, a.clientesOnline);
      }
      const t0 = medirMs();
      const vistas = await refrescarVistas({ ids, clientesPorMac });
      for (const id of ids) vistasPendientes.delete(id);
      const ms = Math.round(medirMs() - t0);
      if (ms > REFRESCO_VISTAS_LENTO_MS) logger.warn({ ms, ids: ids.length, vistas }, "Motor: el refresco de vistas tardó más de 2 s");
    } catch (err) {
      logger.error({ err }, "Motor: no se pudieron refrescar las vistas de alarmas");
    }
  }

  async function ejecutarRonda(ronda, { replay }) {
    const { ts, error, hueco } = ronda;
    const aps = ronda.aps ?? [];
    await cargarConfig();
    const { umbrales } = cfg;
    const evaluables = aps.filter((a) => !esExcluido(a.mac));
    const { todos: conocidos, medibles } = await apsConocidos();
    const sinContactoNuevos = evaluables.filter((a) => a.enLinea === false && estabaEnLinea(detectores[a.mac])).length;
    // La salud mide el feed de cnMaestro: apsRecibidos y apsConocidos cuentan todos los AP, también los de la lista negra
    // (siguen llegando en el feed; sacarlos de un lado y no del otro haría parecer una caída del feed, o la taparía).
    const salud = clasificarRonda({
      error: error || hueco, apsRecibidos: aps.length, apsConocidos: conocidos, sinContactoNuevos,
    }, umbrales);
    if (salud === "ceguera") return rondaCiega(ronda, aps, replay, medibles);

    // Los eventos de contacto abren recién tras muestrasSinContacto muestras false, cuando ya no son "nuevos":
    // la duda sigue vigente durante la ventana del incidente, o hasta que abran si tardan más.
    if (salud === "duda_cnmaestro") dudaTs = ts;
    else if (dudaTs != null && ts - dudaTs > Math.max(umbrales.incidenteVentanaMs, umbrales.muestrasSinContacto * RONDA_MS)) dudaTs = null;

    const olvidados = aplicarOlvidos(aps, ts);
    const cerrados = await cerrarExcluidos(aps, ts);
    const { efectos, paraAgrupar } = await correrDetectores(aps, ts);
    efectos.unshift(...cerrados.efectos);
    paraAgrupar.unshift(...olvidados, ...cerrados.paraAgrupar);
    paraAgrupar.push(...(await revisarProlongados(evaluables, ts)));

    const previo = agrupador;
    // El porcentaje de red es sobre los AP fuera de la lista negra.
    const { estado: nuevo, cambios } = agrupar(previo, paraAgrupar, ts, medibles || evaluables.length, umbrales, dudaTs != null ? { rotulo: ROTULO_DUDA } : {});
    agrupador = nuevo;
    const alarmasIncidente = await incidentes.aplicar(cambios, ts, previo, nuevo);
    const alarmas = [...alarmasIncidente, ...(await alarmasDeEfectos(efectos, previo, nuevo, ts))];

    const { cambio: confirmo, conMotivo } = await eventos.revisarConfirmaciones(evaluables, ts);
    await guardarEstado(ts, paraAgrupar.length > 0 || cambios.length > 0 || confirmo);

    await retirarAlarmasDeAp(cambios);
    // Las vistas se rearman antes de emitir: cuando el frontend recarga por el aviso de la alarma ya ve las filas al día.
    // También lo que quedó pendiente: un refresco que falló o una ronda reproducida al arrancar.
    for (const id of [...alarmas.map((a) => a.id), ...conMotivo]) vistasPendientes.add(id);
    if (!replay) await refrescarVistasDeRonda(evaluables);
    for (const a of alarmas) await emitirAlarma(a);
    if (!replay) await emitir("ronda", { ts, hueco: false, ceguera: false, resumen: resumir(evaluables, medibles), deltaGrilla: deltaGrilla(aps) });
    return { salud };
  }

  // Devuelve { salud } para que el colector corrija su registro si la ronda resultó ciega (lista corta); undefined si no corrió.
  async function procesarRonda(ronda) {
    // Un turno salteado no dice nada de la red: es el propio motor o el colector que tardó.
    if (ronda?.salteada === true || enCurso) {
      logger.warn({ ts: ronda?.ts, salteada: ronda?.salteada === true }, "Motor: turno sin procesar, hay una ronda en curso");
      return;
    }
    enCurso = true;
    try {
      return await ejecutarRonda(ronda, { replay: false });
    } catch (err) {
      logger.error({ err, ts: ronda?.ts }, "Motor: error en la ronda");
      return undefined;
    } finally {
      enCurso = false;
    }
  }

  // Sin estado guardado: se conservan los abiertos de la base. El detector de ese AP arranca vacío salvo por
  // su evento, así que cierra con el 90 % de la referencia guardada, sin duplicar. Los incidentes siguen.
  function arrancarSinEstado({ abiertos, incidentesAbiertos }) {
    for (const ev of abiertos) {
      agrupador.abiertos.push(ev._id);
      if (ev.sinContactoProlongado === true) agrupador.prolongados.push(ev._id);
      if (ev.inicioIncierto === true && !ev.incidenteId) agrupador.inciertos.push({ eventoId: ev._id, torre: ev.torre ?? null });
      if (detectores[ev.mac]) continue; // el más reciente de ese AP
      detectores[ev.mac] = {
        ...estadoInicial(),
        evento: { clase: ev.clase, inicioTs: inicioSinRefinar(ev._id), referencia: ev.referencia ?? null, recup: 0, enLineaDesde: null },
      };
    }
    for (const inc of incidentesAbiertos) {
      const estado = { id: inc._id, clave: inc.clave, eventoIds: inc.eventoIds, ultimoCierreTs: null, aperturaTs: inc.inicioTs, ...(inc.rotulo ? { rotulo: inc.rotulo } : {}) };
      if (inc.alcance === "red") agrupador.red = estado;
      else agrupador.torres[String(inc.clave)] = estado;
    }
  }

  // Muestras de estado_ap posteriores al estado guardado, como rondas. Las huecas no cuentan.
  async function rondasPosteriores(desdeTs) {
    const porMac = await repos.leerEstadosDesde(desdeTs);
    if (porMac.size === 0) return [];
    const identidades = new Map((await repos.leerIdentidades()).map((i) => [i._id, i]));
    const porTs = new Map();
    for (const [mac, lista] of porMac) {
      for (const m of lista) {
        if (m.ts <= desdeTs || m.hueco === true) continue;
        if (!porTs.has(m.ts)) porTs.set(m.ts, []);
        porTs.get(m.ts).push({
          mac, torre: identidades.get(mac)?.torre ?? null, modelo: identidades.get(mac)?.modelo, enLinea: m.enLinea, clientesOnline: m.clientes, clientesOffline: m.offline, nosta: m.nosta, lstUpd: m.lstUpd, dnTime: m.dn ?? null,
        });
      }
    }
    return [...porTs.keys()].sort((a, b) => a - b).map((ts) => ({ ts, hueco: false, error: null, aps: porTs.get(ts) }));
  }

  // Todas las lecturas del arranque. Un fallo aquí no es "sin estado": seguir pisaría el estado bueno.
  async function leerArranque() {
    const guardado = await repos.leerEstadoMotor();
    if (!guardado) {
      return { abiertos: await repos.leerEventosAbiertos(), incidentesAbiertos: await repos.leerIncidentesAbiertos() };
    }
    return { guardado, rondas: await rondasPosteriores(guardado.ts) };
  }

  async function leerArranqueConReintentos() {
    for (let intento = 1; ; intento++) {
      try {
        return await leerArranque();
      } catch (err) {
        if (intento >= ARRANQUE_INTENTOS) throw err;
        logger.warn({ err, intento }, "Motor: no se pudo leer el estado al arrancar; se reintenta");
        await new Promise((r) => setTimeout(r, esperaReintentoMs));
      }
    }
  }

  // El proceso pudo morir con el estado ya guardado y la vista sin armar: la primera ronda rearma las de todo lo abierto.
  function pedirVistasAbiertas() {
    const abiertos = [agrupador.red, ...Object.values(agrupador.torres)].filter((i) => i?.id);
    const enIncidente = new Set(abiertos.flatMap((i) => i.eventoIds));
    for (const i of abiertos) vistasPendientes.add(i.id);
    for (const id of agrupador.abiertos) if (!enIncidente.has(id)) vistasPendientes.add(id);
  }

  // Rechaza si no se puede leer: quien llama debe salir con error y dejar que el contenedor reinicie.
  async function reconstruir() {
    const lectura = await leerArranqueConReintentos();
    if (!lectura.guardado) {
      arrancarSinEstado(lectura);
      pedirVistasAbiertas();
      return;
    }
    const { guardado } = lectura;
    detectores = guardado.detectores ?? {};
    agrupador = guardado.agrupador;
    dudaTs = guardado.dudaTs ?? null;
    rachas = guardado.rachas ?? {};
    ultimoEstadoTs = guardado.ts;
    eventos.cargarConfirmaciones(guardado.confirmaciones);
    // Una excepción al reproducir se repetiría en cada reinicio (los datos son los mismos): se registra y se sigue.
    // Solo un fallo de lectura, arriba, hace salir con error.
    for (const r of lectura.rondas) {
      try {
        await ejecutarRonda(r, { replay: true });
      } catch (err) {
        logger.error({ err, ts: r.ts }, "Motor: falló reproducir una ronda al arrancar; se sigue con la siguiente");
      }
    }
    pedirVistasAbiertas();
  }

  // Lo llama la ruta de cierre del operador: el detector suelta el evento en la ronda siguiente. `id` evita soltar
  // un evento nuevo del mismo AP.
  function olvidarEvento(mac, id = null) {
    aOlvidar.set(mac, id);
  }

  return { reconstruir, procesarRonda, olvidarEvento, esperarTareas: () => eventos.esperarBandas() };
}
