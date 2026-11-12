// Crea un usuario, o le resetea la contraseña si ya existe.
//
// Uso: node --env-file=../.env scripts/crear-usuario.js <usuario> <admin|operador> "<Nombre>"
// La contraseña (mínimo 10 caracteres) se lee dos veces de stdin, sin eco.
import mongoose from "mongoose";
import { hashClave } from "../src/auth/claves.js";
import { crearUsuario, actualizarUsuario, asegurarIndicesUsuarios } from "../src/repos/usuarios.js";

const RE_USUARIO = /^[a-z0-9._-]{3,32}$/;
const MIN_CLAVE = 10;

function leerOculto(pregunta) {
  return new Promise((resolve, reject) => {
    const { stdin, stdout } = process;
    stdout.write(pregunta);
    stdin.setRawMode(true); // sin eco; main() ya verificó que stdin es una terminal
    stdin.setEncoding("utf8");
    stdin.resume();
    let buf = "";
    const fin = () => {
      stdin.off("data", alDato);
      stdin.setRawMode(false);
      stdin.pause();
      stdout.write("\n");
    };
    const alDato = (chunk) => {
      for (const c of chunk) {
        if (c === "\r" || c === "\n") { fin(); return resolve(buf); }
        if (c === "\u0003") { fin(); return reject(new Error("Cancelado")); }
        if (c === "\u007f" || c === "\b") buf = buf.slice(0, -1);
        else buf += c;
      }
    };
    stdin.on("data", alDato);
  });
}

async function main() {
  const [usuarioArg, rol, nombre] = process.argv.slice(2);
  const usuario = usuarioArg?.toLowerCase();
  if (!usuario || !RE_USUARIO.test(usuario) || !["admin", "operador"].includes(rol) || !nombre?.trim()) {
    console.error('Uso: node scripts/crear-usuario.js <usuario> <admin|operador> "<Nombre>"\nEl usuario: 3 a 32 caracteres de a-z, 0-9, punto, guion y guion bajo.');
    process.exit(2);
  }
  if (!process.stdin.isTTY) {
    console.error("Este comando necesita una terminal interactiva: usá docker compose exec -it ...");
    process.exit(1);
  }
  const uri = process.env.MONGO_URI;
  if (!uri) {
    console.error("La variable de entorno MONGO_URI no está definida.");
    process.exit(1);
  }
  const clave = await leerOculto("Contraseña: ");
  if (clave.length < MIN_CLAVE) throw new Error(`La contraseña debe tener al menos ${MIN_CLAVE} caracteres.`);
  if (clave !== (await leerOculto("Repetir contraseña: "))) throw new Error("Las contraseñas no coinciden.");

  await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });
  try {
    await asegurarIndicesUsuarios();
    const hash = await hashClave(clave);
    if (await crearUsuario({ usuario, nombre: nombre.trim(), rol, hash })) console.log(`Usuario "${usuario}" creado (${rol}).`);
    else {
      await actualizarUsuario(usuario, { nombre: nombre.trim(), rol, hash });
      console.log(`Usuario "${usuario}" ya existía: contraseña, nombre y rol actualizados.`);
    }
  } finally {
    await mongoose.disconnect();
  }
}

main().catch((e) => { console.error(e.message); process.exit(1); });
