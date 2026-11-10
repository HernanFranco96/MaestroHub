// Aplica a la base los cambios del agrupador. El id del incidente viaja en su estado dentro del agrupador.
import { alarmaDeIncidente } from "../repos/eventos.js";

const incidentesDe = (estado) => [estado.red, ...Object.values(estado.torres)].filter(Boolean);

export const incidenteDeEvento = (estado, eventoId) => incidentesDe(estado).find((i) => i.eventoIds.includes(eventoId)) ?? null;

export function crearCambiosIncidente({ repos, logger }) {
  const buscar = (estado, c) => (c.alcance === "red" ? estado.red : estado.torres[String(c.clave)]);

  // Le pone id a los incidentes que abrieron esta ronda: mismo id si la ronda se reproduce.
  function ponerIds(cambios, ts, nuevo) {
    for (const c of cambios) {
      if (c.tipo === "abre") buscar(nuevo, c).id = `${c.alcance}|${c.clave}|${ts}`;
    }
  }

  async function abrir(c, ts, nuevo) {
    const inc = buscar(nuevo, c);
    const inicios = await repos.leerIniciosEventos(c.eventoIds);
    // Un AP que ya estaba caído no adelanta el inicio del incidente.
    const vistos = inicios.filter((e) => e.inicioIncierto !== true);
    const creado = await repos.crearIncidente({
      _id: inc.id, alcance: c.alcance, clave: c.clave,
      ...(c.rotulo ? { rotulo: c.rotulo } : {}),
      estado: "abierto", inicioTs: Math.min(ts, ...vistos.map((e) => e.inicioTs)),
      eventoIds: c.eventoIds, repeticiones: 1, fecha: new Date(ts),
    });
    await repos.asignarIncidente(c.eventoIds, inc.id);
    return creado ? repos.leerIncidente(inc.id) : null;
  }

  async function cerrar(c, ts, previo) {
    const inc = buscar(previo, c);
    if (!inc?.id) return null;
    const cerrado = await repos.cerrarIncidente(inc.id, { cierre: c.motivo ?? "recuperado", finTs: c.motivo ? ts : inc.ultimoCierreTs ?? ts });
    return cerrado ? repos.leerIncidente(inc.id) : null;
  }

  async function sumar(c, previo, nuevo) {
    const id = (buscar(nuevo, c) ?? buscar(previo, c))?.id;
    if (!id) return;
    await repos.sumarAIncidente(id, c.eventoIds);
    await repos.asignarIncidente(c.eventoIds, id);
    return repos.leerIncidente(id); // para publicar la alarma con la cantidad de AP y los eventos al día
  }

  // Un error en un cambio no impide aplicar los siguientes. Devuelve las alarmas a publicar.
  async function aplicar(cambios, ts, previo, nuevo) {
    ponerIds(cambios, ts, nuevo);
    const alarmas = [];
    for (const c of cambios) {
      try {
        let doc = null;
        if (c.tipo === "abre") doc = await abrir(c, ts, nuevo);
        else if (c.tipo === "cierra") doc = await cerrar(c, ts, previo);
        else doc = await sumar(c, previo, nuevo);
        if (doc) alarmas.push(alarmaDeIncidente(doc));
      } catch (err) {
        logger.error({ err, cambio: c.tipo, clave: c.clave }, "Motor: no se pudo aplicar el cambio de incidente");
      }
    }
    return alarmas;
  }

  // Recaída de un evento que sigue en su incidente: solo avisa si el incidente estaba reconocido.
  async function recaida(incidenteId, ts) {
    const previo = await repos.repetirEnIncidente(incidenteId, ts);
    if (previo !== "reconocido") return null;
    return alarmaDeIncidente(await repos.leerIncidente(incidenteId));
  }

  return { aplicar, recaida };
}
