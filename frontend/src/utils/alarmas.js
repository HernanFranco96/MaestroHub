// Funciones puras de la lista de alarmas: query de la URL y de la API, selección para comparar y textos del total.
// Sin base ni red; el reloj solo entra como valor por defecto de `ahora`.
export const POR_PAGINA = 50; // igual que el backend
export const MIN_COMPARAR = 2;
export const MAX_COMPARAR = 8;
// Orden de la API (rutas/alarmas.js).
export const CLAVES_FILTRO = ["desde", "hasta", "red", "torre", "mac", "clase", "causa", "estado"];
const CLAVES = [...CLAVES_FILTRO, "pagina"];

const vacio = (v) => v === undefined || v === null || v === "";

// "?clave=valor&..." con solo las claves con valor, en el orden de la API; la página 1 no se escribe. "" si no hay ninguna.
export function queryAlarmas(filtros = {}) {
  const q = new URLSearchParams();
  for (const k of CLAVES) {
    const v = filtros[k];
    if (vacio(v) || (k === "pagina" && Number(v) === 1)) continue;
    q.set(k, String(v));
  }
  const s = q.toString();
  return s ? `?${s}` : "";
}

function dia(texto) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(texto ?? "");
  if (!m) return null;
  const [a, mes, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const f = new Date(a, mes - 1, d);
  return f.getFullYear() === a && f.getMonth() === mes - 1 && f.getDate() === d ? [a, mes, d] : null;
}

// Query para GET /api/alarmas: las fechas "AAAA-MM-DD" pasan a ms (hora local; desde = inicio del día, hasta = fin del día).
// Una fecha inválida se ignora.
function fechasMs(filtros) {
  const d = dia(filtros.desde);
  const h = dia(filtros.hasta);
  return {
    desde: d ? new Date(d[0], d[1] - 1, d[2]).getTime() : "",
    hasta: h ? new Date(h[0], h[1] - 1, h[2] + 1).getTime() - 1 : "",
  };
}

export function queryApi(filtros = {}) {
  return queryAlarmas({ ...filtros, ...fechasMs(filtros) });
}

export const filtrosActivos = (filtros = {}) => CLAVES_FILTRO.filter((k) => !vacio(filtros[k])).length;

// /comparar?ids=a,b: ids codificados, como máximo 8.
export function urlComparar(ids) {
  const lista = (ids ?? []).slice(0, MAX_COMPARAR);
  return lista.length ? `/comparar?ids=${lista.map(encodeURIComponent).join(",")}` : "/comparar";
}

// Por qué no se puede comparar con N elegidas; null si se puede.
export function motivoComparar(n) {
  if (n < MIN_COMPARAR) return `Elegí entre ${MIN_COMPARAR} y ${MAX_COMPARAR} alarmas para comparar.`;
  if (n > MAX_COMPARAR) return `Se comparan hasta ${MAX_COMPARAR} alarmas; quitá ${n - MAX_COMPARAR}.`;
  return null;
}

export const alternarId = (ids, id) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]);

export const paginasDe = (total) => (Number.isFinite(total) ? Math.max(1, Math.ceil(total / POR_PAGINA)) : null);

// Total con el conteo vencido (null): "Más de N" mientras haya otra página, y el número exacto en la última.
export function textoTotal(total, filas, pagina) {
  const n = Number.isFinite(total) ? total : (pagina - 1) * POR_PAGINA + filas;
  if (n === 0) return "Sin alarmas";
  const palabra = n === 1 ? "alarma" : "alarmas";
  return !Number.isFinite(total) && filas >= POR_PAGINA ? `Más de ${n} ${palabra}` : `${n} ${palabra}`;
}

