// Alarmas guardadas: lista, detalle y clasificación (causa y nota del operador). Va detrás de exigirSesion (app.js).
import express, { Router } from "express";
import {
  CLASES, ESTADOS, ID_EVENTO_RE, MAC_RE, ErrorHttp, crearManejar, entero, enLista, erroresCuerpo, leerCuerpo, leerListaNegra, leerQuery, malPedido, marcaListaNegra,
  sinListaNegra, texto, validarParam,
} from "./comun.js";
import { filtroAlarmas } from "../repos/lecturas.js";
import { docAlarmaNueva } from "../alarmas/armador.js";
import { CLAVES_CAUSA, NOTA_MAX } from "../alarmas/causas.js";
import loggerPorDefecto from "../config/logger.js";

const POR_PAGINA = 50;
const PAGINA_MAXIMA = 1000;
const FILTROS = ["desde", "hasta", "red", "torre", "mac", "clase", "causa", "estado", "pagina"];

function leerFiltros(q) {
  const f = {};
  if (q.desde !== undefined) f.desde = entero(q.desde);
  if (q.hasta !== undefined) f.hasta = entero(q.hasta);
  if (f.desde !== undefined && f.hasta !== undefined && f.desde > f.hasta) throw malPedido();
  if (q.red !== undefined) f.red = texto(q.red);
  if (q.torre !== undefined) f.torre = texto(q.torre);
  if (q.mac !== undefined) f.mac = validarParam(q.mac, MAC_RE, "parametro_invalido");
  if (q.clase !== undefined) f.clase = enLista(q.clase, CLASES);
  if (q.causa !== undefined) f.causa = enLista(q.causa, CLAVES_CAUSA);
  if (q.estado !== undefined) f.estado = enLista(q.estado, ESTADOS);
  return f;
}

// { causa, nota } validados. `causa` es una clave de la lista o null (borra la clasificación); `nota`, texto de hasta 500.
export function leerClasificacion(cuerpo, { causaObligatoria = true } = {}) {
  leerCuerpo(cuerpo, { obligatorias: causaObligatoria ? ["causa"] : [], opcionales: causaObligatoria ? ["nota"] : ["causa", "nota"] });
  const { causa = null, nota = null } = cuerpo;
  if (causa !== null && !CLAVES_CAUSA.includes(causa)) throw malPedido("causa_invalida");
  if (nota !== null && (typeof nota !== "string" || nota.length > NOTA_MAX)) throw malPedido("nota_invalida");
  return { causa, nota: nota === "" ? null : nota };
}

// Cuerpo opcional de reconocer: causa y nota son independientes. Sin cuerpo, vacío o sin causa ni nota (`{ causa: null }`):
// null, no se clasifica nada. Se valida antes de tocar nada.
export function leerClasificacionReconocer(cuerpo) {
  if (cuerpo === undefined || (cuerpo && typeof cuerpo === "object" && !Array.isArray(cuerpo) && !Object.keys(cuerpo).length)) return null;
  const c = leerClasificacion(cuerpo, { causaObligatoria: false });
  if (c.causa === null && c.nota === null) return null;
  // Sin la clave `causa` (solo nota) queda undefined: la alarma conserva la que tenga.
  return "causa" in cuerpo ? c : { ...c, causa: undefined };
}

// La alarma del evento existe o se crea ahora con el mismo armado que usa el armador (que completa las series después).
// false si el evento no existe.
export async function asegurarAlarma(repos, id, ahora) {
  if ((await repos.leerEstadoAlarmas([id])).length) return true;
  const evento = await repos.leerEvento(id);
  if (!evento) return false;
  await repos.crearAlarmaSiFalta(docAlarmaNueva(evento, await repos.leerIdentidad(evento.mac), ahora));
  return true;
}

export function crearRutaAlarmas({ repos, leerConfig, ahora = () => Date.now(), logger = loggerPorDefecto, refrescarVistas = async () => {} }) {
  const router = Router();
  const manejar = crearManejar(logger);

  router.get("/alarmas", manejar(async (req, res) => {
    const q = leerQuery(req, FILTROS);
    // Sin las alarmas de los AP en lista negra, también las viejas: ni en la lista ni en el total.
    const filtro = sinListaNegra(filtroAlarmas(leerFiltros(q)), await leerListaNegra(leerConfig));
    const pagina = q.pagina === undefined ? 1 : entero(q.pagina, { min: 1, max: PAGINA_MAXIMA });
    // Si el conteo no responde a tiempo, la lista sale igual y el total queda en null.
    const contar = repos.contarAlarmas(filtro).catch((err) => {
      logger.warn({ err }, "Alarmas: no se pudo contar el total; se devuelve la lista sin total");
      return null;
    });
    const [total, filas] = await Promise.all([contar, repos.listarAlarmas(filtro, { skip: (pagina - 1) * POR_PAGINA, limit: POR_PAGINA })]);
    res.json({
      total,
      filas: filas.slice(0, POR_PAGINA).map((a) => ({
        id: a._id, mac: a.mac, nombre: a.nombre ?? null, torre: a.torre ?? null, red: a.red ?? null, clase: a.clase ?? null,
        inicioTs: a.inicioTs, finTs: a.finTs ?? null, cerrada: a.cerrada === true,
        clientesAntes: a.resumen?.clientesAntes ?? null, clientesMin: a.resumen?.clientesMin ?? null,
        causa: a.clasificacion?.causa ?? null, estado: a.evento?.estado ?? null,
      })),
    });
  }));

  router.get("/alarmas/:id", manejar(async (req, res) => {
    leerQuery(req, []);
    const id = validarParam(req.params.id, ID_EVENTO_RE);
    const alarma = await repos.leerAlarma(id);
    if (!alarma) throw new ErrorHttp(404, "alarma_no_encontrada");
    res.json({ ...alarma, id: alarma._id, ...(await marcaListaNegra(leerConfig, alarma.mac, logger)) });
  }));

  router.put("/alarmas/:id/clasificacion", express.json({ limit: "10kb" }), manejar(async (req, res) => {
    if (!req.usuario?.usuario) throw new ErrorHttp(401, "sin_sesion");
    const id = validarParam(req.params.id, ID_EVENTO_RE);
    const { causa, nota } = leerClasificacion(req.body);
    if (!(await asegurarAlarma(repos, id, ahora()))) throw new ErrorHttp(404, "alarma_no_encontrada");
    await repos.clasificarAlarma(id, { causa, nota, usuario: req.usuario.usuario, ts: ahora() });
    try {
      await refrescarVistas({ ids: [id], clientesPorMac: null });
    } catch (err) {
      logger.error({ err, id }, "Alarmas: no se pudo refrescar la vista tras clasificar");
    }
    res.json({ id, causa, nota });
  }));

  router.use(erroresCuerpo);
  return router;
}
