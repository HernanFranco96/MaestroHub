// Qué AP en línea se quedaron en 0 clientes. Funciones puras: sin reloj, base ni red; el tiempo sale de `ts` (ms epoch).
// Va aparte del detector: ese exige perder caidaMin clientes, y un AP de 1 a 4 que queda en 0 no llega a ese mínimo.
export const ESPERA_MS = 120000;  // tiempo en 0 antes de avisar
export const REARME_MS = 600000;  // con clientes de corrido antes de poder avisar otra vez: un AP que va y viene avisa una vez

// estado: { [mac]: { ceroDesde, corte, avisado, conDesde } }. Un AP que nunca se vio con clientes no entra.
// corte: se perdió el contacto con el AP. Mientras no vuelva a tener clientes su 0 es la secuela del corte (los clientes tardan
// en reconectarse) y no se avisa. No muta lo que recibe.
export function evaluarCeros(previo, { ts, aps }, esExcluido = () => false) {
  const estado = { ...previo };
  let cambio = false;
  const poner = (mac, antes, e) => {
    if (!antes || Object.keys(e).some((k) => antes[k] !== e[k])) { estado[mac] = e; cambio = true; }
  };
  for (const ap of aps) {
    const e = estado[ap.mac];
    if (esExcluido(ap.mac)) {
      if (e) { delete estado[ap.mac]; cambio = true; }
      continue;
    }
    if (ap.enLinea === true && ap.clientesOnline > 0) {
      const conDesde = e?.conDesde ?? ts;
      poner(ap.mac, e, { ceroDesde: null, corte: false, avisado: Boolean(e?.avisado) && ts - conDesde < REARME_MS, conDesde });
    } else if (e && ap.enLinea === false) {
      poner(ap.mac, e, { ...e, ceroDesde: null, corte: true, conDesde: null });
    } else if (e && !e.corte && ap.enLinea === true && ap.clientesOnline === 0) {
      poner(ap.mac, e, { ...e, ceroDesde: e.ceroDesde ?? ts, conDesde: null });
    }
  }
  return { estado, cambio };
}

// Los que ya cumplieron la espera y todavía no se avisaron.
export const pendientes = (estado, ts) =>
  Object.entries(estado)
    .filter(([, e]) => e.ceroDesde != null && !e.avisado && ts - e.ceroDesde >= ESPERA_MS)
    .map(([mac, e]) => ({ mac, ceroDesde: e.ceroDesde }));

// Marca los ya resueltos (enviados o descartados), aunque se hayan recuperado mientras tanto.
export function marcarAvisados(estado, lista) {
  const nuevo = { ...estado };
  for (const { mac } of lista) if (nuevo[mac]) nuevo[mac] = { ...nuevo[mac], avisado: true };
  return nuevo;
}
