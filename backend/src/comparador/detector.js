// Detector de pérdida de clientes por AP. Máquina de estados pura: sin reloj, sin base, sin red.
// El tiempo sale de `muestra.ts` (ms epoch). El estado es JSON serializable y `evaluar` no lo muta.
import { mediana } from "./estadistica.js";
import { umbrales as umbralesIniciales } from "../config/umbrales.js";

export function estadoInicial() {
  return {
    ventana: [],          // últimas muestras válidas en línea: [{ ts, c }], sin eventos abiertos
    gradual: [],          // buffer aparte para la caída gradual
    lenta: [],            // pérdida lenta: medianas de bloques de 5 min ya cerrados [{ t, c }], hasta ~6,5 h
    lentaAbierto: null,   // bloque de 5 min en curso: { t, v: [clientes] }
    falsas: 0,            // muestras enLinea:false seguidas
    primeraFalsaTs: null, // ts de la primera falsa de la racha
    ultimoTs: null,       // ts de la última muestra procesada (para detectar huecos largos)
    ultimoEnLineaTs: null, // ts de la última muestra válida en línea: sin ella no se sabe cuándo empezó una caída
    evento: null,         // { clase, inicioTs, referencia, recup, enLineaDesde, vueltaTs }
    cerradoOperador: false, // el operador cerró su evento y sigue sin contacto: no se abre otro hasta verlo en línea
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

// Pérdida lenta (horas). El buffer gradual mira 10 min y una baja que lleva horas nunca entra; acá se resume cada AP en
// medianas de 5 min y se mira si en 1, 2, 4 o 6 h bajó lo mismo que pide una caída (caidaPct y caidaMin) sin ningún salto
// brusco entre bloques (ese lo toma el detector brusco). Referencia: mediana de los 30 min previos a la ventana.
const BLOQUE_MS = 5 * 60000;
const REF_LENTA_MS = 30 * 60000;
const VENTANAS_LENTAS_MS = [60, 120, 240, 360].map((m) => m * 60000);
const HISTORIA_LENTA_MS = VENTANAS_LENTAS_MS[VENTANAS_LENTAS_MS.length - 1] + REF_LENTA_MS + BLOQUE_MS;
const COBERTURA_LENTA = 0.6; // bloques con dato que tiene que tener la ventana

// Suma la muestra a su bloque; si empieza otro, cierra el anterior. Devuelve true si cerró un bloque.
function alimentarLenta(e, ts, c) {
  const t = Math.floor(ts / BLOQUE_MS) * BLOQUE_MS;
  let cerro = false;
  if (e.lentaAbierto && e.lentaAbierto.t !== t) {
    e.lenta.push({ t: e.lentaAbierto.t, c: mediana(e.lentaAbierto.v) });
    while (e.lenta.length && e.lenta[0].t < t - HISTORIA_LENTA_MS) e.lenta.shift();
    e.lentaAbierto = null;
    cerro = true;
  }
  if (!e.lentaAbierto) e.lentaAbierto = { t, v: [] };
  e.lentaAbierto.v.push(c);
  return cerro;
}

function esLenta(bloques, u) {
  if (bloques.length < 4) return null;
  const fin = bloques[bloques.length - 1].t;
  const actual = mediana(bloques.slice(-3).map((b) => b.c));
  for (const W of VENTANAS_LENTAS_MS) {
    const refs = bloques.filter((b) => b.t >= fin - W - REF_LENTA_MS && b.t <= fin - W);
    if (refs.length < 4) continue;
    const tramo = bloques.filter((b) => b.t > fin - W);
    if (tramo.length < (W / BLOQUE_MS) * COBERTURA_LENTA) continue;
    let brusco = false;
    for (let i = 1; i < tramo.length && !brusco; i++) brusco = esCaida(tramo[i - 1].c, tramo[i].c, u);
    if (brusco) continue;
    const referencia = mediana(refs.map((b) => b.c));
    if (esCaida(referencia, actual, u)) return { inicioTs: fin - W, referencia };
  }
  return null;
}

// sys.dnTime: se aceptan ms o s epoch; cualquier otra cosa no sirve.
export function dnTimeMs(v) {
  if (!Number.isFinite(v)) return null;
  if (v >= 1e12) return v;
  return v >= 1e9 ? v * 1000 : null;
}

// Una caída que no se vio empezar (primer contacto o hueco largo) es incierta, con o sin dnTime. El dnTime vale como
// inicio real si es anterior a la primera muestra falsa y posterior a la última vez que se vio el AP en línea.
function inicioSinContacto(e, muestra, u) {
  const previa = e.ultimoEnLineaTs ?? null;
  const incierto = previa === null || e.primeraFalsaTs - previa > u.huecoReiniciaMs;
  const dn = dnTimeMs(muestra.dnTime);
  const plausible = dn !== null && dn < e.primeraFalsaTs && (previa === null || dn >= previa);
  return { ...(plausible ? { inicioReal: dn } : {}), ...(incierto ? { inicioIncierto: true } : {}) };
}

export function evaluar(estadoPrevio, muestra, umbrales = umbralesIniciales) {
  const u = umbrales;
  const e = JSON.parse(JSON.stringify(estadoPrevio)); // copia: la entrada no se muta
  if (!Array.isArray(e.lenta)) e.lenta = []; // estado guardado antes de la pérdida lenta
  if (e.lentaAbierto === undefined) e.lentaAbierto = null;
  const cambios = [];

  // Sin dato confiable: se ignora por completo. La regla de AP sin contacto depende solo de enLinea,
  // asi que `clientes: null` solo se descarta en el camino en linea.
  if (muestra.hueco === true || muestra.enLinea == null || (muestra.enLinea === true && muestra.clientes == null)) {
    return { estado: e, cambios };
  }
  const { ts, clientes: c } = muestra;
  const previoTs = e.ultimoTs;

  // Hueco largo: se pierde la historia; un evento abierto sigue abierto con su referencia fija.
  if (e.ultimoTs != null && ts - e.ultimoTs > u.huecoReiniciaMs) {
    e.ventana = [];
    e.gradual = [];
    e.lenta = [];
    e.lentaAbierto = null;
    e.falsas = 0;
    e.primeraFalsaTs = null;
    if (e.evento) { e.evento.recup = 0; e.evento.enLineaDesde = null; e.evento.vueltaTs = null; }
  }
  e.ultimoTs = ts;

  if (e.cerrado && ts - e.cerrado.finTs > u.recaidaMs) e.cerrado = null;

  const cerrar = (cierre) => {
    const ev = e.evento;
    cambios.push({
      tipo: "cierra", clase: ev.clase, inicioTs: ev.inicioTs, finTs: ts, referencia: ev.referencia, cierre,
      enLineaDesde: ev.enLineaDesde, vueltaTs: ev.vueltaTs ?? ev.enLineaDesde, clientesAlCierre: c,
    });
    e.cerrado = cierre === "recuperado" ? { clase: ev.clase, inicioTs: ev.inicioTs, referencia: ev.referencia, finTs: ts } : null;
    e.evento = null;
    e.ventana = [];
    e.gradual = [];
    e.lenta = [];
    e.lentaAbierto = null;
  };

  // Abre un evento; si cierra "recuperado" hace menos de recaidaMs, lo reabre con el inicio original
  // y la `referencia` que decidio quien llama.
  const abrir = (clase, inicioTs, referencia, enLineaDesde, extra = {}) => {
    const k = e.cerrado;
    if (k && inicioTs - k.finTs <= u.recaidaMs) {
      cambios.push({ tipo: "reabre", clase, inicioTs: k.inicioTs, referencia, ...(extra.inicioIncierto ? { inicioIncierto: true } : {}) });
      e.evento = { clase, inicioTs: k.inicioTs, referencia, recup: 0, enLineaDesde };
    } else {
      cambios.push({ tipo: "abre", clase, inicioTs, referencia, ...extra });
      e.evento = { clase, inicioTs, referencia, recup: 0, enLineaDesde };
    }
    e.cerrado = null;
  };

  if (muestra.enLinea === false) {
    if (e.falsas === 0) e.primeraFalsaTs = ts;
    e.falsas += 1;
    if (e.cerradoOperador) return { estado: e, cambios };
    if (e.evento) {
      e.evento.recup = 0;
      e.evento.enLineaDesde = null;
      e.evento.vueltaTs = null;
      if (e.evento.clase !== "ap_sin_contacto" && e.falsas >= u.muestrasSinContacto) {
        e.evento.clase = "ap_sin_contacto";
        cambios.push({ tipo: "reclasifica", clase: "ap_sin_contacto", inicioTs: e.evento.inicioTs, referencia: e.evento.referencia });
      }
    } else if (e.falsas >= u.muestrasSinContacto) {
      const med = e.ventana.length >= u.minMuestras ? mediana(e.ventana.map((m) => m.c)) : null;
      abrir("ap_sin_contacto", e.primeraFalsaTs, e.cerrado?.referencia ?? med, null, inicioSinContacto(e, muestra, u));
    }
    return { estado: e, cambios };
  }

  // enLinea === true
  e.falsas = 0;
  e.primeraFalsaTs = null;
  e.ultimoEnLineaTs = ts;
  e.cerradoOperador = false;

  if (e.evento) {
    const ev = e.evento;
    if (ev.enLineaDesde == null) {
      ev.enLineaDesde = ts;
      // cnMaestro marca la vuelta en sys.dnTime; si cae entre la muestra anterior y esta, es el instante real.
      const dn = dnTimeMs(muestra.dnTime);
      ev.vueltaTs = dn !== null && dn <= ts && (previoTs == null || dn > previoTs) ? dn : ts;
    }
    const sube = ev.referencia == null || c >= (ev.referencia * u.recuperaPct) / 100;
    ev.recup = sube ? ev.recup + 1 : 0;
    if (ev.recup >= u.recuperaMuestras) cerrar("recuperado");
    else if (ts - ev.enLineaDesde >= u.sinRecuperacionMs) cerrar("sin_recuperacion");
    return { estado: e, cambios };
  }

  // Sin evento: se compara con la referencia previa y después se alimentan las ventanas.
  // Dentro de recaidaMs tras un cierre "recuperado" se mide contra la referencia original Y contra la
  // mediana de la ventana; si se cumple la original (no null) esa es la referencia, si no, la mediana.
  const orig = e.cerrado?.referencia ?? null;
  const med = e.ventana.length >= u.minMuestras ? mediana(e.ventana.map((m) => m.c)) : null;
  const ref = orig != null && esCaida(orig, c, u) ? orig : med != null && esCaida(med, c, u) ? med : null;

  if (ref != null) {
    abrir("clientes_en_linea", ts, ref, ts);
    return { estado: e, cambios };
  }

  const nuevo = { ts, c };
  e.ventana.push(nuevo);
  while (e.ventana.length > u.ventana) e.ventana.shift(); // también si se achicó el umbral en caliente
  e.gradual.push(nuevo);
  while (e.gradual.length > u.ventanaGradual) e.gradual.shift();

  const refGradual = esGradual(e.gradual, u);
  if (refGradual != null) {
    abrir("gradual", e.gradual[0].ts, e.cerrado?.referencia ?? refGradual, ts);
    return { estado: e, cambios };
  }

  if (alimentarLenta(e, ts, c)) {
    const lenta = esLenta(e.lenta, u);
    if (lenta) abrir("gradual", lenta.inicioTs, e.cerrado?.referencia ?? lenta.referencia, ts);
  }

  return { estado: e, cambios };
}
