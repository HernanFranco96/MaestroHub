// ./src/repositories/config.repository.js
import { Config } from "../models/config.model.js";
import logger from "../lib/logger.js";

/**
 * ============================================================================
 * VALORES POR DEFECTO
 * ============================================================================
 * Se usan mientras no exista un documento de configuración en Mongo para esa
 * clave (por ejemplo, en la primera instalación) y como base sobre la que se
 * aplican los overrides guardados en la colección `configs`.
 * ============================================================================
 */

const PERFIL_PMP450_DEFAULT = {
  instantaneo: {
    minimoClientes: 20,
    perdidaAbsoluta: 15,
    perdidaPorcentaje: 20,
  },
  progresivo: {
    minimoClientes: 25,
    perdidaAbsoluta: 15,
    perdidaPorcentaje: 10,
    ventana: 4,
  },
  recuperacion: {
    aumentoMinimo: 10,
    porcentajeMinimo: 5,
  },
  cero: {
    minimoClientes: 10,
  },
  cpu: {
    warning: 80,
    critical: 95,
    recovery: 70,
    muestras: 3,
  },
};

export const PERFILES_DEFAULT = {
  epmp: {
    instantaneo: {
      minimoClientes: 10,
      perdidaAbsoluta: 8,
      perdidaPorcentaje: 40,
    },
    progresivo: {
      minimoClientes: 15,
      perdidaAbsoluta: 8,
      perdidaPorcentaje: 20,
      ventana: 4,
    },
    recuperacion: {
      aumentoMinimo: 5,
      porcentajeMinimo: 10,
    },
    cero: {
      minimoClientes: 5,
    },
    cpu: {
      warning: 80,
      critical: 95,
      recovery: 70,
      muestras: 3,
    },
  },

  pmp450: PERFIL_PMP450_DEFAULT,
  pmp450i: PERFIL_PMP450_DEFAULT,

  pmp450m: {
    instantaneo: {
      minimoClientes: 25,
      perdidaAbsoluta: 20,
      perdidaPorcentaje: 15,
    },
    progresivo: {
      minimoClientes: 30,
      perdidaAbsoluta: 20,
      perdidaPorcentaje: 10,
      ventana: 4,
    },
    recuperacion: {
      aumentoMinimo: 10,
      porcentajeMinimo: 5,
    },
    cero: {
      minimoClientes: 10,
    },
    cpu: {
      warning: 85,
      critical: 98,
      recovery: 75,
      muestras: 3,
    },
  },

  ltu: {
    instantaneo: {
      minimoClientes: 15,
      perdidaAbsoluta: 10,
      perdidaPorcentaje: 25,
    },
    progresivo: {
      minimoClientes: 20,
      perdidaAbsoluta: 10,
      perdidaPorcentaje: 15,
      ventana: 4,
    },
    recuperacion: {
      aumentoMinimo: 6,
      porcentajeMinimo: 8,
    },
    cero: {
      minimoClientes: 5,
    },
    cpu: {
      warning: 75,
      critical: 90,
      recovery: 65,
      muestras: 3,
    },
  },
};

export const EXCLUIDOS_DEFAULT = [
  "10.40.150.89",
  "10.40.150.90",
  "10.40.150.91",
  "10.40.150.92",
  "10.40.150.95",
  "10.40.150.96",
  "10.40.150.97",
  "169.255.1.1",
  "10.15.55.5",
  "10.16.128.87",
  "10.15.129.185",
  "10.15.129.187",
  "192.168.88.100",
  "10.50.110.171",
  "10.50.110.172",
  "10.15.129.186",
  "10.50.100.87",
];

/*
==============================================================================
CACHÉ EN MEMORIA
==============================================================================
Los analizadores (analizarCPU, analizarClientes, apExcluido) son funciones
síncronas que corren por cada AP en cada ciclo de captura, así que no pueden
depender de una consulta a Mongo por llamada. En cambio, se recarga esta
caché una vez al arrancar el proceso y una vez al inicio de cada ronda de
captura (ver jobs/capturas.job.js), lo cual alcanza para poder ajustar
umbrales o exclusiones sin necesidad de un redeploy.
==============================================================================
*/

let cachePerfiles = PERFILES_DEFAULT;
let cacheExcluidos = new Set(EXCLUIDOS_DEFAULT);

export async function cargarConfig() {
  try {
    const docs = await Config.find({
      clave: { $in: ["perfiles", "excluidos"] },
    }).lean();

    const perfilesDoc = docs.find((d) => d.clave === "perfiles");
    const excluidosDoc = docs.find((d) => d.clave === "excluidos");

    cachePerfiles =
      perfilesDoc?.valor && typeof perfilesDoc.valor === "object"
        ? { ...PERFILES_DEFAULT, ...perfilesDoc.valor }
        : PERFILES_DEFAULT;

    cacheExcluidos = Array.isArray(excluidosDoc?.valor)
      ? new Set(excluidosDoc.valor)
      : new Set(EXCLUIDOS_DEFAULT);
  } catch (error) {
    logger.error(
      { err: error },
      "No se pudo cargar configuración dinámica desde Mongo, se mantienen los valores por defecto / previos en caché",
    );
  }
}

export function obtenerPerfilesActuales() {
  return cachePerfiles;
}

export function obtenerExcluidosActuales() {
  return cacheExcluidos;
}
