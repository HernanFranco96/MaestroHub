// Colección `alarmas_vista`: una fila chica por alarma (un incidente, o un evento suelto) para que las pantallas listen y
// filtren sin leer los documentos pesados de `alarmas`. _id = id de la unidad (incidente o evento). TTL de 1 año sobre `fecha`.
// Driver nativo, como los demás repos: toda lectura lleva límite y maxTimeMS.
import mongoose from "mongoose";
import { armarVista } from "../alarmas/vista.js";

const MAX_TIME_MS = 10000;
const MAX_TIME_LISTA_MS = 5000;
const MAX_ACTIVAS = 500;
const MAX_EVENTOS = 2000;
const MAX_TOTAL = 100000;
const ACTIVOS = ["abierto", "reconocido"];
const col = (nombre = "alarmas_vista") => mongoose.connection.db.collection(nombre);
// La lista negra no distingue mayúsculas (como enListaNegra / variantesMac de las rutas).
const mayus = (mac) => String(mac).toUpperCase();
const variantes = (macs) => [...new Set([...macs].flatMap((m) => [mayus(m), String(m).toLowerCase()]))];

export async function asegurarIndicesVistas() {
  const c = col();
  await c.createIndex({ inicioTs: -1 });
  await c.createIndex({ estado: 1, inicioTs: -1 });
  await c.createIndex({ gravedad: 1, inicioTs: -1 });
  await c.createIndex({ eventoIds: 1 });
  await c.createIndex({ fecha: 1 }, { expireAfterSeconds: 365 * 86400 });
}

// Id de la unidad que contiene a `id`: el incidente si es un evento que pertenece a uno que existe; si no, el mismo id.
export async function unidadDe(id) {
  const inc = await col("incidentes").findOne({ _id: id }, { projection: { _id: 1 }, maxTimeMS: MAX_TIME_MS });
  if (inc) return id;
  const ev = await col("eventos").findOne({ _id: id }, { projection: { incidenteId: 1 }, maxTimeMS: MAX_TIME_MS });
  if (!ev) return null;
  if (ev.incidenteId) {
    const padre = await col("incidentes").findOne({ _id: ev.incidenteId }, { projection: { _id: 1 }, maxTimeMS: MAX_TIME_MS });
    if (padre) return ev.incidenteId;
  }
  return id;
}

// Lo que pesa de un evento y la vista no usa. Sin esto, un incidente de 292 eventos (76 MB) tardaba 12 s en cada ronda y
// hacía saltear la siguiente.
const SIN_PESO = { "episodios.evidencia.clientes": 0, "episodios.evidencia.valores.serie": 0, "episodios.evidencia.posterior": 0 };

// La unidad y sus eventos, o null si no existe.
async function leerUnidad(id) {
  const inc = await col("incidentes").findOne({ _id: id }, { maxTimeMS: MAX_TIME_MS });
  if (inc) {
    const eventos = await col("eventos")
      .find({ _id: { $in: inc.eventoIds ?? [] } }, { projection: SIN_PESO, limit: MAX_EVENTOS, maxTimeMS: MAX_TIME_MS }).toArray();
    return { unidad: inc, eventos };
  }
  const ev = await col("eventos").findOne({ _id: id }, { projection: SIN_PESO, maxTimeMS: MAX_TIME_MS });
  return ev ? { unidad: ev, eventos: [ev] } : null;
}

