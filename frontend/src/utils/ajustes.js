// Ajustes: textos, conversión de unidades (minutos <-> milisegundos) y validación del formulario. Todo puro.
// El servidor valida de nuevo y es quien manda; aquí se evita ir a buscar un error que ya se puede ver.
const MIN = 60000;
export const MAX_EXCLUIDOS = 500;
// Clases de los campos de texto; el borde rojo marca el que tiene error.
export const CLASE_CAMPO = "campo";
export const borde = (error) => (error ? "border-critico" : "border-borde");
const MAC_RE = /^[0-9A-F]{2}(:[0-9A-F]{2}){5}$/;

// min y max están en la unidad que ve la persona. escala: cuántos ms vale una unidad (solo los tiempos).
const pct = (clave, etiqueta, efecto, min = 1, max = 100) => ({ clave, etiqueta, unidad: "%", min, max, escala: 1, efecto });
const num = (clave, etiqueta, unidad, efecto, min, max) => ({ clave, etiqueta, unidad, min, max, escala: 1, efecto });
const tiempo = (clave, etiqueta, efecto, min, max) => ({ clave, etiqueta, unidad: "min", min, max, escala: MIN, efecto });

export const GRUPOS = [
  { titulo: "Detección de caídas", campos: [
  pct("caidaPct", "Caída mínima de clientes", "Un AP genera un evento cuando sus clientes bajan al menos este porcentaje respecto de su valor normal. Más bajo avisa más y con más falsas alarmas."),
  num("caidaMin", "Clientes que deben perderse", "clientes", "Además del porcentaje, la caída debe ser de al menos esta cantidad de clientes. Evita eventos en AP con pocos clientes.", 1, 100),
  num("ventana", "Muestras para el valor normal", "muestras", "Cuántas muestras (una cada 30 s) se usan para calcular el valor normal de cada AP. Más muestras dan un valor más estable y más lento de adaptarse.", 3, 20),
  num("minMuestras", "Muestras mínimas para evaluar", "muestras", "Un AP no se evalúa hasta reunir esta cantidad de muestras. No puede superar las muestras para el valor normal.", 2, 20),
  num("ventanaGradual", "Muestras para caídas graduales", "muestras", "Cuántas muestras se miran para detectar una caída lenta, sin un salto brusco. Más muestras detectan caídas más lentas.", 10, 40),
  ]},
  { titulo: "Cierre y recaída", campos: [
  pct("recuperaPct", "Recuperación para cerrar", "Un evento se cierra cuando el AP vuelve a este porcentaje de su valor normal. Debe ser mayor que lo que queda tras una caída (100 menos la caída mínima); si no, el evento se cerraría enseguida sin haberse recuperado."),
  num("recuperaMuestras", "Muestras seguidas para cerrar", "muestras", "Cuántas muestras seguidas deben estar recuperadas para cerrar el evento. Más muestras cierran más tarde pero con más seguridad.", 1, 20),
  tiempo("sinRecuperacionMs", "Cierre si no se recupera", "Si el AP está en línea pero no recupera sus clientes en este tiempo, el evento se cierra como sin recuperación.", 10, 1440),
  tiempo("recaidaMs", "Ventana de recaída", "Si el AP vuelve a caer dentro de este tiempo tras cerrarse, se reabre el mismo evento en lugar de crear uno nuevo.", 1, 360),
  ]},
  { titulo: "Sin contacto y huecos", campos: [
  num("muestrasSinContacto", "Muestras sin contacto para avisar", "muestras", "Cuántas muestras seguidas sin contacto se esperan antes de abrir el evento. Una sola muestra suele ser un fallo pasajero de lectura.", 1, 10),
  tiempo("huecoReiniciaMs", "Hueco que reinicia la historia", "Si faltan datos de un AP durante este tiempo, se descarta su historia reciente y el valor normal se vuelve a calcular.", 1, 60),
  ]},
  { titulo: "Incidentes", campos: [
  num("incidenteTorreAps", "AP de una torre para un incidente", "AP", "Cuántos AP de la misma torre deben caer a la vez para agruparlos en un incidente de torre.", 2, 50),
  tiempo("incidenteCierreMs", "Cierre de un incidente", "Tiempo que debe pasar desde el último evento cerrado para dar por terminado un incidente.", 1, 120),
  pct("redPct", "Porcentaje de la red para un incidente de red", "Si caen a la vez más de este porcentaje de los AP, en más de una torre, se agrupan como un incidente de toda la red.", 5, 100),
  ]},
  { titulo: "Confiabilidad de los datos", campos: [
  pct("dudaCnMaestroPct", "Sin contacto simultáneo que hace dudar de cnMaestro", "Si pasan a sin contacto a la vez más de este porcentaje de los AP, se anota la duda de una posible falla de cnMaestro o de su enlace.", 10, 100),
  pct("cegueraCaidaPct", "Faltante de AP que invalida la ronda", "Si en una ronda faltan más de este porcentaje de los AP conocidos, la ronda no se evalúa y queda como hueco: no cuenta como caída.", 10, 100),
  ]},
];
export const CAMPOS = GRUPOS.flatMap((g) => g.campos);
// Secciones de la pantalla (spec «Ajustes»): qué claves van en cada una y si arranca plegada. Un umbral que ninguna
// sección nombra cae en «Otros»: así un campo nuevo del servidor nunca queda sin poder editarse.
export const SECCIONES = [
  { titulo: "Caídas bruscas", claves: ["caidaPct", "caidaMin", "ventana", "minMuestras"] },
  { titulo: "Pérdida progresiva", claves: ["ventanaGradual"],
    nota: "Además de esta ventana corta, Vigía mira bloques de 5 min en ventanas de 1 a 6 h con los mismos porcentaje y mínimo." },
  { titulo: "Recuperación", claves: ["recuperaPct", "recuperaMuestras", "sinRecuperacionMs", "recaidaMs"] },
  { titulo: "Sin contacto", claves: ["muestrasSinContacto", "huecoReiniciaMs"], plegada: true },
  { titulo: "Torres y red", claves: ["incidenteTorreAps", "incidenteCierreMs", "redPct", "dudaCnMaestroPct", "cegueraCaidaPct"], plegada: true },
];

