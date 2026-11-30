// Listado de AP y detalle de un AP por rango: clientes (estado_ap), métricas (metricas_ap) y eventos.
import { Router } from "express";
import {
  MAC_RE, ErrorHttp, conId, crearManejar, enListaNegra, entero, leerListaNegra, leerQuery, malPedido, marcaListaNegra, reducirSeries, validarParam,
} from "./comun.js";
import loggerPorDefecto from "../config/logger.js";

const HORA_MS = 3600000;
const DIA_MS = 86400000;
const MAX_RANGO_MS = 30 * DIA_MS;
const OFFSET_LOCAL_MS = 3 * HORA_MS; // America/Argentina/Buenos_Aires: UTC−3 todo el año, como reportesNoc.js

// Inicio de la ventana de «7 días»: la medianoche local de hace 6 días. Es la de la ficha, Reportes y el pedido a campo
// (rangoPeriodo("7d") del frontend), para que el conteo de la lista y el de la ficha coincidan.
const inicioSemanaLocal = (t) => Math.floor((t - OFFSET_LOCAL_MS) / DIA_MS) * DIA_MS + OFFSET_LOCAL_MS - 6 * DIA_MS;
const MAX_PUNTOS = 1000;
const MAX_SERIES_METRICAS = 60;

const publica = ({ _id, nombre, ip, modelo, firmware, torre, red }) => ({ mac: _id, nombre, ip, modelo, firmware, torre, red });

// Una muestra hueco no tiene valores: nunca se presenta lo que quedó guardado en ella.
export function serieClientes(docs, desde, hasta) {
  const muestras = docs.flatMap((d) => d.m ?? []).filter((m) => m.ts >= desde && m.ts <= hasta).sort((a, b) => a.ts - b.ts);
  const v = (m, campo) => (m.hueco === true || typeof m[campo] !== "number" ? null : m[campo]);
  return {
    ts: muestras.map((m) => m.ts),
    series: {
      valores: muestras.map((m) => v(m, "clientes")),
      offline: muestras.map((m) => v(m, "offline")),
      nosta: muestras.map((m) => v(m, "nosta")),
      enLinea: muestras.map((m) => (m.hueco === true || typeof m.enLinea !== "boolean" ? null : m.enLinea)),
    },
  };
}

// Solo campos numéricos de `metricas`; el nombre de la serie es el de la métrica.
export function serieMetricas(docs) {
  const claves = new Set();
  for (const d of docs) {
    for (const [k, val] of Object.entries(d.metricas ?? {})) {
      if (Number.isFinite(val) && claves.size < MAX_SERIES_METRICAS) claves.add(k);
    }
  }
  const series = Object.fromEntries([...claves].map((k) => [k, docs.map((d) => (Number.isFinite(d.metricas?.[k]) ? d.metricas[k] : null))]));
  return { ts: docs.map((d) => d.lstUpd), series };
}

export function crearRutaAps({ repos, leerConfig, ahora = () => Date.now(), logger = loggerPorDefecto }) {
  const router = Router();
  const manejar = crearManejar(logger);

  router.get("/aps", manejar(async (req, res) => {
    leerQuery(req, []);
    const t = ahora();
    const [identidades, listaNegra, ultimos, activas, conteo] = await Promise.all([
      repos.leerIdentidades(), leerListaNegra(leerConfig), repos.leerUltimosEstados(t),
      repos.macsConAlarmaActiva(), repos.contarAlarmasPorMac({ desde: inicioSemanaLocal(t) }),
    ]);
    const negro = enListaNegra(listaNegra);
    const lista = identidades.filter((a) => !negro(a._id)).map((a) => {
      const clave = String(a._id).toUpperCase();
      // Una muestra de más de una hora no cuenta (RF 3): sin muestra reciente, sin datos.
      const previa = ultimos.get(clave);
      const u = previa && previa.ts >= t - HORA_MS ? previa : null;
      const alarmaActiva = activas.has(clave);
      // Alarma > sin contacto > en línea > sin datos (sin muestra reciente nunca se presenta como en línea).
      const estado = alarmaActiva ? "alarma" : !u ? "sin_datos" : u.enLinea === false ? "sin_contacto" : u.enLinea === true ? "en_linea" : "sin_datos";
      const clientes = u?.enLinea === true ? u.clientes : null;
      return { ...publica(a), estado, clientes, alarmas7d: conteo.get(clave) ?? 0, alarmaActiva };
    });
    lista.sort((a, b) => (a.nombre ?? a.mac).localeCompare(b.nombre ?? b.mac, "es"));
    res.json(lista);
  }));

  router.get("/ap/:mac", manejar(async (req, res) => {
    const mac = validarParam(req.params.mac, MAC_RE, "mac_invalida");
    const q = leerQuery(req, ["desde", "hasta"]);
    const hasta = q.hasta === undefined ? ahora() : entero(q.hasta);
    const desde = q.desde === undefined ? hasta - DIA_MS : entero(q.desde);
    if (desde >= hasta) throw malPedido("rango_invalido");
    if (hasta - desde > MAX_RANGO_MS) throw malPedido("rango_excesivo");

    // Un AP que aparece en las rondas antes de que llegue su identidad (o que la identidad no trae) se muestra con su MAC.
    // Un AP en lista negra se sigue viendo por enlace (así se lo puede sacar), con la marca.
    const [identidad, estados, metricas, eventos, marca] = await Promise.all([
      repos.leerIdentidad(mac),
      repos.leerEstadosDeAp(mac, desde, hasta),
      repos.leerMetricasDeAp(mac, desde, hasta),
      repos.leerEventosDeAp(mac, desde, hasta),
      marcaListaNegra(leerConfig, mac, logger),
    ]);
    if (!identidad && !estados.length && !metricas.length && !eventos.length) throw new ErrorHttp(404, "ap_no_encontrado");

    // Clientes: se conserva el mínimo de cada cubeta. Las demás series, el promedio.
    const c = serieClientes(estados, desde, hasta);
    // Última muestra real, antes de reducir: la cubeta reducida no sirve para saber el estado actual.
    const n = c.ts.length;
    const ultimo = n ? { ts: c.ts[n - 1], enLinea: c.series.enLinea[n - 1], clientes: c.series.valores[n - 1] } : null;
    const cr = reducirSeries(c.ts, c.series, { valores: "min", enLinea: "min" }, MAX_PUNTOS);
    const m = serieMetricas(metricas);
    const mr = reducirSeries(m.ts, m.series, {}, MAX_PUNTOS);

    res.json({
      identidad: identidad ? publica(identidad) : { mac, nombre: null, ip: null, modelo: null, firmware: null, torre: null, red: null },
      ultimo,
      clientes: { ts: cr.ts, ...cr.series },
      metricas: { ts: mr.ts, series: mr.series },
      eventos: eventos.map(conId),
      rango: { desde, hasta },
      reducido: cr.reducido || mr.reducido,
      ...marca,
    });
  }));

  return router;
}
