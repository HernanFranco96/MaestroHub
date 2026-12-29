// Mensaje de Discord con los AP en 0 clientes. Función pura.
const MAX_APS = 20;      // el texto admite 4096 caracteres; los que no entran se cuentan al final
const MAX_TEXTO = 4096;
// Los nombres llegan de cnMaestro: sin esto un * o un _ cambiaría el formato del mensaje.
const plano = (t) => String(t).replace(/[\\*_~`|>[\]()#]/g, "\\$&");
const hora = new Intl.DateTimeFormat("es-AR", { timeZone: "America/Argentina/Buenos_Aires", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const TITULOS = { gradual: "Pérdida gradual hasta 0", golpe: "Caída de golpe a 0" };
const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;
const duracion = (ms) => {
  const min = Math.max(1, Math.round(ms / 60000));
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ""}`;
};
const detalleNodo = ({ total, cayeron }) => {
  if (total === 0) return "sin otros AP con clientes en el nodo para comparar";
  if (cayeron === 0) return total === 1 ? "el otro AP del nodo no cayó" : `los otros ${total} AP del nodo no cayeron`;
  return `también ${cayeron === 1 ? "cayó" : "cayeron"} ${cayeron} de los otros ${total} AP del nodo`;
};

// aps: [{ mac, nombre, torre, ceroDesde, modo, desde, duracionMs, nodo }]. url: dirección de Vigía para los enlaces, o vacía.
export function armarMensaje(aps, { url = "" } = {}) {
  const nombre = (a) => a.nombre || a.mac;
  const base = url.replace(/\/+$/, "");
  const torres = [...new Set(aps.map((a) => a.torre || "sin nodo"))];
  const titulo = aps.length === 1
    ? `${nombre(aps[0])} quedó en 0 clientes`
    : `${aps.length} AP en 0 clientes (${torres.length === 1 ? torres[0] : plural(torres.length, "nodo", "nodos")})`;
  const lineas = [];
  let lugar = MAX_APS;
  for (const modo of ["gradual", "golpe"]) {
    const grupo = aps.filter((a) => a.modo === modo)
      .sort((a, b) => (a.torre ?? "").localeCompare(b.torre ?? "") || nombre(a).localeCompare(nombre(b)));
    const visibles = grupo.slice(0, lugar);
    lugar -= visibles.length;
    if (!visibles.length) continue;
    lineas.push(`**${TITULOS[modo]}**`);
    for (const a of visibles) {
      const rotulo = base ? `[${plano(nombre(a))}](${base}/ap/${encodeURIComponent(a.mac)})` : plano(nombre(a));
      lineas.push(`${rotulo} · nodo ${plano(a.torre || "sin dato")} · en 0 desde ${hora.format(a.ceroDesde)}`);
      lineas.push(`Tenía ${plural(a.desde, "cliente", "clientes")}; ${modo === "gradual" ? `los perdió en ${duracion(a.duracionMs)}` : detalleNodo(a.nodo)}.`, "");
    }
  }
  if (aps.length > MAX_APS) lineas.push(`Y ${aps.length - MAX_APS} AP más.`);
  return { titulo: titulo.slice(0, 256), texto: lineas.join("\n").trimEnd().slice(0, MAX_TEXTO) };
}