// Solo lo que hace falta de las alarmas de estos eventos: nunca sus series. Devuelve { clasificaciones, minimos }:
// `minimos` es resumen.clientesMin por evento (la caída máxima de las cerradas). `usuario` es quien la reconoció (o, si nadie, quien
// la clasificó); `clasificadoPor`, quien la clasificó.
async function leerClasificaciones(ids) {
  const mapa = new Map();
  const minimos = new Map();
  if (!ids.length) return { clasificaciones: mapa, minimos };
  const filas = await col("alarmas")
    .find({ _id: { $in: ids } }, {
      projection: { "clasificacion.causa": 1, "clasificacion.usuario": 1, reconocidoPor: 1, "resumen.clientesMin": 1 }, limit: ids.length, maxTimeMS: MAX_TIME_MS,
    }).toArray();
  for (const a of filas) {
    const causa = a.clasificacion?.causa ?? null;
    const clasificadoPor = a.clasificacion?.usuario ?? null;
    const usuario = a.reconocidoPor ?? clasificadoPor;
    if (causa || usuario) mapa.set(a._id, { causa, usuario, clasificadoPor });
    if (a.resumen?.clientesMin != null) minimos.set(a._id, a.resumen.clientesMin);
  }
  return { clasificaciones: mapa, minimos };
}

async function contarApsDeTorre(torre, negros) {
  if (!torre) return null;
  return col("aps").countDocuments({ torre, _id: { $nin: variantes(negros) } }, { limit: MAX_EVENTOS, maxTimeMS: MAX_TIME_MS });
}

// Un AP activo sin dato en `clientesPorMac` está «desconocido»: se queda con lo que la vista ya tenía de esa MAC.
function mezclarClientes(clientesPorMac, previa) {
  const mezcla = new Map();
  for (const a of previa?.aps ?? []) if (a.ahora != null) mezcla.set(a.mac, a.ahora);
  if (clientesPorMac) for (const [mac, n] of clientesPorMac) if (n != null) mezcla.set(mac, n);
  return mezcla;
}

// La unidad se borró (retención, limpieza) pero su vista seguía activa: se cierra en vez de quedar «abierta» hasta el TTL de un año.
// Una vista ya cerrada no se toca.
async function cerrarHuerfana(id, ahora) {
  await col().updateOne(
    { _id: id, estado: { $in: ACTIVOS } },
    { $set: { estado: "cerrado", finTs: ahora ?? Date.now(), cierre: "unidad_borrada", actualizada: ahora ?? Date.now() } },
  );
}

// Rearma la vista de la unidad de cada id (evento o incidente) y la guarda. Devuelve cuántas escribió.
// `unidades`: ids que ya son de una unidad (los de idsActivos): no se resuelven con unidadDe.
export async function refrescarVistas({ ids, unidades: yaUnidades = [], clientesPorMac, excluidos = new Set(), ahora }) {
  const negros = new Set([...excluidos].map(mayus));
  const unidades = new Set(yaUnidades);
  for (const id of ids ?? []) {
    const u = await unidadDe(id);
    if (u) unidades.add(u);
    else await cerrarHuerfana(id, ahora);
    // Un evento que ya pertenece a un incidente no tiene vista propia.
    if (u && u !== id) await col().deleteOne({ _id: id });
  }
  let escritas = 0;
  // El total de AP de una torre se cuenta una vez por torre en cada llamada.
  const apsPorTorre = new Map();
  const apsDeTorre = (torre) => {
    if (!apsPorTorre.has(torre)) apsPorTorre.set(torre, contarApsDeTorre(torre, negros));
    return apsPorTorre.get(torre);
  };
  // El Set también recorre lo que se le agrega mientras se itera (el incidente de un evento que se sumó a uno).
  for (const id of unidades) {
    const leida = await leerUnidad(id);
    if (!leida) {
      await cerrarHuerfana(id, ahora);
      continue;
    }
    // Una vista activa de un evento que ya entró en un incidente: se borra y se rearma la del incidente.
    if (!Array.isArray(leida.unidad.eventoIds) && leida.unidad.incidenteId) {
      const padre = await col("incidentes").findOne({ _id: leida.unidad.incidenteId }, { projection: { _id: 1 }, maxTimeMS: MAX_TIME_MS });
      if (padre) {
        await col().deleteOne({ _id: id });
        unidades.add(padre._id);
        continue;
      }
    }
    const eventos = leida.eventos.filter((e) => !negros.has(mayus(e.mac)));
    if (!eventos.length) {
      await col().deleteOne({ _id: id });
      continue;
    }
    const { unidad } = leida;
    const incidente = Array.isArray(unidad.eventoIds);
    // Los eventos del incidente ya no tienen vista suelta.
    if (incidente) await col().deleteMany({ _id: { $in: eventos.map((e) => e._id), $ne: id } });
    const previa = await col().findOne({ _id: id }, { projection: { aps: 1 }, maxTimeMS: MAX_TIME_MS });
    // Un incidente de red no tiene torre: no se cuenta el total de AP de una torre cualquiera.
    const torre = incidente && unidad.alcance === "red"
      ? null
      : (incidente && unidad.alcance === "torre" ? unidad.clave : null) ?? eventos.find((e) => e.torre)?.torre ?? null;
    const { clasificaciones, minimos } = await leerClasificaciones(eventos.map((e) => e._id));
    const vista = armarVista({
      unidad: { ...unidad, ...(incidente ? { eventoIds: eventos.map((e) => e._id) } : {}) },
      eventos,
      clientesPorMac: mezclarClientes(clientesPorMac, previa),
      apsDeTorre: await apsDeTorre(torre),
      clasificaciones,
      minimos,
      ahora,
    });
    // Sin inicioTs válido (dato dañado) la vista no se podría ordenar ni expiraría: se usa el del primer evento o el momento actual.
    if (!Number.isFinite(vista.inicioTs)) {
      const propios = eventos.map((e) => e.inicioTs).filter(Number.isFinite);
      vista.inicioTs = propios.length ? Math.min(...propios) : (ahora ?? Date.now());
    }
    await col().replaceOne({ _id: id }, { ...vista, fecha: new Date(vista.inicioTs) }, { upsert: true });
    escritas++;
  }
  return escritas;
}

