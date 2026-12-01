// Resumen del período para Reportes del NOC. Una lectura acotada de `alarmas_vista` (una fila chica por alarma, ~400 por
// mes) y la agregación en Node: sin $lookup ni lecturas de las colecciones pesadas.
import mongoose from "mongoose";
import { PRECEDENCIA } from "../alarmas/vista.js";

const MAX_TIME_MS = 5000;
const MAX_ALARMAS = 5000;
const TOPE_RANKING = 100;
const OFFSET_LOCAL_MS = 3 * 3600000; // America/Argentina/Buenos_Aires: UTC−3 todo el año, sin horario de verano
const col = () => mongoose.connection.db.collection("alarmas_vista");

const PROYECCION = {
  _id: 1, torre: 1, red: 1, macs: 1, inicioTs: 1, clientesPerdidos: 1, tipo: 1, motivo: 1, causa: 1,
  "aps.mac": 1, "aps.nombre": 1, "aps.antes": 1, "aps.ahora": 1, "aps.min": 1,
};

const esNumero = (x) => typeof x === "number" && Number.isFinite(x);
const rango = (clave) => { const i = PRECEDENCIA.indexOf(clave); return i < 0 ? PRECEDENCIA.length : i; };

// Moda de motivo; en empate gana el de mayor precedencia (misma tabla que la vista de la alarma).
function motivoFrecuente(cuenta) {
  if (!cuenta.size) return null;
  const [clave, { texto }] = [...cuenta.entries()].sort((a, b) => b[1].n - a[1].n || rango(a[0]) - rango(b[0]))[0];
  return { clave, texto };
}
function sumarMotivo(cuenta, motivo) {
  const clave = motivo?.clave ?? "sin_motivo";
  const previo = cuenta.get(clave);
  cuenta.set(clave, { texto: previo?.texto ?? motivo?.texto ?? null, n: (previo?.n ?? 0) + 1 });
}

const porNombre = (a, b) => String(a ?? "").localeCompare(String(b ?? ""));
// Alarmas desc, clientes desc y, para que el orden no dependa del de lectura, nombre/torre asc.
const porAlarmasYClientes = (campo) => (a, b) => b.alarmas - a.alarmas || b.clientesAfectados - a.clientesAfectados || porNombre(a[campo], b[campo]) || porNombre(a.mac, b.mac);
const conteos = (mapa, campo) => [...mapa].map(([k, n]) => ({ [campo]: k, n })).sort((a, b) => b.n - a.n || String(a[campo]).localeCompare(String(b[campo])));

export async function resumenPeriodo({ desde, hasta, red = null, excluidos = new Set(), maxAlarmas = MAX_ALARMAS }) {
  const filtro = { inicioTs: { $gte: desde, $lte: hasta }, prolongado: { $ne: true }, ...(red !== null ? { red } : {}) };
  // Se pide una de más para saber si el período superó el tope sin contarlo aparte.
  const leidas = await col().find(filtro, { projection: PROYECCION, sort: { inicioTs: -1 }, limit: maxAlarmas + 1, maxTimeMS: MAX_TIME_MS }).toArray();
  const truncado = leidas.length > maxAlarmas;
  const filas = truncado ? leidas.slice(0, maxAlarmas) : leidas;
  const fuera = new Set([...excluidos].map((m) => String(m).toUpperCase()));
  const excluido = (mac) => fuera.has(String(mac).toUpperCase());

  const totales = { alarmas: 0, clientesAfectados: 0, torres: 0, aps: 0, sinClasificar: 0 };
  const torres = new Map();
  const aps = new Map();
  const causas = new Map();
  const tipos = new Map();
  const horas = new Array(24).fill(0);

  for (const v of filas) {
    const macs = Array.isArray(v.macs) ? v.macs : [];
    // Una alarma solo de AP en la lista negra no existe para el NOC; si tiene otros AP, esos siguen contando.
    if (macs.length && macs.every(excluido)) continue;

    totales.alarmas++;
    if (esNumero(v.clientesPerdidos)) totales.clientesAfectados += v.clientesPerdidos;
    if (v.causa == null) totales.sinClasificar++; else causas.set(v.causa, (causas.get(v.causa) ?? 0) + 1);
    if (v.tipo != null) tipos.set(v.tipo, (tipos.get(v.tipo) ?? 0) + 1);
    horas[new Date(v.inicioTs - OFFSET_LOCAL_MS).getUTCHours()]++;

    const apsVisibles = (Array.isArray(v.aps) ? v.aps : []).filter((a) => a?.mac && !excluido(a.mac));

    if (v.torre != null) {
      const t = torres.get(v.torre) ?? { torre: v.torre, alarmas: 0, clientesAfectados: 0, macs: new Set(), motivos: new Map(), ultimaTs: 0 };
      t.alarmas++;
      if (esNumero(v.clientesPerdidos)) t.clientesAfectados += v.clientesPerdidos;
      for (const a of apsVisibles) t.macs.add(a.mac.toUpperCase());
      sumarMotivo(t.motivos, v.motivo);
      t.ultimaTs = Math.max(t.ultimaTs, v.inicioTs);
      torres.set(v.torre, t);
    }

    // Cada AP cuenta una vez por alarma, aunque la alarma sea de torre.
    const vistos = new Set();
    for (const a of apsVisibles) {
      const id = a.mac.toUpperCase();
      if (vistos.has(id)) continue;
      vistos.add(id);
      const x = aps.get(id) ?? { mac: a.mac, nombre: a.nombre || a.mac, torre: v.torre ?? null, alarmas: 0, clientesAfectados: 0, motivos: new Map(), ultimaTs: 0 };
      x.alarmas++;
      const perdidos = esNumero(a.antes) && (esNumero(a.min) || esNumero(a.ahora)) ? a.antes - (esNumero(a.min) ? a.min : a.ahora) : null;
      if (perdidos !== null) x.clientesAfectados += Math.max(0, perdidos); // un AP que sube no resta
      sumarMotivo(x.motivos, v.motivo);
      if (v.inicioTs >= x.ultimaTs) { x.ultimaTs = v.inicioTs; x.torre = v.torre ?? x.torre; if (a.nombre) x.nombre = a.nombre; }
      aps.set(id, x);
    }
  }

  totales.torres = torres.size;
  totales.aps = aps.size;
  return {
    desde, hasta, truncado, totales,
    torres: [...torres.values()]
      .map(({ macs, motivos, ...t }) => ({ ...t, aps: macs.size, motivo: motivoFrecuente(motivos) }))
      .sort(porAlarmasYClientes("torre")).slice(0, TOPE_RANKING),
    aps: [...aps.values()]
      .map(({ motivos, ...x }) => ({ ...x, motivo: motivoFrecuente(motivos) }))
      .sort(porAlarmasYClientes("nombre")).slice(0, TOPE_RANKING),
    causas: conteos(causas, "causa"),
    tipos: conteos(tipos, "tipo"),
    horas,
  };
}
