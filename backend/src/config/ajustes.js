// Configuración editable: validación propia (sin librerías), valor efectivo y lectura tolerante de lo guardado.
// Nada de aquí lanza: un dato guardado malo se ignora campo por campo y se usa el valor inicial.
import { umbrales as umbralesIniciales } from "./umbrales.js";
import loggerPorDefecto from "./logger.js";

const MIN = 60000, H = 3600000;
// [mínimo, máximo] inclusivos. `minMuestras` y `recuperaPct` también dependen de otros campos (ver cruces).
export const LIMITES = Object.freeze({
  caidaPct: [1, 100], caidaMin: [1, 100], ventana: [3, 20], minMuestras: [2, 20], ventanaGradual: [10, 40],
  recuperaPct: [1, 100], recuperaMuestras: [1, 20], sinRecuperacionMs: [10 * MIN, 24 * H], recaidaMs: [MIN, 6 * H],
  muestrasSinContacto: [1, 10], incidenteTorreAps: [2, 50], incidenteCierreMs: [MIN, 2 * H], redPct: [5, 100],
  dudaCnMaestroPct: [10, 100], cegueraCaidaPct: [10, 100], huecoReiniciaMs: [MIN, H],
});
const LIMITES_MODELO = { caidaPct: LIMITES.caidaPct, caidaMin: LIMITES.caidaMin };
export const MAX_EXCLUIDOS = 500;
const MAX_MODELOS = 200;
const MAC_RE = /^[0-9A-F]{2}(:[0-9A-F]{2}){5}$/;
// eslint-disable-next-line no-control-regex
const NOMBRE_MODELO_RE = /^[^\u0000-\u001f]{1,100}$/;
const RAICES = ["umbrales", "porModelo", "excluidos"];

const esObjeto = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const propias = (o, k) => Object.hasOwn(o, k);

// Los valores iniciales de la tabla editable, sin el umbral interno.
const editables = (u) => Object.fromEntries(Object.keys(LIMITES).map((k) => [k, u[k]]));
export const configPorDefecto = () => ({ umbrales: editables(umbralesIniciales), porModelo: {}, excluidos: [] });

function errorDeEntero(v, [min, max]) {
  if (typeof v !== "number" || !Number.isInteger(v)) return "Debe ser un número entero.";
  if (v < min || v > max) return `Debe estar entre ${min} y ${max}.`;
  return null;
}

// Relaciones entre campos; cada error nombra el campo que se corrige.
function cruces(u) {
  const e = [];
  if (Number.isInteger(u.minMuestras) && Number.isInteger(u.ventana) && u.minMuestras > u.ventana) {
    e.push({ campo: "umbrales.minMuestras", mensaje: `No puede superar la ventana (${u.ventana} muestras).`, juntos: ["minMuestras", "ventana"] });
  }
  if (Number.isInteger(u.recuperaPct) && Number.isInteger(u.caidaPct) && u.recuperaPct <= 100 - u.caidaPct) {
    e.push({
      campo: "umbrales.recuperaPct",
      mensaje: `Debe ser mayor que ${100 - u.caidaPct}: con una caída de ${u.caidaPct} % queda el ${100 - u.caidaPct} % y el evento se cerraría enseguida, sin haberse recuperado.`,
      juntos: ["recuperaPct", "caidaPct"],
    });
  }
  return e;
}

function validarUmbrales(entrada, base, errores) {
  const salida = editables(base);
  if (!esObjeto(entrada)) {
    errores.push({ campo: "umbrales", mensaje: "Debe ser un objeto con los umbrales a cambiar." });
    return salida;
  }
  for (const k of Object.keys(entrada)) {
    if (!propias(LIMITES, k)) {
      errores.push({ campo: `umbrales.${k}`, mensaje: "Umbral desconocido o que no se puede editar." });
      continue;
    }
    const msg = errorDeEntero(entrada[k], LIMITES[k]);
    if (msg) errores.push({ campo: `umbrales.${k}`, mensaje: msg });
    else salida[k] = entrada[k];
  }
  return salida;
}

function validarPorModelo(entrada, errores) {
  const salida = {};
  if (!esObjeto(entrada)) {
    errores.push({ campo: "porModelo", mensaje: "Debe ser un objeto: modelo y sus umbrales propios." });
    return salida;
  }
  const modelos = Object.keys(entrada);
  if (modelos.length > MAX_MODELOS) errores.push({ campo: "porModelo", mensaje: `Como máximo ${MAX_MODELOS} modelos.` });
  for (const modelo of modelos.slice(0, MAX_MODELOS)) {
    const campo = `porModelo.${modelo}`;
    if (modelo === "__proto__" || !NOMBRE_MODELO_RE.test(modelo)) {
      errores.push({ campo: "porModelo", mensaje: `Nombre de modelo no válido: "${modelo.slice(0, 40)}".` });
      continue;
    }
    const v = entrada[modelo];
    if (!esObjeto(v)) {
      errores.push({ campo, mensaje: "Debe ser un objeto con caidaPct y/o caidaMin." });
      continue;
    }
    const propio = {};
    for (const k of Object.keys(v)) {
      if (!propias(LIMITES_MODELO, k)) {
        errores.push({ campo: `${campo}.${k}`, mensaje: "Solo se permite caidaPct y caidaMin." });
        continue;
      }
      const msg = errorDeEntero(v[k], LIMITES_MODELO[k]);
      if (msg) errores.push({ campo: `${campo}.${k}`, mensaje: msg });
      else propio[k] = v[k];
    }
    if (Object.keys(propio).length) salida[modelo] = propio;
  }
  return salida;
}