// -> [{ titulo, nota?, plegada?, campos }] sin secciones vacías; los campos sin sección van al final en «Otros».
export function agruparCampos(campos = CAMPOS, secciones = SECCIONES) {
  const usadas = new Set(secciones.flatMap((s) => s.claves));
  const porClave = new Map(campos.map((c) => [c.clave, c]));
  const salida = secciones
    .map(({ claves, ...resto }) => ({ ...resto, campos: claves.map((k) => porClave.get(k)).filter(Boolean) }))
    .filter((s) => s.campos.length);
  const otros = campos.filter((c) => !usadas.has(c.clave));
  if (otros.length) salida.push({ titulo: "Otros", campos: otros });
  return salida;
}

const CAMPO = Object.fromEntries(CAMPOS.map((c) => [c.clave, c]));
export const CLAVES = CAMPOS.map((c) => c.clave);

const unidadTexto = (c) => (c.unidad === "min" ? " minutos" : "");
const textoRango = (min, max, c) => `Debe estar entre ${min} y ${max}${c ? unidadTexto(c) : ""}.`;
const leerEntero = (t) => (typeof t === "string" && /^\d{1,9}$/.test(t.trim()) ? Number(t.trim()) : null);

// Lo que se ve en pantalla difiere de lo guardado (para avisar antes de salir).
export const hayCambios = (form, config) => JSON.stringify(form) !== JSON.stringify(aFormulario(config));

export function aFormulario(config) {
  const campos = {};
  for (const c of CAMPOS) campos[c.clave] = String((config.umbrales?.[c.clave] ?? 0) / c.escala);
  const modelos = Object.entries(config.porModelo ?? {}).map(([modelo, v]) => ({
    modelo, caidaPct: v.caidaPct == null ? "" : String(v.caidaPct), caidaMin: v.caidaMin == null ? "" : String(v.caidaMin),
  }));
  // excluidos: la lista negra, como lista de MAC (se edita con el selector de Ajustes).
  return { campos, modelos, excluidos: [...(config.excluidos ?? [])] };
}

function leerUmbrales(campos, errores) {
  const u = {};
  for (const c of CAMPOS) {
    const n = leerEntero(campos[c.clave]);
    if (n === null) errores[`umbrales.${c.clave}`] = "Debe ser un número entero, sin decimales ni letras.";
    else if (n < c.min || n > c.max) errores[`umbrales.${c.clave}`] = textoRango(c.min, c.max, c);
    else u[c.clave] = n * c.escala;
  }
  const { caidaPct, recuperaPct, ventana, minMuestras } = u;
  if (!errores["umbrales.recuperaPct"] && !errores["umbrales.caidaPct"] && recuperaPct <= 100 - caidaPct) {
    errores["umbrales.recuperaPct"] = `Debe ser mayor que ${100 - caidaPct}: con una caída de ${caidaPct} % queda el ${100 - caidaPct} % y el evento se cerraría enseguida, sin haberse recuperado.`;
  }
  if (!errores["umbrales.minMuestras"] && !errores["umbrales.ventana"] && minMuestras > ventana) {
    errores["umbrales.minMuestras"] = `No puede superar las muestras para el valor normal (${ventana}).`;
  }
  return u;
}

