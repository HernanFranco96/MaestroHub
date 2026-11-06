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

// Usuario y clave solo alfanuméricos: MONGO_URI se decodifica como URL y createUser toma el valor literal;
// con caracteres especiales las dos lecturas no coinciden y el backend no podría autenticarse.
for (const [nombre, valor] of [["MONGO_APP_USER", usuario], ["MONGO_APP_PASSWORD", clave]]) {
  if (!/^[A-Za-z0-9]+$/.test(valor)) {
    throw new Error(`${nombre} solo puede tener letras y números (por ejemplo, openssl rand -hex 24)`);
  }
}

db.getSiblingDB(base).createUser({ user: usuario, pwd: clave, roles: [{ role: "readWrite", db: base }] });
