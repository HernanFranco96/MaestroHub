// Transiciones del estado de useApi, sin React: { url, datos, error, errorRecarga, ts }.
// `ts`: cuándo llegaron los datos vigentes. `errorRecarga`: una recarga falló pero se conservan los datos anteriores.
export const ESTADO_INICIAL = { url: null, datos: null, error: null, errorRecarga: null, ts: null };

export const alLlegar = (url, datos, ahora) => ({ url, datos, error: null, errorRecarga: null, ts: ahora });

// `conservar`: si ya había datos de esta misma url, un fallo no los borra; queda como errorRecarga. La primera carga
// (o un cambio de url) que falla sigue siendo `error`.
export function alFallar(estado, url, error, conservar) {
  if (conservar && estado.url === url && estado.datos != null) return { ...estado, errorRecarga: error };
  return { url, datos: null, error, errorRecarga: null, ts: null };
}

// Al pedir otra vez: no se tocan los datos ni el aviso de la recarga anterior hasta que llegue la respuesta.
export const alReintentar = (estado) => ({ ...estado, error: null });
