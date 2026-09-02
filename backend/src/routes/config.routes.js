// ./src/routes/config.routes.js
import { Router } from "express";
import { Config } from "../models/config.model.js";
import {
  cargarConfig,
  obtenerPerfilesActuales,
  obtenerExcluidosActuales,
} from "../repositories/config.repository.js";

const router = Router();

// Perfiles de alarma por tipo de AP (umbrales de CPU y de caída de clientes)
router.get("/config/perfiles", (req, res) => {
  res.json(obtenerPerfilesActuales());
});

router.put("/config/perfiles", async (req, res) => {
  try {
    const valor = req.body;

    if (!valor || typeof valor !== "object" || Array.isArray(valor)) {
      return res.status(400).json({
        error:
          "El cuerpo debe ser un objeto con los perfiles por tipo de AP (epmp, pmp450, pmp450i, pmp450m, ltu).",
      });
    }

    await Config.findOneAndUpdate(
      { clave: "perfiles" },
      { clave: "perfiles", valor },
      { upsert: true },
    );

    await cargarConfig();

    res.json({ success: true, perfiles: obtenerPerfilesActuales() });
  } catch (error) {
    console.error("Error al actualizar perfiles de configuración:", error.message);
    res.status(500).json({ error: "No se pudo actualizar la configuración de perfiles." });
  }
});

// IPs de dispositivos excluidos del monitoreo
router.get("/config/excluidos", (req, res) => {
  res.json([...obtenerExcluidosActuales()]);
});

router.put("/config/excluidos", async (req, res) => {
  try {
    const valor = req.body?.ips;

    if (!Array.isArray(valor) || !valor.every((ip) => typeof ip === "string")) {
      return res.status(400).json({
        error: "El cuerpo debe tener la forma { \"ips\": [\"10.0.0.1\", ...] }.",
      });
    }

    await Config.findOneAndUpdate(
      { clave: "excluidos" },
      { clave: "excluidos", valor },
      { upsert: true },
    );

    await cargarConfig();

    res.json({ success: true, excluidos: [...obtenerExcluidosActuales()] });
  } catch (error) {
    console.error("Error al actualizar IPs excluidas:", error.message);
    res.status(500).json({ error: "No se pudo actualizar la lista de excluidos." });
  }
});

export default router;
