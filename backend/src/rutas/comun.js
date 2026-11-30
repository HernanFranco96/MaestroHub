// Validación de entradas, errores y reducción de series, compartidos por las rutas de lectura.
import loggerPorDefecto from "../config/logger.js";

export class ErrorHttp extends Error {
  constructor(status, codigo) {
    super(codigo);
    this.status = status;
    this.codigo = codigo;
  }
}
export const malPedido = (codigo = "parametro_invalido") => new ErrorHttp(400, codigo);

export const MAC_RE = /^[0-9A-Fa-f:]{17}$/;
export const ID_EVENTO_RE = /^[0-9A-Fa-f:]{17}\|\d{1,15}$/;
// eslint-disable-next-line no-control-regex
export const ID_INCIDENTE_RE = /^(torre|red)\|[^\u0000-\u001f]{1,100}\|\d{1,15}$/;
export const CLASES = ["clientes_en_linea", "gradual", "ap_sin_contacto"];
export const ESTADOS = ["abierto", "reconocido", "cerrado"];

export function validarParam(valor, regex, codigo = "id_invalido") {
  if (typeof valor !== "string" || valor.length > 200 || !regex.test(valor)) throw malPedido(codigo);
  return valor;
}

// Lee la query de la URL tal cual llegó, sin depender del parser de Express: cada clave permitida
// aparece una sola vez y su valor es un string. `a[b]=1`, `a=1&a=2` y claves desconocidas dan 400.
export function leerQuery(req, permitidos) {
  let params;
  try {
    params = new URL(req.originalUrl, "http://x").searchParams;
  } catch {
    throw malPedido();
  }
  const salida = {};
  for (const clave of new Set(params.keys())) {
    if (!permitidos.includes(clave)) throw malPedido();
    const valores = params.getAll(clave);
    if (valores.length !== 1) throw malPedido();
    salida[clave] = valores[0];
  }
  return salida;
}

export function entero(valor, { min = 0, max = Number.MAX_SAFE_INTEGER } = {}) {
  if (typeof valor !== "string" || !/^\d{1,15}$/.test(valor)) throw malPedido();
  const n = Number(valor);
  if (n < min || n > max) throw malPedido();
  return n;
}

export function texto(valor, max = 100) {
  // eslint-disable-next-line no-control-regex
  if (typeof valor !== "string" || valor.length < 1 || valor.length > max || /[\u0000-\u001f]/.test(valor)) throw malPedido();
  return valor;
}

export function enLista(valor, lista) {
  if (typeof valor !== "string" || !lista.includes(valor)) throw malPedido();
  return valor;
}

const esTiempoAgotado = (err) => err?.code === 50 || err?.codeName === "MaxTimeMSExpired" || /exceeded time limit/i.test(err?.message ?? "");

// Un error de Mongo por tiempo da 503; el resto, 500 genérico. Nunca se devuelve el mensaje ni el stack.
export function crearManejar(logger = loggerPorDefecto) {
  return (fn) => async (req, res) => {
    try {
      await fn(req, res);
    } catch (err) {
      if (res.headersSent) return;
      if (err instanceof ErrorHttp) return res.status(err.status).json({ error: err.codigo });
      if (esTiempoAgotado(err)) {
        logger.warn({ ruta: req.path }, "Ruta: consulta con tiempo agotado");
        return res.status(503).json({ error: "tiempo_agotado" });
      }
      logger.error({ err, ruta: req.path }, "Ruta: error inesperado");
      return res.status(500).json({ error: "error_interno" });
    }
  };
}

// --- Lista negra (config.excluidos): MAC de AP que no se muestran en ninguna lista ni cuentan en totales ni reportes. ---

// La lista vigente, leída en cada pedido. Sin `leerConfig` (pruebas, scripts) no hay lista. Si leer falla, el error sigue
// y la ruta responde como ante cualquier error de base: nunca se muestra todo sin decirlo.
export async function leerListaNegra(leerConfig) {
  if (!leerConfig) return [];
  const c = await leerConfig();
  return Array.isArray(c?.excluidos) ? c.excluidos : [];
}

