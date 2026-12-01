// Eventos e incidentes: lectura, CSV y acciones del operador (reconocer, cerrar).
// Va detrás de exigirSesion (app.js); las acciones vuelven a exigir req.usuario por si el router se monta sin ella.
import express, { Router } from "express";
import {
  CLASES, ESTADOS, ID_EVENTO_RE, ID_INCIDENTE_RE, MAC_RE, ErrorHttp, conId, crearManejar, enListaNegra, entero, enLista, erroresCuerpo, leerListaNegra, leerQuery,
  malPedido, marcaListaNegra, sinListaNegra, texto, validarParam,
} from "./comun.js";
import { filtroEventos, MAX_CAIDAS_SM, MAX_CSV } from "../repos/lecturas.js";
import { VENTANA_INICIO_MS, clientesAlCerrar, clientesAlLeer } from "../motor/clientesEvento.js";
import { asegurarAlarma, leerClasificacion, leerClasificacionReconocer } from "./alarmas.js";
import loggerPorDefecto from "../config/logger.js";

const LIMITE_MAXIMO = 200;
const LIMITE_POR_DEFECTO = 50;
const PAGINA_MAXIMA = 1000;
const FILTROS = ["desde", "hasta", "torre", "clase", "estado", "mac", "incidenteId"];
const TREINTA_DIAS_MS = 30 * 86400000;

const COLUMNAS = [
  ["id", (e) => e._id], ["mac", (e) => e.mac], ["nombreAp", (e) => e.nombreAp], ["torre", (e) => e.torre],
  ["clase", (e) => e.clase], ["estado", (e) => e.estado], ["cierre", (e) => e.cierre],
  ["inicioTs", (e) => e.inicioTs], ["inicioIncierto", (e) => e.inicioIncierto], ["finTs", (e) => e.finTs],
  ["inicio", (e) => iso(e.inicioTs)], ["fin", (e) => iso(e.finTs)],
  ["repeticiones", (e) => e.repeticiones], ["confirmada", (e) => e.confirmada],
  ["incidenteId", (e) => e.incidenteId], ["sinContactoProlongado", (e) => e.sinContactoProlongado],
];

const iso = (ts) => (Number.isFinite(ts) ? new Date(ts).toISOString() : null);

// Una celda que empieza con = + - @ (o tab/retorno) la interpretaría una planilla como fórmula.
export function celdaCsv(valor) {
  if (valor === null || valor === undefined) return "";
  if (typeof valor === "number" || typeof valor === "boolean") return String(valor);
  let s = String(valor);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
}

export function armarCsv(eventos) {
  const filas = [COLUMNAS.map(([n]) => n).join(",")];
  for (const e of eventos) filas.push(COLUMNAS.map(([, f]) => celdaCsv(f(e))).join(","));
  return `﻿${filas.join("\r\n")}\r\n`;
}

function leerFiltros(q) {
  const f = {};
  if (q.desde !== undefined) f.desde = entero(q.desde);
  if (q.hasta !== undefined) f.hasta = entero(q.hasta);
  if (f.desde !== undefined && f.hasta !== undefined && f.desde > f.hasta) throw malPedido();
  if (q.torre !== undefined) f.torre = texto(q.torre);
  if (q.clase !== undefined) f.clase = enLista(q.clase, CLASES);
  if (q.estado !== undefined) f.estado = enLista(q.estado, ESTADOS);
  if (q.mac !== undefined) f.mac = validarParam(q.mac, MAC_RE, "parametro_invalido");
  if (q.incidenteId !== undefined) f.incidenteId = validarParam(q.incidenteId, ID_INCIDENTE_RE, "parametro_invalido");
  return f;
}

// Defensa en profundidad: una acción del operador nunca corre sin el usuario de la sesión.
function conUsuario(req, res, next) {
  if (!req.usuario?.usuario) return res.status(401).json({ error: "sin_sesion" });
  return next();
}

