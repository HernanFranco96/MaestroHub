// Se ejecuta una sola vez, al crear el volumen de Mongo vacío (entrypoint de la imagen).
// Crea el usuario de la aplicación con permisos solo sobre su base; el backend no usa root.
// `_getEnv` es del shell `mongo` (imagen 4.4); `process.env` del `mongosh` de imágenes nuevas.
const entorno = (nombre) => (typeof _getEnv === "function" ? _getEnv(nombre) : process.env[nombre]);

const base = entorno("MONGO_DATABASE");
const usuario = entorno("MONGO_APP_USER");
const clave = entorno("MONGO_APP_PASSWORD");

if (!base || !usuario || !clave) {
  throw new Error("Faltan MONGO_DATABASE, MONGO_APP_USER o MONGO_APP_PASSWORD para crear el usuario de la aplicación");
}

db.getSiblingDB(base).createUser({ user: usuario, pwd: clave, roles: [{ role: "readWrite", db: base }] });
