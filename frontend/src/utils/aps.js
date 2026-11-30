// Lista de AP: búsqueda por texto. Sin reloj, base ni red.
export const MAX_FILAS_APS = 200;

const norm = (v) => (typeof v === "string" ? v.toLowerCase() : "");

// Cada palabra del texto tiene que aparecer en el nombre, la MAC, la IP, la torre, la red o el modelo.
export function filtrarAps(lista, texto) {
  const palabras = norm(texto).split(/\s+/).filter(Boolean);
  if (!Array.isArray(lista)) return [];
  if (!palabras.length) return lista;
  return lista.filter((a) => {
    const pajar = [a.nombre, a.mac, a.ip, a.torre, a.red, a.modelo].map(norm).join("\n");
    return palabras.every((p) => pajar.includes(p));
  });
}

// ---- Vista operativa de APs (bloque 4): filtros y orden sobre los campos de /api/aps ----
const RANGO_ESTADO = { alarma: 0, sin_contacto: 1, en_linea: 2, sin_datos: 3 };
const colador = new Intl.Collator("es", { numeric: true, sensitivity: "base" });
const nombreAp = (a) => (typeof a.nombre === "string" && a.nombre !== "" ? a.nombre : null);
const esNum = (v) => typeof v === "number" && Number.isFinite(v);

// Texto: cada palabra en nombre, MAC o IP. Red, torre y estado: coincidencia exacta; vacío = sin filtro.
export function filtrarApsNoc(aps, { q = "", red = "", torre = "", estado = "" } = {}) {
  if (!Array.isArray(aps)) return [];
  const palabras = norm(q).split(/\s+/).filter(Boolean);
  return aps.filter((a) => {
    if (red && a.red !== red) return false;
    if (torre && a.torre !== torre) return false;
    if (estado && a.estado !== estado) return false;
    if (!palabras.length) return true;
    const pajar = [a.nombre, a.mac, a.ip].map(norm).join("\n");
    return palabras.every((p) => pajar.includes(p));
  });
}

// Compara dos valores de una columna; los vacíos van siempre al final, sea cual sea el sentido.
function comparar(a, b, columna, signo) {
  if (columna === "estado") return signo * ((RANGO_ESTADO[a.estado] ?? 9) - (RANGO_ESTADO[b.estado] ?? 9));
  const va = columna === "nombre" ? nombreAp(a) : a[columna];
  const vb = columna === "nombre" ? nombreAp(b) : b[columna];
  const ea = va == null || va === "";
  const eb = vb == null || vb === "";
  if (ea || eb) return ea === eb ? 0 : ea ? 1 : -1;
  if (esNum(va) && esNum(vb)) return signo * (va - vb);
  return signo * colador.compare(String(va), String(vb));
}

// Sin columna: con alarma activa, después sin contacto, y el resto por nombre. No muta la entrada.
export function ordenarApsNoc(aps, { columna = null, sentido = "asc" } = {}) {
  if (!Array.isArray(aps)) return [];
  const porNombre = (a, b) => comparar(a, b, "nombre", 1) || colador.compare(String(a.mac ?? ""), String(b.mac ?? ""));
  if (!columna) {
    const grupo = (a) => (a.estado === "alarma" ? 0 : a.estado === "sin_contacto" ? 1 : 2);
    return [...aps].sort((a, b) => grupo(a) - grupo(b) || porNombre(a, b));
  }
  const signo = sentido === "desc" ? -1 : 1;
  return [...aps].sort((a, b) => comparar(a, b, columna, signo) || porNombre(a, b));
}
