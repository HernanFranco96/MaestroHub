// ./lib/excluidos.js

// La lista de IPs excluidas vive ahora en config.repository.js (con valores
// por defecto embebidos ahí mismo) y puede sobreescribirse en caliente vía
// PUT /api/config/excluidos, sin necesidad de redeploy.
import { obtenerExcluidosActuales } from "../repositories/config.repository.js";

export function apExcluido(ip) {
    return obtenerExcluidosActuales().has(ip);
}
