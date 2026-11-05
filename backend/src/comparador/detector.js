// Detector de pérdida de clientes por AP. Máquina de estados pura: sin reloj, sin base, sin red.
// El tiempo sale de `muestra.ts` (ms epoch). El estado es JSON serializable y `evaluar` no lo muta.
import { mediana } from "./estadistica.js";
import { umbrales as umbralesIniciales } from "../config/umbrales.js";

export function estadoInicial() {
  return {
    ventana: [],          // últimas muestras válidas en línea: [{ ts, c }], sin eventos abiertos
    gradual: [],          // buffer aparte para la caída gradual
    falsas: 0,            // muestras enLinea:false seguidas
    primeraFalsaTs: null, // ts de la primera falsa de la racha
    ultimoTs: null,       // ts de la última muestra procesada (para detectar huecos largos)
    evento: null,         // { clase, inicioTs, referencia, recup, enLineaDesde }
    cerrado: null,        // último cierre "recuperado", para reabrir: { clase, inicioTs, referencia, finTs }
  };
}

const esCaida = (ref, c, u) => {
  const baja = ref - c;
  return ref > 0 && baja >= u.caidaMin && (baja / ref) * 100 >= u.caidaPct;
};

function esGradual(buf, u) {
  if (buf.length < u.ventanaGradual) return null;
  const v = buf.map((m) => m.c);
  const ini = mediana(v.slice(0, 5));
  const fin = mediana(v.slice(-5));
  if (!esCaida(ini, fin, u)) return null;
  for (let i = 1; i < v.length; i++) if (esCaida(v[i - 1], v[i], u)) return null; // hay salto brusco
  return ini;
}

export function evaluar(estadoPrevio, muestra, umbrales = umbralesIniciales) {
  const u = umbrales;
  const e = JSON.parse(JSON.stringify(estadoPrevio)); // copia: la entrada no se muta
  const cambios = [];

  // Sin dato confiable: se ignora por completo.
  if (muestra.hueco === true || muestra.enLinea == null || muestra.clientes == null) {
    return { estado: e, cambios };
  }
  const { ts, clientes: c } = muestra;

  // Hueco largo: se pierde la historia; un evento abierto sigue abierto con su referencia fija.
  if (e.ultimoTs != null && ts - e.ultimoTs > u.huecoReiniciaMs) {
    e.ventana = [];
    e.gradual = [];
    e.falsas = 0;
    e.primeraFalsaTs = null;
    if (e.evento) { e.evento.recup = 0; e.evento.enLineaDesde = null; }
  }
  e.ultimoTs = ts;

  if (e.cerrado && ts - e.cerrado.finTs > u.recaidaMs) e.cerrado = null;

  const cerrar = (cierre) => {
    const ev = e.evento;
    cambios.push({ tipo: "cierra", clase: ev.clase, inicioTs: ev.inicioTs, finTs: ts, referencia: ev.referencia, cierre });
    e.cerrado = cierre === "recuperado" ? { clase: ev.clase, inicioTs: ev.inicioTs, referencia: ev.referencia, finTs: ts } : null;
    e.evento = null;
    e.ventana = [];
    e.gradual = [];
  };

  // Abre un evento; si cierra "recuperado" hace menos de recaidaMs, lo reabre con la referencia original.
  const abrir = (clase, inicioTs, referencia, enLineaDesde) => {
    const k = e.cerrado;
    if (k && inicioTs - k.finTs <= u.recaidaMs) {
      cambios.push({ tipo: "reabre", clase, inicioTs: k.inicioTs, referencia: k.referencia });
      e.evento = { clase, inicioTs: k.inicioTs, referencia: k.referencia, recup: 0, enLineaDesde };
    } else {
      cambios.push({ tipo: "abre", clase, inicioTs, referencia });
      e.evento = { clase, inicioTs, referencia, recup: 0, enLineaDesde };
    }
    e.cerrado = null;
  };

  if (muestra.enLinea === false) {
    if (e.falsas === 0) e.primeraFalsaTs = ts;
    e.falsas += 1;
    if (e.evento) {
      e.evento.recup = 0;
      e.evento.enLineaDesde = null;
      if (e.evento.clase !== "ap_sin_contacto" && e.falsas >= u.muestrasSinContacto) {
        e.evento.clase = "ap_sin_contacto";
        cambios.push({ tipo: "reclasifica", clase: "ap_sin_contacto", inicioTs: e.evento.inicioTs, referencia: e.evento.referencia });
      }
    } else if (e.falsas >= u.muestrasSinContacto) {
      const ref = e.ventana.length >= u.minMuestras ? mediana(e.ventana.map((m) => m.c)) : null;
      abrir("ap_sin_contacto", e.primeraFalsaTs, ref, null);
    }
    return { estado: e, cambios };
  }

  // enLinea === true
  e.falsas = 0;
  e.primeraFalsaTs = null;

  if (e.evento) {
    const ev = e.evento;
    if (ev.enLineaDesde == null) ev.enLineaDesde = ts;
    const sube = ev.referencia == null || c >= (ev.referencia * u.recuperaPct) / 100;
    ev.recup = sube ? ev.recup + 1 : 0;
    if (ev.recup >= u.recuperaMuestras) cerrar("recuperado");
    else if (ts - ev.enLineaDesde >= u.sinRecuperacionMs) cerrar("sin_recuperacion");
    return { estado: e, cambios };
  }

  // Sin evento: se compara con la referencia previa y después se alimentan las ventanas.
  const ref = e.cerrado
    ? e.cerrado.referencia
    : e.ventana.length >= u.minMuestras ? mediana(e.ventana.map((m) => m.c)) : null;

  if (ref != null && esCaida(ref, c, u)) {
    abrir("clientes_en_linea", ts, ref, ts);
    return { estado: e, cambios };
  }

  const nuevo = { ts, c };
  e.ventana.push(nuevo);
  if (e.ventana.length > u.ventana) e.ventana.shift();
  e.gradual.push(nuevo);
  if (e.gradual.length > u.ventanaGradual) e.gradual.shift();

  const refGradual = esGradual(e.gradual, u);
  if (refGradual != null) abrir("gradual", e.gradual[0].ts, refGradual, ts);

  return { estado: e, cambios };
}
