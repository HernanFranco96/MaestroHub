// Reporte de coincidencias y su CSV. Solo lectura. El cálculo es caro (control de hasta 200 pares), así que se
// guarda 10 minutos por rango, las pedidas simultáneas de la misma clave comparten una sola promesa y solo se
// calcula un reporte a la vez: otra clave recibe 503 `calculo_en_curso` en lugar de sumar carga a Mongo.
import { Router } from "express";
import { ErrorHttp, crearManejar, entero, leerListaNegra, leerQuery, malPedido, sinListaNegra, texto } from "./comun.js";
import { celdaCsv } from "./eventos.js";
import { MAX_EVENTOS_REPORTE } from "../repos/lecturas.js";
import { NOTAS, armarReporte, elegirPares, generarControl, MIN_CONTROLES, PRESUPUESTO_CONTROL_MS } from "../reportes/coincidencias.js";
import loggerPorDefecto from "../config/logger.js";

const DIA_MS = 86400000;
const MAX_RANGO_MS = 90 * DIA_MS;
const POR_DEFECTO_MS = 30 * DIA_MS;
const CACHE_MS = 600000;
const MAX_CACHE = 50;
const REDONDEO_MS = 600000; // sin `hasta`, el rango se ancla a bloques de 10 minutos para que el caché sirva
const MAX_FILAS_CSV = 5000;

const COLUMNAS = ["seccion", "clave", "detalle", "eventos", "n", "total", "pct", "p", "normalN", "normalTotal", "normalPct", "distingue", "pocosCasos"];
const iso = (ts) => new Date(ts).toISOString();

// Secciones como filas: una sola tabla, con una columna `seccion`. Primero el contexto, para que el archivo se lea solo.
export function filasCsv(r) {
  const f = (seccion, clave, o = {}) => ({ seccion, clave, ...o });
  const lista = (seccion, items) => items.map((i) => f(seccion, i.clave, { eventos: i.eventos }));
  return [
    f("contexto", "aviso", { detalle: "Coincidencia no significa causa." }),
    f("contexto", "rango", { detalle: `${iso(r.desde)} a ${iso(r.hasta)}${r.torre ? ` torre ${r.torre}` : ""}` }),
    f("contexto", "periodos_normales", { detalle: NOTAS.normales }),
    f("contexto", "conteos", { detalle: NOTAS.conteos }),
    f("contexto", "no_comparadas", { detalle: NOTAS.circulares }),
    f("contexto", "pedidos", { eventos: r.control.pedidos }),
    f("contexto", "usados", { eventos: r.control.n }),
    f("contexto", "fallidos", { eventos: r.control.fallidos }),
    f("contexto", "descartados", { eventos: r.control.descartados }),
    f("contexto", "truncado", { detalle: r.truncado ? "si" : "no" }),
    f("resumen", "casos", { eventos: r.casos }),
    f("resumen", "eventos", { eventos: r.eventos }),
    f("resumen", "episodios", { eventos: r.episodios }),
    ...lista("porTorre", r.porTorre),
    ...lista("porModelo", r.porModelo),
    ...lista("porFirmware", r.porFirmware),
    ...lista("porFrecuencia", r.porFrecuencia),
    ...r.porHora.map((h) => f("porHora", h.hora, { eventos: h.eventos })),
    ...r.apsMasAfectados.map((a) => f("apsMasAfectados", a.mac, { detalle: a.nombre, eventos: a.eventos })),
    ...r.condiciones.map((c) => f("condiciones", c.condicion, {
      n: c.enEventos.n, total: c.enEventos.total, pct: c.enEventos.pct, p: c.p,
      normalN: c.enNormal.n, normalTotal: c.enNormal.total, normalPct: c.enNormal.pct,
      distingue: c.distingue, pocosCasos: c.pocosCasos,
    })),
  ];
}

export function armarCsvReporte(filas) {
  const lineas = [COLUMNAS.join(","), ...filas.map((fila) => COLUMNAS.map((c) => celdaCsv(fila[c])).join(","))];
  return `\uFEFF${lineas.join("\r\n")}\r\n`;
}

