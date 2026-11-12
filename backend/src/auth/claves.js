// Hash y verificación de contraseñas con scrypt (node:crypto, sin dependencias).
// Formato: scrypt$N$r$p$saltB64$hashB64. Los parámetros viajan en el hash para poder subirlos más adelante.
import { scrypt, randomBytes, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

const scryptAsync = promisify(scrypt);
const N = 16384;
const R = 8;
const P = 1;
const LARGO = 32;

export async function hashClave(clave) {
  const sal = randomBytes(16);
  const hash = await scryptAsync(clave, sal, LARGO, { N, r: R, p: P });
  return ["scrypt", N, R, P, sal.toString("base64"), hash.toString("base64")].join("$");
}

// Hash mal formado o con parámetros inválidos: false, nunca excepción.
export async function verificarClave(clave, hash) {
  try {
    if (typeof clave !== "string" || typeof hash !== "string") return false;
    const partes = hash.split("$");
    if (partes.length !== 6 || partes[0] !== "scrypt") return false;
    const [n, r, p] = partes.slice(1, 4).map(Number);
    if (![n, r, p].every((v) => Number.isInteger(v) && v > 0)) return false;
    const sal = Buffer.from(partes[4], "base64");
    const esperado = Buffer.from(partes[5], "base64");
    if (!sal.length || !esperado.length) return false;
    const calculado = await scryptAsync(clave, sal, esperado.length, { N: n, r, p, maxmem: 128 * n * r * 2 });
    return timingSafeEqual(calculado, esperado);
  } catch {
    return false;
  }
}
