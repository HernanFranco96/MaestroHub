// ./src/middlewares/apiKey.middleware.js

// Autenticación simple por API key para la REST API. Si la variable de
// entorno API_KEY no está configurada, no se exige nada (mantiene el
// comportamiento actual para despliegues existentes que todavía no la
// definieron). El chequeo de salud en "/" queda siempre abierto porque lo
// usa el HEALTHCHECK de Docker, que no manda ningún header.
export function requireApiKey(req, res, next) {
  const apiKey = process.env.API_KEY;

  if (!apiKey) return next();
  if (req.path === "/" || req.path === "") return next();

  const provista = req.header("x-api-key");

  if (provista !== apiKey) {
    return res.status(401).json({ error: "No autorizado" });
  }

  next();
}