export function crearRutaReportes({ repos, leerConfig, ahora = () => Date.now(), reloj = () => performance.now(), logger = loggerPorDefecto }) {
  const router = Router();
  const manejar = crearManejar(logger);
  const cache = new Map(); // clave → { t, promesa }
  let calculando = false;

  // `extra`: parámetro propio de cada ruta (torre en coincidencias, red en el resumen); el rango se valida igual.
  function leerParametros(req, extra = "torre") {
    const q = leerQuery(req, ["desde", "hasta", extra]);
    const hasta = q.hasta === undefined ? Math.floor(ahora() / REDONDEO_MS) * REDONDEO_MS : entero(q.hasta);
    const desde = q.desde === undefined ? hasta - POR_DEFECTO_MS : entero(q.desde);
    if (desde >= hasta) throw malPedido("rango_invalido");
    if (hasta - desde > MAX_RANGO_MS) throw malPedido("rango_excesivo");
    const valor = q[extra] === undefined ? null : texto(q[extra]);
    return { desde, hasta, [extra]: valor };
  }

  // Los eventos de los AP en lista negra no entran: no cuentan en ningún número ni se eligen para el control.
  async function calcular({ desde, hasta, torre, listaNegra }) {
    const inicio = reloj(); // el presupuesto de 20 s cuenta desde acá, lecturas incluidas
    const filtro = sinListaNegra({ inicioTs: { $gte: desde, $lte: hasta }, ...(torre !== null ? { torre } : {}) }, listaNegra);
    const [eventos, vecinos, identidadesLista] = await Promise.all([
      repos.leerEventosReporte(filtro), repos.leerEventosVecinos({ desde, hasta, torre }), repos.leerIdentidades(),
    ]);
    const truncado = eventos.length > MAX_EVENTOS_REPORTE;
    const usados = eventos.slice(0, MAX_EVENTOS_REPORTE);
    const identidades = new Map(identidadesLista.map((a) => [a._id, a]));
    const pares = elegirPares({ eventos: usados, vecinos, desde, hasta, torre, tope: Math.min(hasta, ahora()) });
    const { controles, consultados, fallidos, descartados } = await generarControl({
      pares, identidades, repos, reloj, inicio, presupuestoMs: PRESUPUESTO_CONTROL_MS, logger,
    });
    const reporte = armarReporte({ eventos: usados, identidades, controles });
    // Con pocos períodos normales ninguna condición es concluyente, aunque cada una tenga su propio conteo.
    if (controles.length < MIN_CONTROLES) for (const c of reporte.condiciones) { c.pocosCasos = true; c.distingue = false; }
    return {
      desde, hasta, torre, ...reporte, notas: NOTAS,
      control: { n: controles.length, pedidos: pares.length, consultados, fallidos, descartados, minimo: MIN_CONTROLES },
      truncado,
    };
  }

  // La lista negra va en la clave: cambiarla en Ajustes se ve en la pedida siguiente, sin esperar a que venza el caché.
  function obtener(params) {
    const clave = `${params.desde}|${params.hasta}|${params.torre ?? ""}|${[...params.listaNegra].sort().join(",")}`;
    const t = ahora();
    const previo = cache.get(clave);
    if (previo && t - previo.t < CACHE_MS) return previo.promesa;
    if (calculando) throw new ErrorHttp(503, "calculo_en_curso");
    calculando = true;
    const promesa = calcular(params);
    cache.set(clave, { t, promesa });
    // Un fallo no se guarda: la próxima pedida reintenta.
    promesa.then(() => { calculando = false; }, () => {
      calculando = false;
      if (cache.get(clave)?.promesa === promesa) cache.delete(clave);
    });
    while (cache.size > MAX_CACHE) cache.delete(cache.keys().next().value);
    return promesa;
  }

  const parametros = async (req) => ({ ...leerParametros(req), listaNegra: await leerListaNegra(leerConfig) });

  router.get("/reportes/coincidencias", manejar(async (req, res) => {
    res.json(await obtener(await parametros(req)));
  }));

  router.get("/reportes/coincidencias.csv", manejar(async (req, res) => {
    const filas = filasCsv(await obtener(await parametros(req)));
    res.set("Content-Type", "text/csv; charset=utf-8");
    res.set("Content-Disposition", 'attachment; filename="coincidencias.csv"');
    if (filas.length > MAX_FILAS_CSV) res.set("X-Truncado", "true");
    res.send(armarCsvReporte(filas.slice(0, MAX_FILAS_CSV)));
  }));

  // Resumen del período para el NOC: agrega `alarmas_vista` (barato), sin caché: la lista negra y las alarmas nuevas se ven al instante.
  router.get("/reportes/resumen", manejar(async (req, res) => {
    const { desde, hasta, red } = leerParametros(req, "red");
    const excluidos = new Set((await leerListaNegra(leerConfig)).map((m) => m.toUpperCase()));
    res.json(await repos.resumenPeriodo({ desde, hasta, red, excluidos }));
  }));

  return router;
}