export async function idsActivos() {
  const filas = await col()
    .find({ estado: { $in: ACTIVOS } }, { projection: { _id: 1 }, limit: MAX_ACTIVAS, maxTimeMS: MAX_TIME_MS }).toArray();
  return filas.map((f) => f._id);
}

// Pide uno más que `limit` para saber si hay otra página. Orden por inicioTs (índice).
export async function listarVistas(filtro, { skip, limit }) {
  return col().find(filtro, { sort: { inicioTs: -1 }, skip, limit: limit + 1, maxTimeMS: MAX_TIME_LISTA_MS }).toArray();
}

// Total para la paginación (acotado: nunca cuenta más de MAX_TOTAL).
export const contarVistas = (filtro) => col().countDocuments(filtro, { limit: MAX_TOTAL, maxTimeMS: MAX_TIME_LISTA_MS });

export async function leerVistas(ids) {
  if (!ids?.length) return [];
  return col().find({ _id: { $in: ids } }, { limit: ids.length, maxTimeMS: MAX_TIME_MS }).toArray();
}

const MAX_VISTAS_MACS = 20000;

// Cuántas alarmas (no prolongadas) con inicio desde `desde` tuvo cada AP: una vez por vista aunque repita la MAC.
// Map<mac en mayúsculas, n>.
export async function contarAlarmasPorMac({ desde }) {
  const filas = await col()
    .find({ inicioTs: { $gte: desde }, prolongado: { $ne: true } }, { projection: { macs: 1 }, limit: MAX_VISTAS_MACS, maxTimeMS: MAX_TIME_LISTA_MS })
    .toArray();
  const mapa = new Map();
  for (const v of filas) {
    for (const mac of new Set((v.macs ?? []).map(mayus))) mapa.set(mac, (mapa.get(mac) ?? 0) + 1);
  }
  return mapa;
}

// MACs (en mayúsculas) con una vista abierta o reconocida, no prolongada.
export async function macsConAlarmaActiva() {
  const filas = await col()
    .find({ estado: { $in: ACTIVOS }, prolongado: { $ne: true } }, { projection: { macs: 1 }, limit: MAX_ACTIVAS, maxTimeMS: MAX_TIME_LISTA_MS })
    .toArray();
  return new Set(filas.flatMap((v) => (v.macs ?? []).map(mayus)));
}
