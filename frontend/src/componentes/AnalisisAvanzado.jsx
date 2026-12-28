import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Download } from "lucide-react";
import { Bar, BarChart, CartesianGrid, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import Ayuda from "./Ayuda.jsx";
import CargaApi from "./CargaApi.jsx";
import Cifra from "./Cifra.jsx";
import Etiqueta from "./Etiqueta.jsx";
import { useApi } from "../hooks/useApi.js";
import { fechasARango, filasGrafico, filasHora, lecturaCondicion, nombreCondicion, ordenarCondiciones, pctTexto, rangoPorDefecto, urlReporte } from "../utils/reportes.js";

const TEXTO = "var(--color-secundario)";

function Tabla({ titulo, columnas, filas, nota }) {
  return (
    <section className="mt-6" aria-label={titulo}>
      <h2 className="flex items-center gap-1 text-lg font-semibold">{titulo}{nota && <Ayuda texto={nota} />}</h2>
      <div className="mt-2 max-h-80 overflow-auto tarjeta">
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

// Una condición: dos barras a la misma escala (0 a 100 %) para comparar de un vistazo, con los números al lado.
function Condicion({ c }) {
  const barras = [["En eventos", c.enEventos, "bg-acento"], ["En períodos normales", c.enNormal, "bg-sin-datos"]];
  const [tono, texto] = c.pocosCasos ? ["neutro", "Pocos casos"] : c.distingue ? ["atencion", "Distingue"] : ["neutro", "No distingue"];
  return (
    <li className="tarjeta p-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">{nombreCondicion(c.condicion)}</h3><Etiqueta tono={tono}>{texto}</Etiqueta></div>
      <dl className="mt-2 space-y-2">
        {barras.map(([nombre, v, color]) => (
          <div key={nombre}>
            <div className="flex justify-between gap-2"><dt>{nombre}</dt><dd className="numero shrink-0">{pctTexto(v.pct)} <span className="text-secundario">({v.n} de {v.total})</span></dd></div>
            <div aria-hidden="true" className="mt-0.5 h-2 rounded bg-fondo"><div className={`h-2 rounded ${color}`} style={{ width: `${Math.min(100, Math.max(0, v.pct || 0))}%` }} /></div>
          </div>
        ))}
      </dl>
      {!c.pocosCasos && c.distingue && <p className="mt-2 text-secundario">{lecturaCondicion(c)}</p>}
    </li>
  );
}

const PLEGADO = "inline-flex min-h-11 items-center text-sm underline underline-offset-2 sm:min-h-9";
const conteo = (items) => (items.length ? items.map((i) => [i.clave, i.eventos]) : []);

function Grafico({ datos, vista, setVista }) {
  const filas = vista === "hora" ? filasHora(datos.porHora) : filasGrafico(datos.porTorre);
  const alto = Math.max(160, filas.length * 26 + 40);
  const titulo = vista === "hora" ? "Eventos por hora del día (hora de Buenos Aires)" : "Eventos por torre (las 15 con más eventos)";
  return (
    <section aria-labelledby="titulo-grafico" className="mt-6">
      <div className="flex flex-wrap items-center gap-3">
        <h2 id="titulo-grafico" className="text-lg font-semibold">{titulo}</h2>
        <div role="group" aria-label="Ver gráfico por" className="segmentos">
          {[["torre", "Por torre"], ["hora", "Por hora"]].map(([v, t]) => (
            <button key={v} type="button" aria-pressed={vista === v} onClick={() => setVista(v)}>{t}</button>
          ))}
        </div>
      </div>
      {filas.length === 0 ? <p className="mt-2 text-sm text-secundario">Sin eventos para graficar.</p> : (
        <div role="img" aria-label={`${titulo}. Los mismos números están en las tablas.`} className="mt-2 tarjeta p-2" style={{ height: alto }}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={filas} layout="vertical" margin={{ top: 4, right: 40, bottom: 4, left: 8 }}>
              <CartesianGrid stroke="var(--color-borde)" strokeOpacity={0.4} horizontal={false} />
              <XAxis type="number" allowDecimals={false} stroke={TEXTO} tick={{ fill: TEXTO, fontSize: 12 }} />
              <YAxis type="category" dataKey="nombre" width={110} interval={0} stroke={TEXTO} tick={{ fill: TEXTO, fontSize: 12 }} />
              <Tooltip formatter={(v) => [v, "Eventos"]} contentStyle={{ background: "var(--color-fondo)", border: "1px solid var(--color-borde)" }} />
              <Bar dataKey="eventos" name="Eventos" fill="var(--color-acento)" radius={[0, 4, 4, 0]} isAnimationActive={false}>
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
      <p className="mt-6 tarjeta p-3">
        No hay datos de eventos en este rango{d.torre ? ` para la torre ${d.torre}` : ""}, así que no hay nada que comparar.
        Esto no quiere decir que todo haya estado bien: puede que la herramienta todavía no tenga datos de esos días.
      </p>
    );
  }
  return (
    <>
      <dl className="mt-4 grid grid-cols-2 gap-2 md:grid-cols-4">
        <Cifra titulo="Casos" ayuda="Un incidente cuenta una vez.">{d.casos}</Cifra>
        <Cifra titulo="Eventos">{d.eventos}</Cifra>
        <Cifra titulo="Episodios">{d.episodios}</Cifra>
        <Cifra titulo="Períodos normales usados" ayuda={d.notas.normales}>{d.control.n} de {d.control.pedidos}</Cifra>
      </dl>
      {(d.control.fallidos > 0 || d.control.descartados > 0) && (
        <p className="mt-1 text-sm text-secundario">De los {d.control.consultados} períodos consultados, {d.control.descartados} se descartaron (sin datos recientes del AP o sin nada para evaluar) y {d.control.fallidos} fallaron.</p>
      )}
      {d.truncado && <p role="status" className="mt-3 rounded-xl border border-atencion bg-tarjeta p-3 text-sm">El rango tiene más eventos de los que se analizan: se usaron los 5.000 más recientes.</p>}
      {d.control.n < d.control.minimo && (
        <p role="status" className="mt-3 rounded-xl border border-atencion bg-tarjeta p-3 text-sm">
          Se pudieron usar solo {d.control.n} períodos normales (hacen falta {d.control.minimo}): ninguna condición es concluyente.
        </p>
      )}

      <section aria-labelledby="titulo-coinc" className="mt-6">
        <h2 id="titulo-coinc" className="flex items-center gap-1 text-lg font-semibold">
          Coincidencias frente a períodos normales
          <Ayuda texto={`Cada condición se cuenta solo donde se pudo evaluar. Las cantidades van siempre con el total. ${d.notas.circulares}`} />
        </h2>
        {d.condiciones.length === 0 ? <p className="mt-2 text-sm">Ningún evento de este rango guardó evidencia para comparar.</p> : (
          <>
            <ul className="mt-2 grid gap-3 lg:grid-cols-2">{ordenarCondiciones(d.condiciones).map((c) => <Condicion key={c.condicion} c={c} />)}</ul>
            <details className="mt-2">
            <summary className={PLEGADO}>Ver la tabla, con p (Fisher)</summary>
            <div className="mt-2 overflow-auto tarjeta">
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
            </details>
          </>
        )}
      </section>

      <Grafico datos={d} vista={vista} setVista={setVista} />
      <section className="mt-6" aria-labelledby="titulo-aps">
        <h2 id="titulo-aps" className="text-lg font-semibold">AP más afectados</h2>
        <ol className="mt-2 divide-y divide-borde tarjeta text-sm">
          {d.apsMasAfectados.map((a) => (
            <li key={a.mac} className="flex items-center justify-between gap-3 px-3 py-2">
              <Link to={`/ap/${encodeURIComponent(a.mac)}`} className="min-h-11 py-2 underline underline-offset-2 sm:min-h-9">{a.nombre}</Link>
              <span className="numero">{a.eventos} {a.eventos === 1 ? "evento" : "eventos"}</span>
            </li>
          ))}
        </ol>
      </section>
      <details className="mt-6 tarjeta px-4 py-2">
        <summary className={PLEGADO}>Ver los conteos en tablas</summary>
        <div className="grid gap-x-4 pb-3 lg:grid-cols-2">
          <Tabla titulo="Eventos por torre" columnas={["Torre", "Eventos"]} filas={conteo(d.porTorre)} />
          <Tabla titulo="Eventos por modelo" columnas={["Modelo", "Eventos"]} filas={conteo(d.porModelo)} nota={d.notas.conteos} />
          <Tabla titulo="Eventos por firmware" columnas={["Firmware", "Eventos"]} filas={conteo(d.porFirmware)} nota={d.notas.conteos} />
          <Tabla titulo="Eventos por frecuencia" columnas={["Frecuencia", "Eventos"]} filas={conteo(d.porFrecuencia)} nota={d.notas.conteos} />
          <Tabla titulo="Eventos por hora del día (hora de Buenos Aires)" columnas={["Hora", "Eventos"]} filas={d.porHora.map((h) => [`${String(h.hora).padStart(2, "0")} h`, h.eventos])} nota="No cuenta los eventos con inicio incierto: AP que ya estaban caídos al primer contacto o tras un hueco largo." />
        </div>
      </details>
    </>
  );
}

// Pestaña «Análisis avanzado» de Reportes (la pantalla anterior, sin cambios de cálculo): reporte de coincidencias,
// ¿el patrón se repite? Mide cuánto aparece cada condición antes de los eventos y en períodos normales.
export default function AnalisisAvanzado() {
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

  return (
    <div aria-busy={api.cargando}>
      <p className="mt-4 flex items-center gap-1 text-sm">
        <b>Coincidencia no significa causa.</b>
        <Ayuda texto="Este reporte responde si un patrón se repite: compara lo que había en los AP antes de los eventos con lo que había en momentos normales." />
      </p>
      <form onSubmit={enviar} className="mt-4 flex flex-wrap items-end gap-3">
        <div className="flex flex-col gap-1">
          <label htmlFor="rep-desde" className="text-sm text-secundario">Desde</label>
          <input id="rep-desde" type="date" required value={fechas.desde} onChange={(e) => setFechas((f) => ({ ...f, desde: e.target.value }))} className="campo" />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="rep-hasta" className="text-sm text-secundario">Hasta</label>
          <input id="rep-hasta" type="date" required value={fechas.hasta} onChange={(e) => setFechas((f) => ({ ...f, hasta: e.target.value }))} className="campo" />
        </div>
        <button type="submit" className="boton">Ver reporte</button>
        {url && (
          <a href={urlReporte({ desde: aplicado.desde, hasta: aplicado.hasta, torre }, true)} download
            className="boton">
            <Download aria-hidden="true" size={16} />Descargar CSV
          </a>
        )}
      </form>
      <p className="mt-2 text-sm text-secundario">
        Máximo 90 días.{torre && <> Solo la torre <b className="text-texto">{torre}</b>. <Link to="/reportes?vista=avanzado" className="underline underline-offset-2">Ver todas</Link></>}
      </p>
      {aplicado.error && <p role="alert" className="mt-3 rounded-xl border border-critico bg-tarjeta p-3 text-critico-texto">{aplicado.error}</p>}
      {api.error && <CargaApi {...api} queEs="Reporte" />}
      {url && !api.error && !api.datos && <CargaApi {...api} queEs="Reporte" />}
      {api.datos && <Informe d={api.datos} vista={vista} setVista={setVista} />}
    </div>
  );
}
