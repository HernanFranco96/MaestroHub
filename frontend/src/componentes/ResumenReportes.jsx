import { useId, useState } from "react";
import { Link } from "react-router-dom";
import BotonPedido, { ErrorArmarPedido } from "./BotonPedido.jsx";
import CargaApi from "./CargaApi.jsx";
import Cifra from "./Cifra.jsx";
import DialogoPedido from "./DialogoPedido.jsx";
import { useApi } from "../hooks/useApi.js";
import { usePedido } from "../hooks/usePedido.js";
import { etiquetaCausa } from "../utils/alarma.js";
import { ETIQUETA_TIPO } from "../utils/alarmasNoc.js";
import { fechaInput } from "../utils/reportes.js";
import {
  PERIODOS, enlaceAlarmas, fechaCorta, filasHoras, filasReparto,
  AVISO_TRUNCADO, NOTA_PROLONGADAS, fechaConAnio, filasVisibles, miles, porcentaje, rangoDeEstado, redesDeAps, textoMotivo, TOPE_VISIBLE, urlResumen,
} from "../utils/resumenReportes.js";

const CAMPO = "min-h-11 rounded border border-borde bg-fondo px-2 text-texto sm:min-h-9";
const BOTON = "inline-flex min-h-11 items-center gap-1.5 rounded border border-borde px-3 text-sm hover:bg-fondo sm:min-h-9";
const plural = (n, uno, varios) => `${miles(n)} ${n === 1 ? uno : varios}`;

function Personalizado({ estado, ahora, irA }) {
  const [fechas, setFechas] = useState({ desde: estado.desde, hasta: estado.hasta });
  const hoy = fechaInput(ahora);
  const enviar = (e) => {
    e.preventDefault();
    irA({ periodo: "personalizado", desde: fechas.desde, hasta: fechas.hasta });
  };
  return (
    <form onSubmit={enviar} className="mt-3 flex flex-wrap items-end gap-3">
      <div className="flex flex-col gap-1">
        <label htmlFor="res-desde" className="text-sm text-secundario">Desde</label>
        <input id="res-desde" type="date" required max={hoy} value={fechas.desde} onChange={(e) => setFechas((f) => ({ ...f, desde: e.target.value }))} className={CAMPO} />
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor="res-hasta" className="text-sm text-secundario">Hasta</label>
        <input id="res-hasta" type="date" required max={hoy} value={fechas.hasta} onChange={(e) => setFechas((f) => ({ ...f, hasta: e.target.value }))} className={CAMPO} />
      </div>
      <button type="submit" className={BOTON}>Ver período</button>
      <p className="text-sm text-secundario">Máximo 90 días.</p>
    </form>
  );
}