export function crearRutaEventos({ repos, motor, anillo, leerConfig, ahora = () => Date.now(), alCambiar = () => {}, logger = loggerPorDefecto, refrescarVistas = async () => {} }) {
  const router = Router();
  const manejar = crearManejar(logger);

  // La vista de la unidad se rearma tras la acción del operador; si falla solo se registra: la acción ya está hecha.
  async function refrescarVista(id) {
    try {
      await refrescarVistas({ ids: [id], clientesPorMac: null });
    } catch (err) {
      logger.error({ err, id }, "Eventos: no se pudo refrescar la vista de la alarma");
    }
  }

  router.get("/eventos", manejar(async (req, res) => {
    const q = leerQuery(req, [...FILTROS, "page", "limit"]);
    const filtros = leerFiltros(q);
    const page = q.page === undefined ? 1 : entero(q.page, { min: 1, max: PAGINA_MAXIMA });
    const limit = q.limit === undefined ? LIMITE_POR_DEFECTO : Math.min(entero(q.limit, { min: 1 }), LIMITE_MAXIMO);
    const filtro = sinListaNegra(filtroEventos(filtros), await leerListaNegra(leerConfig));
    const filas = await repos.listarEventos(filtro, { skip: (page - 1) * limit, limit });
    res.json({ eventos: filas.slice(0, limit).map(conId), page, limit, hayMas: filas.length > limit });
  }));

  // Antes que /eventos/:id, para que "eventos.csv" no se tome por un id.
  router.get("/eventos.csv", manejar(async (req, res) => {
    const filtros = leerFiltros(leerQuery(req, FILTROS));
    const filas = await repos.listarEventosCsv(sinListaNegra(filtroEventos(filtros), await leerListaNegra(leerConfig)));
    const truncado = filas.length > MAX_CSV;
    res.set("Content-Type", "text/csv; charset=utf-8");
    res.set("Content-Disposition", 'attachment; filename="eventos.csv"');
    if (truncado) res.set("X-Truncado", "true");
    res.send(armarCsv(filas.slice(0, MAX_CSV)));
  }));

  router.get("/eventos/:id", manejar(async (req, res) => {
    leerQuery(req, []);
    const id = validarParam(req.params.id, ID_EVENTO_RE);
    const evento = await repos.leerEvento(id);
    if (!evento) throw new ErrorHttp(404, "evento_no_encontrado");
    try {
      await clientesAlLeer({ repos, evento, ahora: ahora() });
    } catch (err) {
      logger.warn({ err, ruta: "eventos/:id" }, "Eventos: no se pudo recalcular los clientes; se muestra lo guardado");
    }
    res.json({ ...conId(evento), repeticionesPrevias: await repeticionesDeEvento(evento), ...(await marcaListaNegra(leerConfig, evento.mac, logger)) });
  }));

  // Si falla, el evento ya quedó cerrado: esos clientes se ven como "sin dato".
  async function completarClientes(id, mac, finTs) {
    try {
      const episodio = (await repos.leerEventoParaCierre(id))?.episodios?.at(-1);
      if (!episodio?.evidencia) return;
      const { nuevos, vueltas, parcial } = await clientesAlCerrar({ repos, anillo, mac, episodio, finTs });
      await repos.agregarClientes(id, episodio.inicioTs, nuevos, parcial);
      await repos.guardarVueltas(id, episodio.inicioTs, vueltas);
    } catch (err) {
      logger.warn({ err, id }, "Eventos: no se pudo calcular los clientes del cierre");
    }
  }

  // ¿Se repite? Eventos del AP y de su torre en 30 días. Si el conteo falla, el resto de la respuesta sigue.
  async function repeticionesDeEvento(evento) {
    try {
      const desde = ahora() - TREINTA_DIAS_MS;
      const [ap30d, torre30d] = await Promise.all([
        repos.contarEventos(filtroEventos({ mac: evento.mac, desde })),
        evento.torre ? repos.contarEventos(filtroEventos({ torre: evento.torre, desde })) : null,
      ]);
      return { ap30d, torre30d };
    } catch (err) {
      logger.warn({ err, ruta: "eventos/:id" }, "Eventos: no se pudo contar las repeticiones");
      return null;
    }
  }

  router.get("/incidentes/:id", manejar(async (req, res) => {
    leerQuery(req, []);
    const id = validarParam(req.params.id, ID_INCIDENTE_RE);
    const incidente = await repos.leerIncidente(id);
    if (!incidente) throw new ErrorHttp(404, "incidente_no_encontrado");
    // Sus AP en lista negra no se listan ni cuentan en los clientes afectados.
    const negro = enListaNegra(await leerListaNegra(leerConfig));
    const eventos = (await repos.leerEventosIncidente(incidente.eventoIds ?? [])).filter((e) => !negro(e.mac));
    eventos.sort((a, b) => b.inicioTs - a.inicioTs);
    const clientesAfectados = await contarClientes(eventos);
    let repeticionesPrevias = null;
    if (incidente.alcance === "torre" && incidente.clave) {
      try {
        repeticionesPrevias = { torre30d: await repos.contarIncidentesTorre(incidente.clave, ahora() - TREINTA_DIAS_MS) };
      } catch (err) {
        logger.warn({ err, ruta: "incidentes/:id" }, "Incidentes: no se pudo contar las repeticiones");
      }
    }
    const eventoIds = incidente.eventoIds?.filter((x) => !negro(x.slice(0, x.lastIndexOf("|"))));
    res.json({ ...conId(incidente), ...(eventoIds ? { eventoIds } : {}), eventos: eventos.map(conId), repeticionesPrevias, clientesAfectados });
  }));

  // SM caídos por evento, desde transiciones_sm (5 min antes del inicio hasta el fin o ahora), con una sola consulta.
  // Parcial si el evento sigue abierto, no se lo vio empezar o la consulta se cortó. Si falla, null y el resto sigue.
  async function contarClientes(eventos) {
    if (!eventos.length) return { total: 0, parcial: false };
    try {
      const fin = ahora();
      const caidas = await repos.leerCaidasSmDeAps(
        [...new Set(eventos.map((e) => e.mac))], Math.min(...eventos.map((e) => e.inicioTs)) - VENTANA_INICIO_MS, fin,
      );
      const cortada = caidas.length > MAX_CAIDAS_SM;
      let total = 0, parcial = cortada;
      for (const e of eventos) {
        const hasta = e.finTs ?? fin;
        const sms = new Set(caidas.filter((c) => c.apMac === e.mac && c.ts >= e.inicioTs - VENTANA_INICIO_MS && c.ts <= hasta).map((c) => c.smMac));
        e.clientesAfectados = sms.size;
        e.clientesParcial = cortada || e.estado !== "cerrado" || e.inicioIncierto === true;
        total += sms.size;
        parcial ||= e.clientesParcial;
      }
      return { total, parcial };
    } catch (err) {
      logger.warn({ err, ruta: "incidentes/:id" }, "Incidentes: no se pudo contar los clientes");
      return null;
    }
  }

  // Alarmas de estos eventos: se crean si el armador todavía no lo hizo, quedan marcadas como reconocidas (las de `reconocer`)
  // y, si el operador eligió causa, clasificadas. Sin clasificación un fallo solo se registra: el reconocimiento ya está hecho.
  async function alarmasDeReconocer({ reconocer, clasificar, clasificacion, usuario, ts }) {
    try {
      const existen = [];
      for (const id of new Set([...reconocer, ...clasificar])) if (await asegurarAlarma(repos, id, ts)) existen.push(id);
      await repos.marcarAlarmasReconocidas(reconocer.filter((id) => existen.includes(id)), usuario, ts);
      if (clasificacion) for (const id of clasificar.filter((x) => existen.includes(x))) await repos.clasificarAlarma(id, { ...clasificacion, usuario, ts });
    } catch (err) {
      if (clasificacion) throw err;
      logger.warn({ err }, "Eventos: no se pudo marcar el reconocimiento en las alarmas");
    }
  }

  router.post("/eventos/:id/reconocer", conUsuario, express.json({ limit: "10kb" }), manejar(async (req, res) => {
    const id = validarParam(req.params.id, ID_EVENTO_RE);
    const clasificacion = leerClasificacionReconocer(req.body);
    const evento = await repos.leerResumenEvento(id);
    if (!evento) throw new ErrorHttp(404, "evento_no_encontrado");
    if (evento.estado === "cerrado") throw new ErrorHttp(409, "evento_cerrado");
    const usuario = req.usuario.usuario;
    const ts = ahora();
    if (evento.estado === "abierto" && !(await repos.reconocerEventoAbierto(id, usuario, ts))) {
      // Otro lo cambió entre la lectura y la escritura: solo un cierre es un conflicto.
      const actual = await repos.leerResumenEvento(id);
      if (actual?.estado === "cerrado") throw new ErrorHttp(409, "evento_cerrado");
    }
    await alarmasDeReconocer({ reconocer: [id], clasificar: clasificacion ? [id] : [], clasificacion, usuario, ts });
    await refrescarVista(id);
    alCambiar();
    res.json({ id, estado: "reconocido" });
  }));

  router.post("/eventos/:id/cerrar", conUsuario, manejar(async (req, res) => {
    const id = validarParam(req.params.id, ID_EVENTO_RE);
    const evento = await repos.leerResumenEvento(id);
    if (!evento) throw new ErrorHttp(404, "evento_no_encontrado");
    if (evento.estado === "cerrado") throw new ErrorHttp(409, "evento_cerrado");
    const finTs = ahora();
    if (!(await repos.cerrarEventoOperador(id, finTs))) throw new ErrorHttp(409, "evento_cerrado");
    await completarClientes(id, evento.mac, finTs);
    // El detector suelta el evento en la ronda siguiente; el incidente, si lo hay, sigue con sus otros eventos.
    motor?.olvidarEvento(evento.mac, id);
    await refrescarVista(id);
    alCambiar();
    res.json({ id, estado: "cerrado", cierre: "operador", finTs });
  }));

  router.post("/incidentes/:id/reconocer", conUsuario, express.json({ limit: "10kb" }), manejar(async (req, res) => {
    const id = validarParam(req.params.id, ID_INCIDENTE_RE);
    const clasificacion = leerClasificacionReconocer(req.body);
    const incidente = await repos.leerIncidente(id);
    if (!incidente) throw new ErrorHttp(404, "incidente_no_encontrado");
    if (incidente.estado === "cerrado") throw new ErrorHttp(409, "incidente_cerrado");
    const usuario = req.usuario.usuario;
    const ts = ahora();
    const eventoIds = incidente.eventoIds ?? [];
    // Los eventos que siguen en curso (abiertos o ya reconocidos) quedan reconocidos; la causa va a todas las alarmas del incidente.
    const enCurso = (await repos.leerEventosIncidente(eventoIds)).filter((e) => e.estado !== "cerrado").map((e) => e._id);
    if (incidente.estado === "abierto") await repos.reconocerIncidenteAbierto(id);
    await repos.reconocerEventosAbiertos(eventoIds, usuario, ts);
    await alarmasDeReconocer({ reconocer: enCurso, clasificar: clasificacion ? eventoIds : [], clasificacion, usuario, ts });
    await refrescarVista(id);
    alCambiar();
    res.json({ id, estado: "reconocido" });
  }));

  // Misma causa y nota para la alarma de cada evento del incidente que exista; el cuerpo es el de /alarmas/:id/clasificacion.
  router.put("/incidentes/:id/clasificacion", conUsuario, express.json({ limit: "10kb" }), manejar(async (req, res) => {
    const id = validarParam(req.params.id, ID_INCIDENTE_RE);
    const { causa, nota } = leerClasificacion(req.body);
    const incidente = await repos.leerIncidente(id);
    if (!incidente) throw new ErrorHttp(404, "incidente_no_encontrado");
    const usuario = req.usuario.usuario;
    const ts = ahora();
    const guardadas = [];
    for (const eventoId of incidente.eventoIds ?? []) {
      if (!(await asegurarAlarma(repos, eventoId, ts))) continue;
      const g = await repos.clasificarAlarma(eventoId, { causa, nota, usuario, ts });
      if (g) guardadas.push(g);
    }
    await refrescarVista(id);
    alCambiar();
    // Sin la clave `nota` cada alarma conserva la suya: se responde la común, o null si difieren (o no hubo ninguna).
    const notas = new Set(guardadas.map((g) => g.nota));
    res.json({ id, causa, nota: notas.size === 1 ? [...notas][0] : null });
  }));

  router.use(erroresCuerpo); // errores de lectura del cuerpo
  return router;
}