// La lista se guarda en mayúsculas; la MAC de los documentos queda como la informó cnMaestro. Para filtrar en Mongo
// van las dos formas.
export const variantesMac = (lista) => [...new Set(lista.flatMap((m) => [m.toUpperCase(), m.toLowerCase()]))];

// (mac) => true si está en la lista, sin distinguir mayúsculas.
export function enListaNegra(lista) {
  const set = new Set(lista.map((m) => m.toUpperCase()));
  return (mac) => typeof mac === "string" && set.has(mac.toUpperCase());
}

// Agrega al filtro de Mongo `mac` fuera de la lista; si el filtro ya pedía una MAC, se exigen las dos cosas.
export function sinListaNegra(filtro, lista) {
  if (!lista.length) return filtro;
  const nin = variantesMac(lista);
  return { ...filtro, mac: filtro.mac === undefined ? { $nin: nin } : { $eq: filtro.mac, $nin: nin } };
}

// En las rutas de detalle (acceso por enlace) la marca es informativa: si la configuración no se lee, se omite.
export async function marcaListaNegra(leerConfig, mac, logger) {
  try {
    return enListaNegra(await leerListaNegra(leerConfig))(mac) ? { listaNegra: true } : {};
  } catch (err) {
    logger.warn({ err }, "Lista negra: no se pudo leer la configuración; el detalle sale sin la marca");
    return {};
  }
}

export const conId = ({ _id, ...resto }) => ({ id: _id, ...resto });

// Una VistaAlarma como la ve la pantalla: `id` en vez de `_id`, sin `fecha` (solo sirve al TTL). `senales` solo si se pide.
export const vistaPublica = ({ _id, fecha, senales, ...resto }, { conSenales = false } = {}) => ({ id: _id, ...resto, ...(conSenales ? { senales } : {}) });

// Reduce a lo sumo `max` puntos. Cada cubeta toma el instante de su primera muestra.
// `modo[serie]`: "min" conserva el mínimo (las caídas no se promedian; en booleanos, un false gana);
// cualquier otro valor promedia.
export function reducirSeries(ts, series, modo, max = 1000) {
  const n = ts.length;
  if (n <= max) return { ts, series, reducido: false };
  const tam = Math.ceil(n / max);
  const salidaTs = [];
  const salida = Object.fromEntries(Object.keys(series).map((k) => [k, []]));
  for (let i = 0; i < n; i += tam) {
    salidaTs.push(ts[i]);
    for (const [k, valores] of Object.entries(series)) {
      const trozo = valores.slice(i, i + tam).filter((v) => v !== null && v !== undefined);
      let r = null;
      if (trozo.length) {
        if (typeof trozo[0] === "boolean") r = trozo.every(Boolean);
        else if (modo[k] === "min") r = Math.min(...trozo);
        else r = Math.round((trozo.reduce((a, b) => a + b, 0) / trozo.length) * 100) / 100;
      }
      salida[k].push(r);
    }
  }
  return { ts: salidaTs, series: salida, reducido: true };
}

// Al final de un router con express.json: errores de lectura del cuerpo y ErrorHttp lanzados por middleware.
export function erroresCuerpo(err, _req, res, next) {
  if (err instanceof ErrorHttp) return res.status(err.status).json({ error: err.codigo });
  if (err?.type === "entity.too.large") return res.status(413).json({ error: "cuerpo_demasiado_grande" });
  if (typeof err?.type === "string" && /^(entity|charset|encoding)\./.test(err.type)) return res.status(400).json({ error: "cuerpo_invalido" });
  return next(err);
}

// Un objeto JSON plano con solo las claves permitidas (y todas las obligatorias); si no, 400.
export function leerCuerpo(cuerpo, { obligatorias = [], opcionales = [] }) {
  if (!cuerpo || typeof cuerpo !== "object" || Array.isArray(cuerpo)) throw new ErrorHttp(400, "cuerpo_invalido");
  const permitidas = new Set([...obligatorias, ...opcionales]);
  const claves = Object.keys(cuerpo);
  if (claves.some((k) => !permitidas.has(k)) || obligatorias.some((k) => !(k in cuerpo)) || !claves.length) {
    throw new ErrorHttp(400, "cuerpo_invalido");
  }
  return cuerpo;
}
