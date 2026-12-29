// GET /api/copias: cómo salió la última copia de la base. Solo administradores. El dato lo escribe scripts/copia-mongo.sh,
// que corre fuera del contenedor; acá solo se lee ese archivo.
import fs from "node:fs/promises";
import { Router } from "express";
import { exigirAdmin } from "../auth/sesiones.js";
import { crearManejar } from "./comun.js";
import loggerPorDefecto from "../config/logger.js";

export const VIEJA_MS = 26 * 3600000; // una copia por día, con dos horas de margen; igual que --estado del script
const TIPOS = ["diaria", "completa"];
const tiempo = (s) => (Number.isFinite(s) && s > 0 ? s * 1000 : null);
const tipo = (t) => (TIPOS.includes(t) ? t : null);

// Texto del archivo (o null si no está) → respuesta. No devuelve rutas del servidor.
// estado: ok | error (falló el último intento) | vieja | sin_datos.
export function armarCopias(texto, ahora) {
  let e = null;
  try { e = JSON.parse(texto); } catch { /* ilegible: sin datos */ }
  const intento = e && ["ok", "error"].includes(e.resultado) && tiempo(e.ts) ? { ts: tiempo(e.ts), tipo: tipo(e.tipo), detalle: String(e.detalle ?? "").slice(0, 200) } : null;
  const b = e?.ultimaBuena;
  const buena = intento && tiempo(b?.ts) ? { ts: tiempo(b.ts), tipo: tipo(b.tipo), bytes: Number.isFinite(b.bytes) ? b.bytes : null } : null;
  const estado = !intento ? "sin_datos" : e.resultado === "error" ? "error" : !buena || ahora - buena.ts > VIEJA_MS ? "vieja" : "ok";
  return { estado, intento, ultimaBuena: buena };
}

export function crearRutaCopias({ archivo = process.env.COPIAS_ESTADO, ahora = () => Date.now(), logger = loggerPorDefecto } = {}) {
  const router = Router();
  router.get("/copias", exigirAdmin, crearManejar(logger)(async (_req, res) => {
    if (!archivo) return res.json({ estado: "sin_configurar", intento: null, ultimaBuena: null });
    const texto = await fs.readFile(archivo, "utf8").catch((err) => {
      if (err.code !== "ENOENT") logger.warn({ err }, "Copias: no se pudo leer el estado");
      return null;
    });
    return res.json(armarCopias(texto, ahora()));
  }));
  return router;
}
