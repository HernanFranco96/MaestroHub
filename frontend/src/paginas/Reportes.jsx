import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Download } from "lucide-react";
import { Bar, BarChart, CartesianGrid, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import CargaApi from "../componentes/CargaApi.jsx";
import { useApi } from "../hooks/useApi.js";
import { fechasARango, filasGrafico, filasHora, fraseCondicion, lecturaCondicion, nombreCondicion, pctTexto, rangoPorDefecto, urlReporte } from "../utils/reportes.js";

const TEXTO = "var(--color-secundario)";
const CAJA = "rounded border border-borde bg-tarjeta px-3 py-2";

function Tabla({ titulo, columnas, filas, nota }) {
  return (
    <section className="mt-6" aria-label={titulo}>
      <h2 className="text-lg font-semibold">{titulo}</h2>
      {nota && <p className="text-sm text-secundario">{nota}</p>}
      <div className="mt-2 max-h-80 overflow-auto rounded border border-borde bg-tarjeta">
        <table className="w-full border-collapse text-sm">
          <caption className="solo-lector">{titulo}</caption>
          <thead>
            <tr className="text-left text-secundario">
              {columnas.map((c, i) => <th key={c} scope="col" className={`sticky top-0 bg-tarjeta px-2 py-1 font-normal ${i > 0 ? "text-right" : ""}`}>{c}</th>)}
            </tr>
          </thead>
          <tbody>
            {filas.map((f) => (
              <tr key={f[0]} className="border-t border-borde">
                {f.map((v, i) => i === 0
                  ? <th key={i} scope="row" className="px-2 py-1 text-left font-normal">{v}</th>
                  : <td key={i} className="numero px-2 py-1 text-right">{v}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

const conteo = (items) => (items.length ? items.map((i) => [i.clave, i.eventos]) : []);

function Grafico({ datos, vista, setVista }) {
  const filas = vista === "hora" ? filasHora(datos.porHora) : filasGrafico(datos.porTorre);
  const alto = Math.max(160, filas.length * 26 + 40);
  const titulo = vista === "hora" ? "Eventos por hora del día (hora de Buenos Aires)" : "Eventos por torre (las 15 con más eventos)";
  return (
    <section aria-labelledby="titulo-grafico" className="mt-6">
      <div className="flex flex-wrap items-center gap-3">
        <h2 id="titulo-grafico" className="text-lg font-semibold">{titulo}</h2>
        <div role="group" aria-label="Ver gráfico por" className="inline-flex overflow-hidden rounded border border-borde">
          {[["torre", "Por torre"], ["hora", "Por hora"]].map(([v, t]) => (
            <button key={v} type="button" aria-pressed={vista === v} onClick={() => setVista(v)}
              className={`min-h-11 border-l border-borde px-3 text-sm first:border-l-0 sm:min-h-9 ${vista === v ? "bg-texto font-semibold text-fondo" : "hover:bg-tarjeta"}`}>{t}</button>
          ))}
        </div>
      </div>
      {filas.length === 0 ? <p className="mt-2 text-sm text-secundario">Sin eventos para graficar.</p> : (
        <div role="img" aria-label={`${titulo}. Los mismos números están en las tablas.`} className="mt-2 rounded border border-borde bg-tarjeta p-2" style={{ height: alto }}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={filas} layout="vertical" margin={{ top: 4, right: 40, bottom: 4, left: 8 }}>
              <CartesianGrid stroke="var(--color-borde)" strokeOpacity={0.4} horizontal={false} />
              <XAxis type="number" allowDecimals={false} stroke={TEXTO} tick={{ fill: TEXTO, fontSize: 12 }} />
              <YAxis type="category" dataKey="nombre" width={110} interval={0} stroke={TEXTO} tick={{ fill: TEXTO, fontSize: 12 }} />
              <Tooltip formatter={(v) => [v, "Eventos"]} contentStyle={{ background: "var(--color-fondo)", border: "1px solid var(--color-borde)" }} />
              <Bar dataKey="eventos" name="Eventos" fill="var(--color-secundario)" isAnimationActive={false}>
                <LabelList dataKey="eventos" position="right" fill="var(--color-texto)" fontSize={12} />
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </section>
  );
}

function Informe({ d, vista, setVista }) {
  if (d.casos === 0) {
    return (
      <p className="mt-6 rounded border border-borde bg-tarjeta p-3">
        No hay datos de eventos en este rango{d.torre ? ` para la torre ${d.torre}` : ""}, así que no hay nada que comparar.
        Esto no quiere decir que todo haya estado bien: puede que la herramienta todavía no tenga datos de esos días.
      </p>
    );
  }
  return (
    <>
      <dl className="mt-4 grid grid-cols-2 gap-2 md:grid-cols-4">
        <div className={CAJA}><dt className="text-sm text-secundario">Casos (un incidente cuenta una vez)</dt><dd className="numero">{d.casos}</dd></div>
        <div className={CAJA}><dt className="text-sm text-secundario">Eventos</dt><dd className="numero">{d.eventos}</dd></div>
        <div className={CAJA}><dt className="text-sm text-secundario">Episodios</dt><dd className="numero">{d.episodios}</dd></div>
        <div className={CAJA}><dt className="text-sm text-secundario">Períodos normales usados</dt><dd className="numero">{d.control.n} de {d.control.pedidos}</dd></div>
      </dl>
      <p className="mt-3 text-sm text-secundario">{d.notas.normales}</p>
      {(d.control.fallidos > 0 || d.control.descartados > 0) && (
        <p className="mt-1 text-sm text-secundario">De los {d.control.consultados} períodos consultados, {d.control.descartados} se descartaron (sin datos recientes del AP o sin nada para evaluar) y {d.control.fallidos} fallaron.</p>
      )}
      {d.truncado && <p role="status" className="mt-3 rounded border border-atencion bg-tarjeta p-3 text-sm">El rango tiene más eventos de los que se analizan: se usaron los 5.000 más recientes.</p>}
      {d.control.n < d.control.minimo && (
        <p role="status" className="mt-3 rounded border border-atencion bg-tarjeta p-3 text-sm">
          Se pudieron usar solo {d.control.n} períodos normales (hacen falta {d.control.minimo}): ninguna condición es concluyente.
        </p>
      )}

      <section aria-labelledby="titulo-coinc" className="mt-6">
        <h2 id="titulo-coinc" className="text-lg font-semibold">Coincidencias frente a períodos normales</h2>
        <p className="text-sm text-secundario">Cada condición se cuenta solo donde se pudo evaluar. Las cantidades van siempre con el total. {d.notas.circulares}</p>
        {d.condiciones.length === 0 ? <p className="mt-2 text-sm">Ningún evento de este rango guardó evidencia para comparar.</p> : (
          <>
            <div className="mt-2 overflow-auto rounded border border-borde bg-tarjeta">
              <table className="w-full border-collapse text-sm">
                <caption className="solo-lector">Condiciones en eventos y en períodos normales</caption>
                <thead>
                  <tr className="text-left text-secundario">
                    <th scope="col" className="px-2 py-1 font-normal">Condición</th>
                    <th scope="col" className="px-2 py-1 text-right font-normal">En eventos</th>
                    <th scope="col" className="px-2 py-1 text-right font-normal">En períodos normales</th>
                    <th scope="col" className="px-2 py-1 text-right font-normal">p (Fisher)</th>
                    <th scope="col" className="px-2 py-1 font-normal">Lectura</th>
                  </tr>
                </thead>
                <tbody>
                  {d.condiciones.map((c) => (
                    <tr key={c.condicion} className="border-t border-borde">
                      <th scope="row" className="px-2 py-1 text-left font-normal">{nombreCondicion(c.condicion)}</th>
                      <td className="numero px-2 py-1 text-right">{c.enEventos.n} de {c.enEventos.total} ({pctTexto(c.enEventos.pct)})</td>
                      <td className="numero px-2 py-1 text-right">{c.enNormal.n} de {c.enNormal.total} ({pctTexto(c.enNormal.pct)})</td>
                      <td className="numero px-2 py-1 text-right">{c.p === null ? "sin dato" : c.p < 0.001 ? "< 0,001" : String(Math.round(c.p * 1000) / 1000).replace(".", ",")}</td>
                      <td className="px-2 py-1">{lecturaCondicion(c)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <ul className="mt-3 space-y-2 text-sm">
              {d.condiciones.map((c) => (
                <li key={c.condicion}><b>{nombreCondicion(c.condicion)}.</b> {fraseCondicion(c)}</li>
              ))}
            </ul>
          </>
        )}
      </section>

      <Grafico datos={d} vista={vista} setVista={setVista} />
      <Tabla titulo="Eventos por torre" columnas={["Torre", "Eventos"]} filas={conteo(d.porTorre)} />
      <Tabla titulo="Eventos por modelo" columnas={["Modelo", "Eventos"]} filas={conteo(d.porModelo)} nota={d.notas.conteos} />
      <Tabla titulo="Eventos por firmware" columnas={["Firmware", "Eventos"]} filas={conteo(d.porFirmware)} nota={d.notas.conteos} />
      <Tabla titulo="Eventos por frecuencia" columnas={["Frecuencia", "Eventos"]} filas={conteo(d.porFrecuencia)} nota={d.notas.conteos} />
      <Tabla titulo="Eventos por hora del día (hora de Buenos Aires)" columnas={["Hora", "Eventos"]} filas={d.porHora.map((h) => [`${String(h.hora).padStart(2, "0")} h`, h.eventos])} nota="No cuenta los eventos con inicio incierto: AP que ya estaban caídos al primer contacto o tras un hueco largo." />
      <section className="mt-6" aria-labelledby="titulo-aps">
        <h2 id="titulo-aps" className="text-lg font-semibold">AP más afectados</h2>
        <ol className="mt-2 divide-y divide-borde rounded border border-borde bg-tarjeta text-sm">
          {d.apsMasAfectados.map((a) => (
            <li key={a.mac} className="flex items-center justify-between gap-3 px-3 py-2">
              <Link to={`/ap/${encodeURIComponent(a.mac)}`} className="min-h-11 py-2 underline underline-offset-2 sm:min-h-9">{a.nombre}</Link>
              <span className="numero">{a.eventos} {a.eventos === 1 ? "evento" : "eventos"}</span>
            </li>
          ))}
        </ol>
      </section>
    </>
  );
}

// Reporte de coincidencias: ¿el patrón se repite? Mide cuánto aparece cada condición antes de los eventos y en períodos normales.
export default function Reportes() {
  const [params] = useSearchParams();
  const torre = params.get("torre") || null;
  const inicial = useMemo(() => rangoPorDefecto(Date.now()), []);
  const [fechas, setFechas] = useState(inicial);
  const [aplicado, setAplicado] = useState(() => fechasARango(inicial.desde, inicial.hasta));
  const [vista, setVista] = useState("torre");
  const url = aplicado.error ? null : urlReporte({ desde: aplicado.desde, hasta: aplicado.hasta, torre });
  const api = useApi(url);

  const enviar = (e) => {
    e.preventDefault();
    setAplicado(fechasARango(fechas.desde, fechas.hasta));
  };
  const campo = "min-h-11 rounded border border-borde bg-fondo px-2 text-texto sm:min-h-9";

  return (
    <div aria-busy={api.cargando}>
      <h1 className="text-xl font-semibold">Reportes</h1>
      <p className="mt-2 rounded border border-borde bg-tarjeta p-3 text-sm">
        <b>Coincidencia no significa causa.</b> Este reporte responde si un patrón se repite: compara lo que había en los AP antes de los eventos con lo que había en momentos normales.
      </p>
      <form onSubmit={enviar} className="mt-4 flex flex-wrap items-end gap-3">
        <div className="flex flex-col gap-1">
          <label htmlFor="rep-desde" className="text-sm text-secundario">Desde</label>
          <input id="rep-desde" type="date" required value={fechas.desde} onChange={(e) => setFechas((f) => ({ ...f, desde: e.target.value }))} className={campo} />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="rep-hasta" className="text-sm text-secundario">Hasta</label>
          <input id="rep-hasta" type="date" required value={fechas.hasta} onChange={(e) => setFechas((f) => ({ ...f, hasta: e.target.value }))} className={campo} />
        </div>
        <button type="submit" className="min-h-11 rounded border border-borde px-3 text-sm hover:bg-tarjeta sm:min-h-9">Ver reporte</button>
        {url && (
          <a href={urlReporte({ desde: aplicado.desde, hasta: aplicado.hasta, torre }, true)} download
            className="inline-flex min-h-11 items-center gap-1.5 rounded border border-borde px-3 text-sm hover:bg-tarjeta sm:min-h-9">
            <Download aria-hidden="true" size={16} />Descargar CSV
          </a>
        )}
      </form>
      <p className="mt-2 text-sm text-secundario">
        Máximo 90 días.{torre && <> Solo la torre <b className="text-texto">{torre}</b>. <Link to="/reportes" className="underline underline-offset-2">Ver todas</Link></>}
      </p>
      {aplicado.error && <p role="alert" className="mt-3 rounded border border-critico bg-tarjeta p-3 text-critico-texto">{aplicado.error}</p>}
      {api.error && <CargaApi {...api} queEs="Reporte" />}
      {url && !api.error && !api.datos && <CargaApi {...api} queEs="Reporte" />}
      {api.datos && <Informe d={api.datos} vista={vista} setVista={setVista} />}
    </div>
  );
}