const normalizarMac = (v) => (typeof v === "string" ? v.trim().toUpperCase() : null);

function validarExcluidos(entrada, errores) {
  if (!Array.isArray(entrada)) {
    errores.push({ campo: "excluidos", mensaje: "Debe ser una lista de MAC." });
    return [];
  }
  if (entrada.length > MAX_EXCLUIDOS) errores.push({ campo: "excluidos", mensaje: `Como máximo ${MAX_EXCLUIDOS} equipos.` });
  const vistos = new Set();
  entrada.slice(0, MAX_EXCLUIDOS).forEach((v, i) => {
    const mac = normalizarMac(v);
    if (mac === null || !MAC_RE.test(mac)) errores.push({ campo: `excluidos[${i}]`, mensaje: "No es una MAC válida (formato AA:BB:CC:DD:EE:FF)." });
    else vistos.add(mac);
  });
  return [...vistos];
}

// Valida `obj` (parcial) sobre `base` (la configuración vigente, completa). Los umbrales se fusionan clave a clave;
// `porModelo` y `excluidos`, si vienen, reemplazan la lista entera. Devuelve el resultado ya fusionado.
export function validarConfig(obj, base = configPorDefecto()) {
  const errores = [];
  if (!esObjeto(obj)) return { ok: false, errores: [{ campo: "", mensaje: "El cuerpo debe ser un objeto." }], valor: base };
  for (const k of Object.keys(obj)) if (!RAICES.includes(k)) errores.push({ campo: k, mensaje: "Clave desconocida." });
  const valor = {
    umbrales: propias(obj, "umbrales") ? validarUmbrales(obj.umbrales, base.umbrales, errores) : editables(base.umbrales),
    porModelo: propias(obj, "porModelo") ? validarPorModelo(obj.porModelo, errores) : { ...base.porModelo },
    excluidos: propias(obj, "excluidos") ? validarExcluidos(obj.excluidos, errores) : [...base.excluidos],
  };
  for (const { campo, mensaje } of cruces(valor.umbrales)) if (!errores.some((x) => x.campo === campo)) errores.push({ campo, mensaje });
  return { ok: errores.length === 0, errores, valor };
}

// --- Lectura tolerante de lo guardado ---

// Formato guardado: umbrales {clave: n}; porModelo [{modelo, caidaPct?, caidaMin?}] (las claves de objeto con "." darían problemas en Mongo);
// excluidos [mac]. Cada pieza mala se descarta sola y se avisa; el resultado siempre es válido.
export function configEfectiva(doc, logger = loggerPorDefecto) {
  const salida = leerGuardado(doc, logger);
  return { ...salida, umbrales: { ...salida.umbrales, incidenteVentanaMs: umbralesIniciales.incidenteVentanaMs } };
}

function leerGuardado(doc, logger) {
  const salida = configPorDefecto();
  if (!esObjeto(doc)) return salida;
  const avisar = (campo, motivo) => {
    try { logger.warn({ campo, motivo }, "config_invalida_guardada_usa_defecto"); } catch { /* el aviso nunca rompe */ }
  };

  if (esObjeto(doc.umbrales)) {
    for (const k of Object.keys(doc.umbrales)) {
      if (!propias(LIMITES, k)) { avisar(`umbrales.${k}`, "clave desconocida"); continue; }
      const msg = errorDeEntero(doc.umbrales[k], LIMITES[k]);
      if (msg) avisar(`umbrales.${k}`, msg);
      else salida.umbrales[k] = doc.umbrales[k];
    }
    for (let vuelta = 0; vuelta < 3; vuelta++) {
      const rotos = cruces(salida.umbrales);
      if (!rotos.length) break;
      for (const r of rotos) {
        avisar(r.campo, r.mensaje);
        for (const k of r.juntos) salida.umbrales[k] = umbralesIniciales[k];
      }
    }
  } else if (doc.umbrales !== undefined) avisar("umbrales", "no es un objeto");

  if (Array.isArray(doc.porModelo)) {
    for (const item of doc.porModelo.slice(0, MAX_MODELOS)) {
      const propio = esObjeto(item) ? Object.fromEntries(["caidaPct", "caidaMin"].filter((k) => item[k] !== undefined).map((k) => [k, item[k]])) : null;
      const erroresItem = [];
      const ok = propio && typeof item.modelo === "string" ? validarPorModelo({ [item.modelo]: propio }, erroresItem) : {};
      if (erroresItem.length || !Object.keys(ok).length) avisar("porModelo", "entrada descartada");
      else Object.assign(salida.porModelo, ok);
    }
  } else if (doc.porModelo !== undefined) avisar("porModelo", "no es una lista");

  if (Array.isArray(doc.excluidos)) {
    const vistos = new Set();
    for (const v of doc.excluidos.slice(0, MAX_EXCLUIDOS)) {
      const mac = normalizarMac(v);
      if (mac !== null && MAC_RE.test(mac)) vistos.add(mac);
      else avisar("excluidos", "MAC descartada");
    }
    salida.excluidos = [...vistos];
  } else if (doc.excluidos !== undefined) avisar("excluidos", "no es una lista");

  return salida;
}
