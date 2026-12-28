// Aplica a la base los cambios del detector para un AP: abre, reabre, reclasifica y cierra.
// También calcula las bandas (fuera de la ronda) y la confirmación con la primera métrica posterior.
import { VENTANA_CAMBIOS_MS, armarEvidencia, calcularBandas, confirmarAlVolver, valoresConBandas } from "../comparador/evidencia.js";
import { dnTimeMs } from "../comparador/detector.js";
import { VENTANA_INICIO_MS, clientesAlCerrar } from "./clientesEvento.js";

const CONFIRMA_MS = 900000;
const METRICAS_PREVIAS = 40;

export const idEvento = (mac, inicioTs) => `${mac}|${inicioTs}`;
export const inicioSinRefinar = (id) => Number(id.slice(id.lastIndexOf("|") + 1));

function refinarInicio(inicioTs, transiciones) {
  let inicio = inicioTs;
  for (const t of transiciones) {
    if (t.a !== false) continue;
    const dn = dnTimeMs(t.dnTime);
    if (dn !== null && dn >= inicioTs - VENTANA_INICIO_MS && dn < inicio) inicio = dn;
  }
  return inicio;
}

export function crearCambiosEvento({ repos, anillo, logger }) {
  let colaBandas = Promise.resolve(); // de a una, para no cargar la VM si cae toda una red
  const pendientes = new Map(); // id de evento -> { id, mac, finTs, desdeTs }: esperan la primera métrica desde desdeTs

  // Un AP sin contacto se confirma con la primera métrica desde que volvió, aunque sea anterior al cierre: es la que
  // muestra lo que perdió. En las demás clases el AP nunca se fue, y "después" es tras recuperarse.
  const confirmacion = (id, mac, cambio) => ({
    id, mac, finTs: cambio.finTs,
    desdeTs: cambio.clase === "ap_sin_contacto" ? cambio.vueltaTs ?? cambio.enLineaDesde ?? cambio.finTs : cambio.finTs,
  });

  function lanzarBandas(id, mac, inicioEpisodio, evidencia) {
    colaBandas = colaBandas.then(async () => {
      try {
        const bandas = calcularBandas(await repos.leerMetricasFranja(mac, inicioEpisodio));
        await repos.guardarBandas(id, inicioEpisodio, valoresConBandas(evidencia, bandas));
      } catch (err) {
        logger.warn({ err, id }, "Motor: no se pudieron calcular las bandas; queda sin_referencia");
      }
    });
  }

  // lstUpd igual al inicio cuenta como previa: cnMaestro marca la caída con el mismo instante y deja ahí los últimos valores.
  async function evidenciaDe(mac, inicioTs, transiciones, identidad) {
    const metricas = await repos.leerUltimasMetricas(mac, METRICAS_PREVIAS);
    const primeraCaida = new Map();
    for (const t of transiciones) if (t.a === false && !primeraCaida.has(t.smMac)) primeraCaida.set(t.smMac, t);
    const smAfectados = [...primeraCaida.values()].map((t) => ({
      mac: t.smMac,
      ultimas: anillo.ultimas(t.smMac).reverse(),
      dnTime: t.dnTime ?? null,
      motivoCaida: t.motivo ?? null,
    }));
    return armarEvidencia({
      inicioTs, metricasPrevias: metricas.filter((m) => m.lstUpd <= inicioTs), bandas: {}, identidad, smAfectados,
    });
  }

  async function abrir(ap, cambio, ts) {
    const id = idEvento(ap.mac, cambio.inicioTs);
    if (await repos.leerResumenEvento(id)) return { tipo: "abre", id, efectivo: false };
    const [transiciones, identidad] = await Promise.all([
      repos.leerTransicionesAp(ap.mac, cambio.inicioTs - VENTANA_INICIO_MS, ts),
      repos.leerIdentidad(ap.mac),
    ]);
    const inicioTs = Math.min(refinarInicio(cambio.inicioTs, transiciones), cambio.inicioReal ?? Infinity);
    const incierto = cambio.inicioIncierto === true ? { inicioIncierto: true } : {};
    const evidencia = await evidenciaDe(ap.mac, inicioTs, transiciones, identidad);
    if (incierto.inicioIncierto) evidencia.parcial = true; // los clientes que cayeron antes de verlo no dejaron transición
    const creado = await repos.crearEvento({
      _id: id, mac: ap.mac, torre: ap.torre ?? identidad?.torre ?? null,
      ...(identidad?.nombre ? { nombreAp: identidad.nombre } : {}),
      clase: cambio.clase, estado: "abierto", inicioTs, referencia: cambio.referencia ?? null, ...incierto,
      // El TTL cuenta desde que se lo vio: un dnTime muy viejo no debe borrar el evento antes de tiempo.
      repeticiones: 1, sinContactoProlongado: false, fecha: new Date(cambio.inicioTs),
      episodios: [{ inicioTs, finTs: null, clase: cambio.clase, evidencia, ...incierto }],
    });
    if (creado) lanzarBandas(id, ap.mac, inicioTs, evidencia);
    return { tipo: "abre", id, efectivo: creado };
  }

  async function reabrir(ap, cambio, ts) {
    const id = idEvento(ap.mac, cambio.inicioTs);
    const doc = await repos.leerResumenEvento(id);
    if (!doc) return abrir(ap, cambio, ts); // el evento se perdió: se crea, con ese mismo id
    if (doc.episodios.some((e) => e.inicioTs === ts)) return { tipo: "reabre", id, efectivo: false };
    const [transiciones, identidad] = await Promise.all([
      repos.leerTransicionesAp(ap.mac, ts - VENTANA_INICIO_MS, ts),
      repos.leerIdentidad(ap.mac),
    ]);
    const evidencia = await evidenciaDe(ap.mac, ts, transiciones, identidad);
    const efectivo = await repos.reabrirEvento(id, {
      clase: cambio.clase, referencia: cambio.referencia ?? null,
      episodio: { inicioTs: ts, finTs: null, clase: cambio.clase, evidencia },
    });
    if (efectivo) lanzarBandas(id, ap.mac, ts, evidencia);
    return { tipo: "reabre", id, efectivo, estadoPrevio: doc.estado, avisoReabre: doc.avisoReabre === true, incidenteId: doc.incidenteId };
  }

  async function cerrar(ap, cambio) {
    const id = idEvento(ap.mac, cambio.inicioTs);
    const doc = await repos.leerEventoParaCierre(id);
    // Cierre reproducido: ya estaba escrito, pero la confirmación pendiente pudo perderse con el estado.
    if (doc?.episodios.some((e) => e.finTs === cambio.finTs)) {
      if (doc.confirmada === undefined) pendientes.set(id, confirmacion(id, ap.mac, cambio));
      return { tipo: "cierra", id, efectivo: false };
    }
    const episodio = doc?.episodios.at(-1);
    if (!episodio || episodio.finTs != null) return { tipo: "cierra", id, efectivo: false };
    const { nuevos, vueltas, parcial } = await clientesAlCerrar({ repos, anillo, mac: ap.mac, episodio, finTs: cambio.finTs });
    await repos.agregarClientes(id, episodio.inicioTs, nuevos, parcial);
    const efectivo = await repos.cerrarEvento(id, {
      cierre: cambio.cierre, finTs: cambio.finTs, clientesAlCierre: cambio.clientesAlCierre, vueltas,
    });
    if (efectivo && doc.confirmada !== true) pendientes.set(id, confirmacion(id, ap.mac, cambio));
    return { tipo: "cierra", id, efectivo };
  }

  async function aplicar(ap, cambio, ts) {
    if (cambio.tipo === "abre") return abrir(ap, cambio, ts);
    if (cambio.tipo === "reabre") return reabrir(ap, cambio, ts);
    if (cambio.tipo === "cierra") return cerrar(ap, cambio);
    await repos.reclasificarEvento(idEvento(ap.mac, cambio.inicioTs), cambio.clase, ts);
    return { tipo: "reclasifica", id: idEvento(ap.mac, cambio.inicioTs), efectivo: true };
  }

  // Un reinicio confirmado al volver pudo ser durante el evento (hasta ser el arreglo). Solo acompaña a la caída si ya estaba
  // en la primera métrica tras el inicio. Solo el primer episodio: es el que da el motivo de la alarma.
  async function reinicioAlCaer(mac, doc, episodio) {
    if (episodio !== doc.episodios[0]) return null;
    const antes = episodio.evidencia?.ultimosDiscretos?.rebCnt;
    const m = await repos.leerPrimeraMetricaDesde(mac, episodio.inicioTs);
    const despues = m?.metricas?.rebCnt;
    if (!Number.isFinite(antes) || !(despues > antes) || m.lstUpd - episodio.inicioTs > VENTANA_CAMBIOS_MS) return null;
    return { antes, despues };
  }

  // Solo se consulta la base si la ronda trae un lstUpd posterior a desdeTs. Devuelve si algo cambió y los eventos cuyo
  // motivo cambió (su vista ya está cerrada: hay que rearmarla).
  async function revisarConfirmaciones(aps, ts) {
    let cambio = false;
    const conMotivo = [];
    const porMac = new Map(aps.map((a) => [a.mac, a]));
    for (const p of [...pendientes.values()]) {
      if (ts - p.finTs > CONFIRMA_MS) {
        pendientes.delete(p.id);
        cambio = true;
        continue;
      }
      const lstUpd = porMac.get(p.mac)?.lstUpd;
      const desde = p.desdeTs ?? p.finTs;
      if (!Number.isFinite(lstUpd) || lstUpd <= desde) continue;
      try {
        const metrica = await repos.leerPrimeraMetricaDesde(p.mac, desde);
        if (!metrica) continue;
        const doc = await repos.leerEventoParaConfirmar(p.id);
        const episodio = doc?.episodios.find((e) => e.finTs === p.finTs);
        const { confirmada, motivos } = confirmarAlVolver(episodio?.evidencia, metrica);
        const reinicio = motivos.includes("reinicio") ? await reinicioAlCaer(p.mac, doc, episodio) : null;
        await repos.guardarConfirmacion(p.id, p.finTs, {
          confirmada, motivos, reinicioAlCaer: reinicio,
          posterior: { lstUpd: metrica.lstUpd, nosta: metrica.nosta ?? null, clientesOnline: metrica.clientesOnline ?? null, metricas: metrica.metricas ?? {} },
        });
        pendientes.delete(p.id);
        cambio = true;
        if (reinicio) conMotivo.push(p.id);
      } catch (err) {
        logger.error({ err, id: p.id }, "Motor: no se pudo confirmar el evento");
      }
    }
    return { cambio, conMotivo };
  }

  return {
    aplicar,
    revisarConfirmaciones,
    confirmaciones: () => [...pendientes.values()],
    cargarConfirmaciones(lista) { for (const p of lista ?? []) pendientes.set(p.id, p); },
    esperarBandas: () => colaBandas,
  };
}