// Lista agrupada (una fila por alarma de torre o de AP, GET /api/alarmas?agrupar=1).
// Atajos: chips que se prenden y apagan. En la URL de la página van como en la API, salvo `hoy`, que va como hoy=1 para
// que un enlace guardado siga diciendo «hoy» al día siguiente.
export const ATAJOS = [
  { clave: "hoy", etiqueta: "Hoy" },
  { clave: "activas", etiqueta: "Activas" },
  { clave: "sinReconocer", etiqueta: "Sin reconocer" },
  { clave: "criticas", etiqueta: "Críticas" },
  { clave: "ocultarTorreSinContacto", etiqueta: "Ocultar torres sin contacto", sinCantidad: true },
];
// Filtros de «Más filtros» y el buscador (q). `tipo` reemplaza a `clase`, que la lista agrupada rechaza.
export const CLAVES_VISTA = ["desde", "hasta", "red", "torre", "mac", "tipo", "causa", "estado", "q"];

const medianoche = (ahora) => {
  const d = new Date(ahora);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
};

// Milisegundos hasta la próxima medianoche local (siempre > 0): cuándo el atajo «Hoy» tiene que renovarse.
export const msHastaMedianoche = (ahora) => {
  const d = new Date(ahora);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime() - ahora;
};

// Atajos que la API recibe tal cual (todos menos hoy).
function ponerAtajos(q, atajos) {
  if (atajos.has("activas")) q.set("activas", "1");
  if (atajos.has("sinReconocer")) q.set("sinReconocer", "1");
  if (atajos.has("criticas")) q.set("gravedad", "critica");
  if (atajos.has("ocultarTorreSinContacto")) q.set("ocultarTorreSinContacto", "1");
}

function ponerFiltros(q, filtros, claves) {
  for (const k of claves) if (!vacio(filtros[k])) q.set(k, String(filtros[k]));
  if (!vacio(filtros.pagina) && Number(filtros.pagina) !== 1) q.set("pagina", String(filtros.pagina));
}

// Query de la API agrupada. `hoy` pone desde = 00:00 local; con un desde del formulario gana el más reciente.
export function paramsDeAtajos(atajos = new Set(), filtros = {}, ahora = Date.now()) {
  const q = new URLSearchParams({ agrupar: "1" });
  const fechas = fechasMs(filtros);
  let desde = fechas.desde === "" ? null : fechas.desde;
  if (atajos.has("hoy")) desde = Math.max(desde ?? -Infinity, medianoche(ahora));
  if (desde !== null) q.set("desde", String(desde));
  ponerAtajos(q, atajos);
  ponerFiltros(q, { ...filtros, desde: "", hasta: fechas.hasta }, CLAVES_VISTA);
  return q;
}

// "?..." de la URL de la página (fechas como AAAA-MM-DD, sin agrupar); "" si no hay nada.
export function queryPagina(atajos = new Set(), filtros = {}) {
  const q = new URLSearchParams();
  if (atajos.has("hoy")) q.set("hoy", "1");
  ponerAtajos(q, atajos);
  ponerFiltros(q, filtros, CLAVES_VISTA);
  const s = q.toString();
  return s ? `?${s}` : "";
}

// Atajos prendidos según la URL de la página o la query de la API (ahí `hoy` es un desde igual a la medianoche de hoy).
export function atajosDeUrl(search, ahora = Date.now()) {
  const p = new URLSearchParams(search);
  const s = new Set();
  const desde = p.get("desde");
  if (p.get("hoy") === "1" || (desde !== null && /^\d+$/.test(desde) && Number(desde) === medianoche(ahora))) s.add("hoy");
  if (p.get("activas") === "1") s.add("activas");
  if (p.get("sinReconocer") === "1") s.add("sinReconocer");
  if (p.get("gravedad") === "critica") s.add("criticas");
  if (p.get("ocultarTorreSinContacto") === "1") s.add("ocultarTorreSinContacto");
  return s;
}

// Filtros de la URL de la página: cada clave de CLAVES_VISTA y la página, "" si no vienen.
export function filtrosDeUrl(search) {
  const p = new URLSearchParams(search);
  return { ...Object.fromEntries(CLAVES_VISTA.map((k) => [k, p.get(k) ?? ""])), pagina: p.get("pagina") ?? "" };
}