function leerModelos(filas, errores) {
  const porModelo = {};
  filas.forEach((f, i) => {
    const nombre = f.modelo.trim();
    if (!nombre && !f.caidaPct.trim() && !f.caidaMin.trim()) return;
    if (!nombre) errores[`modelo.${i}.modelo`] = "Falta el nombre del modelo, tal como lo informa el AP.";
    else if (nombre.length > 100 || nombre === "__proto__") errores[`modelo.${i}.modelo`] = "Nombre de modelo no válido.";
    else if (Object.hasOwn(porModelo, nombre)) errores[`modelo.${i}.modelo`] = "Modelo repetido: déjalo en una sola fila.";
    const propio = {};
    for (const k of ["caidaPct", "caidaMin"]) {
      if (!f[k].trim()) continue;
      const n = leerEntero(f[k]);
      if (n === null) errores[`modelo.${i}.${k}`] = "Debe ser un número entero, sin decimales ni letras.";
      else if (n < 1 || n > 100) errores[`modelo.${i}.${k}`] = textoRango(1, 100);
      else propio[k] = n;
    }
    if (nombre && !f.caidaPct.trim() && !f.caidaMin.trim()) errores[`modelo.${i}.caidaPct`] = "Completa al menos uno de los dos valores.";
    if (!errores[`modelo.${i}.modelo`] && Object.keys(propio).length) porModelo[nombre] = propio;
  });
  return porModelo;
}

function leerExcluidos(lista, errores) {
  const piezas = (Array.isArray(lista) ? lista : []).map((p) => String(p).trim().toUpperCase());
  const malas = [...new Set(piezas.filter((p) => !MAC_RE.test(p)))];
  const unicas = [...new Set(piezas.filter((p) => MAC_RE.test(p)))];
  if (malas.length) errores.excluidos = `Estas entradas no son MAC válidas (formato AA:BB:CC:DD:EE:FF): ${malas.slice(0, 5).join(", ")}${malas.length > 5 ? "…" : ""}.`;
  else if (unicas.length > MAX_EXCLUIDOS) errores.excluidos = `Como máximo ${MAX_EXCLUIDOS} equipos; hay ${unicas.length}.`;
  return unicas;
}

// -> { errores: { campo: mensaje }, cuerpo }. cuerpo es null si hay errores.
export function validarFormulario(form) {
  const errores = {};
  const umbrales = leerUmbrales(form.campos, errores);
  const porModelo = leerModelos(form.modelos, errores);
  const excluidos = leerExcluidos(form.excluidos, errores);
  return { errores, cuerpo: Object.keys(errores).length ? null : { umbrales, porModelo, excluidos } };
}

// Errores [{campo, mensaje}] del servidor -> { campoDelFormulario: mensaje }. Lo que no tiene campo va en `general`.
export function erroresDeServidor(lista, form) {
  const salida = {};
  const poner = (k, m) => { salida[k] = salida[k] ? `${salida[k]} ${m}` : m; };
  for (const { campo, mensaje } of Array.isArray(lista) ? lista : []) {
    let m;
    if ((m = /^umbrales\.(\w+)$/.exec(campo))) {
      const c = CAMPO[m[1]];
      poner(campo, c?.unidad === "min" && /entre/.test(mensaje) ? textoRango(c.min, c.max, c) : mensaje);
    } else if ((m = /^porModelo\.(.+)\.(caidaPct|caidaMin)$/.exec(campo))) {
      const i = form.modelos.findIndex((f) => f.modelo.trim() === m[1]);
      poner(i >= 0 ? `modelo.${i}.${m[2]}` : "general", mensaje);
    } else if (/^porModelo(\.|$)/.test(campo)) poner("modelos", mensaje);
    else if (/^excluidos(\[\d+\])?$/.test(campo)) poner("excluidos", mensaje);
    else poner("general", campo ? `${campo}: ${mensaje}` : mensaje);
  }
  return salida;
}

const valorTexto = (clave, v) => {
  const c = CAMPO[clave];
  return c?.unidad === "min" ? `${v / c.escala} min` : c?.unidad === "%" ? `${v} %` : `${v}`;
};

// Frases para el historial: qué cambió, con etiquetas y unidades de la pantalla.
export function describirCambio({ antes, despues } = {}) {
  const lineas = [];
  for (const k of CLAVES) {
    const d = despues?.umbrales?.[k];
    if (d === undefined) continue;
    lineas.push(`${CAMPO[k].etiqueta}: de ${valorTexto(k, antes?.umbrales?.[k])} a ${valorTexto(k, d)}`);
  }
  if (despues?.porModelo) {
    const lista = despues.porModelo.map((m) => m.modelo);
    lineas.push(`Umbrales por modelo: ${lista.length ? lista.join(", ") : "ninguno"}`);
  }
  if (despues?.excluidos) {
    const antesL = new Set(antes?.excluidos ?? []);
    const despuesL = new Set(despues.excluidos);
    const mas = [...despuesL].filter((m) => !antesL.has(m)).length;
    const menos = [...antesL].filter((m) => !despuesL.has(m)).length;
    lineas.push(`Lista negra: ${mas} agregados, ${menos} quitados (ahora ${despuesL.size})`);
  }
  return lineas.length ? lineas : ["Sin detalle del cambio."];
}

export function fechaHora(ts) {
  const d = new Date(ts);
  const dos = (n) => String(n).padStart(2, "0");
  return `${dos(d.getDate())}/${dos(d.getMonth() + 1)}/${d.getFullYear()} ${dos(d.getHours())}:${dos(d.getMinutes())}`;
}
