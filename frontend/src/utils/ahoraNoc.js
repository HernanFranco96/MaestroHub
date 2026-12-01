// Funciones puras de la pantalla Ahora del NOC: franja de estado, variación de clientes y alarma elegida.
const esNum = (v) => typeof v === "number" && Number.isFinite(v);
const miles = new Intl.NumberFormat("es-AR");
export const formatoMiles = (n) => miles.format(n);

// Variación (%) de clientes en la grilla de la última hora: suma de la última columna con datos contra la primera.
// Una columna "con datos" tiene al menos un AP con número. null si no hay dos columnas para comparar o la base es 0.
export function variacionHora(grilla) {
  const filas = grilla?.filas ?? [];
  const largo = grilla?.pasos?.length ?? 0;
  const sumas = [];
  for (let i = 0; i < largo; i++) {
    let suma = null;
    for (const f of filas) {
      const v = f.valores?.[i];
      if (esNum(v)) suma = (suma ?? 0) + v;
    }
    if (suma !== null) sumas.push(suma);
  }
  if (sumas.length < 2 || sumas[0] === 0) return null;
  return Math.round(((sumas.at(-1) - sumas[0]) / sumas[0]) * 100);
}

// Una sola frase para la franja (y para el lector de pantalla). Crítico si alguna alarma es crítica.
// error: el servidor no pudo leer las alarmas activas; la lista vacía no significa «sin pérdidas».
export function fraseEstado(alarmasActivas, { error = false } = {}) {
  const lista = Array.isArray(alarmasActivas) ? alarmasActivas : [];
  if (!lista.length && error) return { nivel: "atencion", texto: "No se pudieron leer las alarmas activas" };
  if (!lista.length) return { nivel: "bien", texto: "Sin pérdidas de clientes" };
  const n = lista.length;
  const conDato = lista.filter((a) => esNum(a.clientesPerdidos));
  const perdidos = conDato.reduce((s, a) => s + a.clientesPerdidos, 0);
  const alarmas = `${n} ${n === 1 ? "alarma activa" : "alarmas activas"}`;
  const clientes = conDato.length ? ` · ${formatoMiles(perdidos)} ${perdidos === 1 ? "cliente perdido" : "clientes perdidos"}` : "";
  return { nivel: lista.some((a) => a.gravedad === "critica") ? "critico" : "atencion", texto: `${alarmas}${clientes}` };
}

// Id de la alarma a mostrar: la de la URL si está en la lista (también si la URL trae un evento que ahora es parte de un
// incidente); si no, la primera (la más grave). null sin alarmas.
export function elegida(alarmasActivas, idEnUrl) {
  const lista = Array.isArray(alarmasActivas) ? alarmasActivas : [];
  if (idEnUrl) {
    const propia = lista.find((a) => a.id === idEnUrl) ?? lista.find((a) => a.eventoIds?.includes(idEnUrl));
    if (propia) return propia.id;
  }
  return lista[0]?.id ?? null;
}

// La alarma que pide la URL y ya no está activa (se cerró, o nunca existió): su id, o null si no hay nada que avisar.
// `cargadas` en false (todavía sin foto, o la lectura de activas falló) nunca avisa: la lista vacía no prueba nada.
export function alarmaPerdida(alarmasActivas, idEnUrl, cargadas = true) {
  if (!idEnUrl || !cargadas || !Array.isArray(alarmasActivas)) return null;
  const esta = alarmasActivas.some((a) => a.id === idEnUrl || a.eventoIds?.includes(idEnUrl));
  return esta ? null : idEnUrl;
}

// Con alarmas activas, cada ronda con datos pide la foto de nuevo para que «antes → ahora» siga al día;
// sin alarmas las rondas solo aplican su delta. Si la última foto no pudo leer las activas (errorActivas), también reintenta.
export const rondaPideRecarga = (alarmasActivas, ronda, errorActivas = false) =>
  ((Array.isArray(alarmasActivas) && alarmasActivas.length > 0) || errorActivas === true)
  && Boolean(ronda) && typeof ronda === "object" && ronda.hueco !== true;