function Filtros({ estado, rango, ahora, redes, irA }) {
  const idRed = useId();
  const elegir = (clave) => {
    // Personalizado arranca con el período que se está viendo, así siempre hay fechas válidas.
    if (clave === "personalizado") {
      const r = rango.error ? rangoDeEstado({ periodo: "7d" }, ahora) : rango;
      irA({ periodo: clave, desde: fechaInput(r.desde), hasta: fechaInput(r.hasta) });
    } else irA({ periodo: clave });
  };
  const listaRedes = estado.red && !redes.includes(estado.red) ? [estado.red, ...redes] : redes;
  return (
    <div className="mt-4">
      <div className="flex flex-wrap items-center gap-3">
        <div role="group" aria-label="Período" className="inline-flex flex-wrap overflow-hidden rounded border border-borde">
          {PERIODOS.map((p) => (
            <button key={p.clave} type="button" aria-pressed={estado.periodo === p.clave} onClick={() => elegir(p.clave)}
              className={`min-h-11 border-l border-borde px-3 text-sm first:border-l-0 sm:min-h-9 ${estado.periodo === p.clave ? "bg-texto font-semibold text-fondo" : "hover:bg-tarjeta"}`}>
              {p.texto}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <label htmlFor={idRed} className="text-sm text-secundario">Red</label>
          <select id={idRed} value={estado.red} onChange={(e) => irA({ red: e.target.value })} className={CAMPO}>
            <option value="">Todas</option>
            {listaRedes.map((r) => <option key={r} value={r}>{r}</option>)}
          </select>
        </div>
      </div>
      {estado.periodo === "personalizado" && <Personalizado key={`${estado.desde}|${estado.hasta}`} estado={estado} ahora={ahora} irA={irA} />}
    </div>
  );
}

function Ranking({ titulo, lista, totalDistintos, vacio, fila }) {
  const [todas, setTodas] = useState(false);
  const idT = useId();
  const idLista = useId();
  const { filas } = filasVisibles(lista, todas);
  return (
    <section aria-labelledby={idT} className="min-w-0">
      <h2 id={idT} className="text-lg font-semibold">{titulo}</h2>
      {lista.length === 0 ? <p className="mt-2 rounded-xl border border-borde bg-tarjeta p-3 text-sm text-secundario">{vacio}</p> : (
        <>
          <ol id={idLista} className="mt-2 divide-y divide-borde rounded-xl border border-borde bg-tarjeta text-sm">
            {filas.map((f, i) => <li key={f.clave} className="flex flex-wrap items-start justify-between gap-2 px-3 py-2">{fila(f.item, i + 1)}</li>)}
          </ol>
          {lista.length > TOPE_VISIBLE && (
            <button type="button" aria-expanded={todas} aria-controls={idLista} onClick={() => setTodas((t) => !t)} className={`${BOTON} mt-2`}>
              {todas ? "Ver menos" : `Ver todas (${lista.length})`}
            </button>
          )}
          {totalDistintos > lista.length && <p className="mt-1 text-xs text-secundario">Se listan las {lista.length} con más alarmas de {miles(totalDistintos)}.</p>}
        </>
      )}
    </section>
  );
}

// Barras horizontales con el número a la vista (la barra sola no dice nada a quien no la ve).
function Reparto({ titulo, filas, extra, vacio }) {
  const idT = useId();
  return (
    <section aria-labelledby={idT} className="min-w-0 rounded-xl border border-borde bg-tarjeta p-3">
      <h2 id={idT} className="font-semibold">{titulo}</h2>
      {filas.length === 0 ? <p className="mt-2 text-sm text-secundario">{vacio}</p> : (
        <ul className="mt-2 space-y-2 text-sm">
          {filas.map((f) => (
            <li key={f.clave}>
              <div className="flex justify-between gap-2"><span>{f.etiqueta}</span><span className="numero shrink-0">{f.pct} % ({miles(f.n)})</span></div>
              <div aria-hidden="true" className="mt-0.5 h-2 rounded bg-fondo"><div className="h-2 rounded bg-acento" style={{ width: `${f.ancho}%` }} /></div>
            </li>
          ))}
        </ul>
      )}
      {extra}
    </section>
  );
}

function Horas({ horas }) {
  const idT = useId();
  const filas = filasHoras(horas);
  const pico = filas.reduce((m, f) => (f.n > m.n ? f : m), filas[0]);
  return (
    <section aria-labelledby={idT} className="min-w-0 rounded-xl border border-borde bg-tarjeta p-3">
      <h2 id={idT} className="font-semibold">Por hora del día</h2>
      <p className="text-xs text-secundario">Hora de inicio, Buenos Aires (0–23 h).</p>
      <p className="mt-1 text-sm">{pico.n > 0 ? <>Más alarmas a las <b className="numero">{pico.hora} h</b> ({plural(pico.n, "alarma", "alarmas")}).</> : "Sin alarmas en este período."}</p>
      <ol aria-label="Alarmas por hora" className="mt-2 flex h-24 items-end gap-px">
        {filas.map((f) => (
          <li key={f.hora} className="flex h-full flex-1 flex-col justify-end" title={`${f.hora} h: ${f.n}`}>
            <span className="solo-lector">{`${f.hora} h: ${plural(f.n, "alarma", "alarmas")}`}</span>
            <div aria-hidden="true" className="rounded-t-sm bg-acento" style={{ height: f.n > 0 ? `max(2px, ${f.alto}%)` : 0 }} />
          </li>
        ))}
      </ol>
      <div aria-hidden="true" className="mt-1 flex gap-px text-xs text-secundario">
        {filas.map((f) => <span key={f.hora} className="flex-1 overflow-visible whitespace-nowrap">{f.rotulo}</span>)}
      </div>
    </section>
  );
}

function Contenido({ d, rango, red, aps }) {
  const { pedido, ocupado, cerrar, deAp, deTorre } = usePedido({ rango, red, aps });
  const t = d.totales;
  const enlace = (filtro) => enlaceAlarmas({ ...filtro, desde: rango.desde, hasta: rango.hasta, red });
  const vacio = t.alarmas === 0;

  const causas = filasReparto(d.causas, "causa", etiquetaCausa, t.alarmas);
  const tipos = filasReparto(d.tipos, "tipo", (k) => ETIQUETA_TIPO[k], t.alarmas);

  return (
    <>
      <dl className="mt-4 grid grid-cols-2 gap-2 md:grid-cols-4">
        <Cifra titulo="Alarmas">{miles(t.alarmas)}</Cifra>
        <Cifra titulo="Clientes afectados" ayuda="Suma de los clientes perdidos conocidos de cada alarma; las que no tienen el dato no suman.">{miles(t.clientesAfectados)}</Cifra>
        <Cifra titulo="Torres">{miles(t.torres)}</Cifra>
        <Cifra titulo="Sin clasificar" ayuda="Alarmas a las que el NOC todavía no les puso causa.">{miles(t.sinClasificar)}</Cifra>
      </dl>
      {d.truncado === true && <p role="status" className="mt-3 rounded-xl border border-borde bg-tarjeta p-3 text-sm">{AVISO_TRUNCADO}</p>}
      {vacio && <p role="status" className="mt-3 rounded-xl border border-borde bg-tarjeta p-3 text-sm">Sin alarmas en este período.</p>}

      <ErrorArmarPedido pedido={pedido} cerrar={cerrar} className="mt-4" />

      {!vacio && (
      <>
      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Ranking titulo="Torres que más se caen" lista={d.torres.map((x) => ({ clave: x.torre, item: x }))} totalDistintos={t.torres}
          vacio="Ninguna alarma de torre en este período."
          fila={(x, n) => (
            <>
              <div className="min-w-0 flex-1">
                <p><span className="numero text-secundario">{n}. </span><Link to={enlace({ torre: x.torre })} className="font-medium underline underline-offset-2">{x.torre}</Link></p>
                <p className="numero">{plural(x.alarmas, "alarma", "alarmas")} · {plural(x.clientesAfectados, "cliente afectado", "clientes afectados")} · {plural(x.aps, "AP", "AP")}</p>
                <p className="text-secundario">Motivo típico: {textoMotivo(x.motivo)} · Última: <span className="numero">{fechaCorta(x.ultimaTs)}</span></p>
              </div>
              <BotonPedido nombre={`la torre ${x.torre}`} ocupado={ocupado(`torre:${x.torre}`)} onClick={() => deTorre(x.torre)} />
            </>
          )} />
        <Ranking titulo="AP que más se caen" lista={d.aps.map((x) => ({ clave: x.mac, item: x }))} totalDistintos={t.aps}
          vacio="Ningún AP con alarmas en este período."
          fila={(x, n) => (
            <>
              <div className="min-w-0 flex-1">
                <p>
                  <span className="numero text-secundario">{n}. </span><Link to={enlace({ mac: x.mac })} className="font-medium underline underline-offset-2">{x.nombre}</Link>
                  {x.torre && <span className="text-secundario"> · {x.torre}</span>}
                </p>
                <p className="numero">{plural(x.alarmas, "alarma", "alarmas")} · {plural(x.clientesAfectados, "cliente afectado", "clientes afectados")}</p>
                <p className="text-secundario">Motivo típico: {textoMotivo(x.motivo)} · Última: <span className="numero">{fechaCorta(x.ultimaTs)}</span></p>
              </div>
              <BotonPedido nombre={x.nombre} ocupado={ocupado(`ap:${x.mac}`)} onClick={() => deAp(x)} />
            </>
          )} />
      </div>

      <div className="mt-6 grid gap-4 lg:grid-cols-3">
        <Reparto titulo="Causas (clasificadas)" filas={causas} vacio="Ninguna alarma clasificada."
          extra={<p className="mt-3 border-t border-borde pt-2 text-sm">Sin clasificar: <span className="numero">{porcentaje(t.sinClasificar, t.alarmas)} % ({miles(t.sinClasificar)})</span></p>} />
        <Reparto titulo="Tipo de alarma" filas={tipos} vacio="Sin alarmas en este período." />
        <Horas horas={d.horas} />
      </div>
      </>
      )}

      {pedido?.texto && <DialogoPedido texto={pedido.texto} aviso={pedido.aviso} alCerrar={cerrar} />}
    </>
  );
}

// Pestaña «Resumen» de Reportes: qué torres y AP se caen más, cuántos clientes afecta y por qué (RF 1, 2, 5).
export default function ResumenReportes({ estado, irA }) {
  // El reloj se toma al entrar: «Hoy» y «7 días» no cambian solos mientras se mira la pantalla.
  const [ahora] = useState(() => Date.now());
  const rango = rangoDeEstado(estado, ahora);
  const url = rango.error ? null : urlResumen({ desde: rango.desde, hasta: rango.hasta, red: estado.red });
  const api = useApi(url);
  const apsApi = useApi("/api/aps");
  const redes = redesDeAps(apsApi.datos);

  return (
    <div aria-busy={api.cargando}>
      <p className="mt-2 text-sm text-secundario">Qué torres y AP se caen más, cuántos clientes afecta y por qué. Desde cada fila se arma el pedido a campo.</p>
      <p className="mt-1 text-sm text-secundario">{NOTA_PROLONGADAS}</p>
      <Filtros estado={estado} rango={rango} ahora={ahora} redes={redes} irA={irA} />
      {!rango.error && <p className="mt-2 text-sm text-secundario">Del <span className="numero">{fechaConAnio(rango.desde)}</span> al <span className="numero">{fechaConAnio(rango.hasta)}</span>{estado.red && <> · red {estado.red}</>}</p>}
      {rango.error && <p role="alert" className="mt-3 rounded border border-critico bg-tarjeta p-3 text-critico-texto">{rango.error}</p>}
      {url && !api.datos && <div className="mt-4"><CargaApi {...api} queEs="Reporte" /></div>}
      {api.datos && <Contenido key={url} d={api.datos} rango={rango} red={estado.red} aps={apsApi.datos} />}
    </div>
  );
}
