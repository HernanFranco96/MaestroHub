// Avisa por Discord los AP en línea que quedan en 0 clientes. Recibe cada ronda después del motor. El envío va aparte de la
// ronda y ningún error llega al colector. El estado se guarda en la base: un reinicio no repite avisos ni pierde los pendientes.
import { evaluarCeros, marcarAvisados, pendientes } from "./ceros.js";
import { HISTORIA_MS, SIMULTANEO_MS, clasificar } from "./clasificar.js";
import { armarMensaje } from "./texto.js";
import loggerPorDefecto from "../config/logger.js";

export const PAUSA_MS = 180000; // entre un mensaje y el siguiente: los AP que caen en ese lapso van juntos
const REINTENTO_MAX_MS = 600000;

export function crearAvisador({ canal, repos, leerConfig, url = "", logger = loggerPorDefecto }) {
  let estado = null; // null hasta leer la base
  let proximoTs = 0;
  let fallas = 0;
  let envio = null;

  const guardar = (ts) => repos.guardarEstadoAvisos({ ts, aps: estado });

  // Suma a cada AP su nombre, su nodo y cómo cayó. Los AP de la lista negra no cuentan como parte del nodo.
  async function completar(lista, ts, esExcluido) {
    const identidades = await repos.leerIdentidades();
    const porMac = new Map(identidades.map((i) => [i._id, i]));
    const vecinos = (mac) => {
      const torre = porMac.get(mac)?.torre;
      return torre ? identidades.filter((i) => i.torre === torre && i._id !== mac && !esExcluido(i._id)).map((i) => i._id) : [];
    };
    const primero = Math.min(...lista.map((a) => a.ceroDesde));
    const [propias, delNodo] = await Promise.all([
      repos.leerSeriesAp(lista.map((a) => a.mac), primero - HISTORIA_MS, ts),
      repos.leerSeriesAp([...new Set(lista.flatMap((a) => vecinos(a.mac)))], primero - SIMULTANEO_MS, ts),
    ]);
    return lista.map((a) => ({
      ...a, nombre: porMac.get(a.mac)?.nombre, torre: porMac.get(a.mac)?.torre, ...clasificar(propias.get(a.mac) ?? [], a.ceroDesde, vecinos(a.mac).map((m) => delNodo.get(m) ?? [])),
    }));
  }

  async function avisar(lista, ts, esExcluido) {
    try {
      const aps = await completar(lista, ts, esExcluido);
      const descartados = aps.filter((a) => a.descarte);
      const enviar = aps.filter((a) => !a.descarte);
      if (descartados.length) {
        estado = marcarAvisados(estado, descartados);
        logger.info({ aps: descartados.map(({ mac, torre, desde, nodo, descarte }) => ({ mac, torre, desde, nodo, descarte })) }, "Avisos: AP en 0 clientes que no se avisan");
      }
      if (enviar.length) {
        await canal.enviar(armarMensaje(enviar, { url }));
        proximoTs = ts + PAUSA_MS;
        estado = marcarAvisados(estado, enviar);
        logger.info({ aps: enviar.map((a) => a.mac) }, "Avisos: mensaje de AP en 0 clientes enviado");
      }
      fallas = 0;
    } catch (err) {
      fallas++;
      proximoTs = ts + Math.min(60000 * 2 ** (fallas - 1), REINTENTO_MAX_MS);
      logger.error({ err, fallas, aps: lista.length }, "Avisos: no se pudo enviar el mensaje; se reintenta");
    }
    await guardar(ts).catch((err) => logger.error({ err }, "Avisos: no se pudo guardar el estado"));
  }

  // salud: la que devolvió el motor para esta ronda; sin ella la ronda no se evaluó. En duda se anota pero no se avisa.
  async function procesar(ronda, salud) {
    if (ronda?.hueco || ronda?.salteada || (salud !== "normal" && salud !== "duda_cnmaestro")) return;
    try {
      const { ts } = ronda;
      estado ??= (await repos.leerEstadoAvisos())?.aps ?? {};
      const excluidos = new Set(((await leerConfig()).excluidos ?? []).map((m) => m.toUpperCase()));
      const esExcluido = (mac) => excluidos.has(mac.toUpperCase());
      const r = evaluarCeros(estado, ronda, esExcluido);
      estado = r.estado;
      if (r.cambio) await guardar(ts);
      if (salud !== "normal" || envio || ts < proximoTs) return;
      const lista = pendientes(estado, ts);
      if (lista.length) envio = avisar(lista, ts, esExcluido).finally(() => { envio = null; });
    } catch (err) {
      logger.error({ err }, "Avisos: falló revisar los AP en 0 clientes");
    }
  }

  return { procesar, esperar: async () => { await envio; } };
}

// Envuelve a quien procesa la ronda: el avisador corre después y no cambia lo que devuelve.
export const rondaConAvisos = (procesar, avisador) => (avisador
  ? async (ronda) => {
    const r = await procesar(ronda);
    await avisador.procesar(ronda, r?.salud);
    return r;
  }
  : procesar);
