import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { AlertOctagon, Loader2, Plus, X } from "lucide-react";
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import Ayuda from "../componentes/Ayuda.jsx";
import Etiqueta from "../componentes/Etiqueta.jsx";
import { useMovimientoReducido } from "../hooks/useMovimientoReducido.js";
import { pedirJson, useApi } from "../hooks/useApi.js";
import { CAUSAS, etiquetaCausa } from "../utils/alarma.js";
import { MAX_COMPARAR, POR_PAGINA, queryApi, urlComparar } from "../utils/alarmas.js";
import {
  DISCRETOS_COMPARAR, PARAMETROS_COMPARAR, colorAlarma, ejeComparar, idsDeUrl, idsPorPedir, marcasDiscretas, trazoAlarma, vistaParametro,
} from "../utils/comparar.js";
import { fechaLocal } from "../utils/evento.js";
import { formatoValor } from "../utils/metricas.js";

const SYNC = "comparar";
const TEXTO = "var(--color-secundario)";
const BOTON = "inline-flex min-h-11 items-center gap-1.5 rounded border border-borde px-3 text-sm hover:bg-fondo sm:min-h-9";
const CAMPO = "mt-1 block min-h-11 w-full rounded border border-borde bg-fondo px-2 text-sm sm:min-h-9";
const TEXTO_UNIDAD = { "%": "porcentaje", "% de lo habitual": "porcentaje de lo habitual", "Δ pts": "puntos de diferencia", "Δ dB": "dB de diferencia", Δ: "diferencia" };

// Alarmas ya pedidas en esta sesión: una alarma cerrada no cambia, así que no se vuelve a pedir al agregar o quitar otra.
const CACHE = new Map();
async function cargar(id) {
  if (CACHE.has(id)) return CACHE.get(id);
  const datos = await pedirJson(`/api/alarmas/${encodeURIComponent(id)}`);
  if (datos?.cerrada === true) CACHE.set(id, datos);
  return datos;
}

// { [id]: { estado: "cargando"|"lista"|"no_encontrada"|"error", datos } }. Pide en paralelo solo las que faltan. Un pedido en vuelo
// termina aunque cambien los ids (su resultado sirve cuando la alarma vuelva a estar elegida); solo se ignora al desmontar.
function useAlarmas(ids) {
  const [estado, setEstado] = useState({});
  const [intento, setIntento] = useState(0);
  const enVuelo = useRef(new Set());
  const montado = useRef(true);
  useEffect(() => { montado.current = true; return () => { montado.current = false; }; }, []);
  useEffect(() => {
    const faltan = idsPorPedir(ids, estado, enVuelo.current);
    if (!faltan.length) return;
    faltan.forEach((id) => enVuelo.current.add(id));
    setEstado((e) => ({ ...e, ...Object.fromEntries(faltan.map((id) => [id, { estado: "cargando" }])) }));
    faltan.forEach((id) => {
      const terminar = (nuevo) => {
        enVuelo.current.delete(id);
        if (montado.current) setEstado((e) => ({ ...e, [id]: nuevo }));
      };
      cargar(id).then(
        (datos) => terminar({ estado: "lista", datos }),
        (err) => terminar({ estado: err?.tipo === "no_encontrado" ? "no_encontrada" : "error", error: err }),
      );
    });
    // `estado` se lee solo para saltar lo ya pedido; depender de él relanzaría el efecto en cada respuesta.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ids.join(","), intento]);
  const reintentar = (id) => { setEstado((e) => ({ ...e, [id]: undefined })); setIntento((n) => n + 1); };
  return { estado, reintentar };
}

const nombreAlarma = (a) => `${a.nombre ?? a.mac ?? a.id} ${fechaLocal(a.inicioTs).slice(0, 16)}`;
const horas = (min) => (min === 0 ? "0" : `${min > 0 ? "+" : "−"}${Math.abs(min) / 60} h`);
function ticksEje({ desde, hasta }) {
  const paso = hasta - desde > 720 ? 240 : 120;
  const out = [];
  for (let t = Math.ceil(desde / paso) * paso; t <= hasta; t += paso) out.push(t);
  return out;
}

// Quita/agrega alarmas. El borrador vive aquí; la lista sale de GET /api/alarmas con los mismos parámetros que la pantalla Alarmas.
function Buscador({ elegidas, lleno, agregar }) {
  const base = useId();
  const [borrador, setBorrador] = useState({ mac: "", torre: "", desde: "", causa: "" });
  const [filtros, setFiltros] = useState(null);
  const { datos, error, cargando, reintentar } = useApi(filtros ? `/api/alarmas${queryApi(filtros)}` : null);
  const poner = (k) => (e) => setBorrador((b) => ({ ...b, [k]: e.target.value }));
  return (
    <div className="mt-3 rounded-xl border border-borde bg-tarjeta p-3">
      <form onSubmit={(e) => { e.preventDefault(); setFiltros({ ...borrador, hasta: borrador.desde }); }} aria-label="Buscar alarmas" className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <label htmlFor={`${base}-mac`} className="text-sm text-secundario">AP (MAC)</label>
          <input id={`${base}-mac`} className={CAMPO} value={borrador.mac} onChange={poner("mac")} maxLength={17} placeholder="AA:BB:CC:DD:EE:FF" />
        </div>
        <div>
          <label htmlFor={`${base}-torre`} className="text-sm text-secundario">Torre</label>
          <input id={`${base}-torre`} className={CAMPO} value={borrador.torre} onChange={poner("torre")} />
        </div>
        <div>
          <label htmlFor={`${base}-desde`} className="text-sm text-secundario">Día</label>
          <input id={`${base}-desde`} type="date" className={CAMPO} value={borrador.desde} onChange={poner("desde")} />
        </div>
        <div>
          <label htmlFor={`${base}-causa`} className="text-sm text-secundario">Clasificación</label>
          <select id={`${base}-causa`} className={CAMPO} value={borrador.causa} onChange={poner("causa")}>
            <option value="">Todas</option>
            {CAUSAS.map((c) => <option key={c.clave} value={c.clave}>{c.etiqueta}</option>)}
          </select>
        </div>
        <div className="sm:col-span-2 lg:col-span-4">
          <button type="submit" className={`${BOTON} border-acento bg-acento font-semibold text-sobre-acento hover:bg-acento/90`}>Buscar</button>
        </div>
      </form>
      {filtros && error && (
        <div role="alert" className="mt-3 text-sm">
          <p className="flex items-center gap-2 text-critico-texto"><AlertOctagon aria-hidden="true" size={16} />No se pudo buscar: {error.message}</p>
          <button type="button" onClick={reintentar} className={`mt-2 ${BOTON}`}>Reintentar</button>
        </div>
      )}
      {filtros && cargando && <p role="status" className="mt-3 flex items-center gap-2 text-sm text-secundario"><Loader2 aria-hidden="true" size={14} className="animate-spin" />Buscando</p>}
      {filtros && datos && datos.filas.length > 0 && (
        <p role="status" className="mt-3 text-sm text-secundario">
          {Number.isFinite(datos.total) ? `${datos.total} ${datos.total === 1 ? "alarma" : "alarmas"}` : `${datos.filas.length} alarmas`}
          {(Number.isFinite(datos.total) ? datos.total > datos.filas.length : datos.filas.length >= POR_PAGINA) && `; se muestran las ${datos.filas.length} más recientes. Afina la búsqueda para ver el resto.`}
        </p>
      )}
      {filtros && datos && (
        <ul className="mt-3 divide-y divide-borde text-sm" aria-label="Resultados">
          {datos.filas.length === 0 && <li className="py-2 text-secundario">Ninguna alarma coincide.</li>}
          {datos.filas.map((f) => {
            const ya = elegidas.includes(f.id);
            return (
              <li key={f.id} className="flex flex-wrap items-center justify-between gap-2 py-1">
                <span className="min-w-0 break-words">
                  <span className="font-medium">{f.nombre ?? f.mac}</span> <span className="numero text-secundario">{fechaLocal(f.inicioTs).slice(0, 16)}</span>
                  <span className="text-secundario"> · {etiquetaCausa(f.causa) ?? "Sin clasificar"}</span>
                </span>
                <button type="button" disabled={ya || lleno} onClick={() => agregar(f.id)} className={`${BOTON} disabled:opacity-50`}>{ya ? "Ya está" : "Agregar"}</button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

// Una fila de la leyenda general: color (y trazo), AP y fecha, clasificación, quitar.
function ItemLeyenda({ i, id, info, quitar, reintentar }) {
  const a = info?.datos;
  const color = colorAlarma(i);
  const nombre = a ? nombreAlarma(a) : id;
  const causa = a ? etiquetaCausa(a.clasificacion?.causa) : null;
  return (
    <li className="flex min-w-0 items-center gap-2 rounded-lg border border-borde px-2 py-1 text-sm">
      <svg aria-hidden="true" width="28" height="8" className="shrink-0"><line x1="0" y1="4" x2="28" y2="4" stroke={color} strokeWidth="3" strokeDasharray={trazoAlarma(i)} /></svg>
      <span className="min-w-0 break-words">
        {a && <Link to={`/alarmas/${encodeURIComponent(id)}`} className="font-medium underline underline-offset-2">{nombre}</Link>}
        {!a && <span className="font-medium">{nombre}</span>}
        {(info?.estado === "cargando" || !info) && <span className="text-secundario"> · cargando</span>}
        {info?.estado === "no_encontrada" && <span className="text-critico-texto"> · no encontrada</span>}
        {info?.estado === "error" && <span className="text-critico-texto"> · no se pudo cargar <button type="button" onClick={() => reintentar(id)} className="underline">Reintentar</button></span>}
      </span>
      {a && <Etiqueta tono={causa ? "atencion" : "neutro"}>{causa ?? "Sin clasificar"}</Etiqueta>}
      <button type="button" onClick={() => quitar(id)} aria-label={`Quitar ${nombre}`}
        className="ml-auto inline-flex min-h-11 min-w-11 items-center justify-center rounded text-secundario hover:text-texto sm:min-h-8 sm:min-w-8"><X aria-hidden="true" size={16} /></button>
    </li>
  );
}

function TooltipComparar({ active, payload, label, nombres, formato }) {
  if (!active || !payload?.length) return null;
  const fila = payload[0].payload;
  return (
    <div className="max-w-64 rounded-lg border border-borde bg-tarjeta px-3 py-2 text-xs shadow-md">
      <p className="numero font-semibold">{label === 0 ? "En la caída" : `${label > 0 ? "+" : "−"}${Math.abs(Math.round(label))} min`}</p>
      {nombres.map((n) => (fila[n.clave] === null || fila[n.clave] === undefined ? null : (
        <p key={n.clave} className="flex items-center gap-2">
          <span aria-hidden="true" className="inline-block h-0.5 w-3 shrink-0" style={{ background: n.color }} />
          <span className="min-w-0 truncate text-secundario">{n.nombre}</span>
          <span className="numero ml-auto pl-2 font-semibold">{formato(fila[n.clave])}</span>
        </p>
      )))}
    </div>
  );
}

const AYUDA_REAL = "Valores tal como los guarda cada alarma. El minuto 0 es el inicio de la caída; las lecturas de 5 min se dibujan como escalones, sin inventar valores entre una y otra.";
const AYUDA_RELATIVA = "Cada curva se mide contra lo habitual de su propia alarma: la mediana de las 6 h anteriores a la caída. Si esa mediana es 0 o no hay datos, la curva figura sin referencia y no se dibuja.";

function GraficoParametro({ parametro, vista, modo, items, eje, reducido }) {
  const relativo = modo === "relativo";
  const unidadCorta = vista.unidad === "% de lo habitual" ? "%" : vista.unidad;
  const nombres = items.map(({ a, i }, j) => ({ clave: `s${j}`, nombre: nombreAlarma(a), color: colorAlarma(i), trazo: trazoAlarma(i) }));
  const hayDatos = vista.series.some((s) => s.dibujada) && vista.filas.some((f) => nombres.some((n) => f[n.clave] !== null));
  const escalon = parametro.escalon !== undefined;
  const referencia = relativo ? (parametro.modoRelativo === "porcentaje" ? 100 : 0) : null;
  const formato = (v) => (relativo
    ? `${parametro.modoRelativo === "porcentaje" ? "" : v > 0 ? "+" : ""}${Number(v.toFixed(1)).toLocaleString("es")} ${unidadCorta}`
    : (parametro.id === "clientes" ? `${v.toLocaleString("es")}` : parametro.id === "snr" || parametro.id === "rssi" ? formatoValor(parametro.campo, v)
      : `${Number(v.toFixed(parametro.decimales)).toLocaleString("es")} ${vista.unidad}`));
  const dominio = relativo || parametro.id === "snr" || parametro.id === "rssi" ? ["auto", "auto"] : [0, "auto"];
  return (
    <section className="min-w-0 rounded-xl border border-borde bg-tarjeta p-3" aria-label={parametro.nombre}>
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-1 text-sm font-semibold">
          {parametro.nombre}
          <span className="numero rounded border border-borde px-1.5 text-xs font-normal text-secundario" title={TEXTO_UNIDAD[vista.unidad] ?? vista.unidad}>{vista.unidad}</span>
          <Ayuda texto={`${relativo ? AYUDA_RELATIVA : AYUDA_REAL}${parametro.id === "snr" || parametro.id === "rssi" ? " Es la mediana de los clientes en línea." : ""}`} />
        </h2>
      </div>
      <ul className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs">
        {items.map(({ a, i }, j) => (
          <li key={a.id} className="flex items-center gap-1">
            <svg aria-hidden="true" width="18" height="6"><line x1="0" y1="3" x2="18" y2="3" stroke={colorAlarma(i)} strokeWidth="3" strokeDasharray={trazoAlarma(i)} /></svg>
            <span className={vista.series[j].dibujada ? "" : "text-secundario"}>{nombreAlarma(a)}{!vista.series[j].dibujada && <span className="text-critico-texto"> · sin referencia</span>}</span>
          </li>
        ))}
      </ul>
      {!hayDatos ? <p className="mt-2 rounded-lg border border-borde bg-fondo p-4 text-sm text-secundario">Sin datos para comparar.</p> : (
        <div role="img" aria-label={`Gráfico de ${parametro.nombre} en ${TEXTO_UNIDAD[vista.unidad] ?? vista.unidad}, curvas alineadas en el minuto 0 de la caída.`} className="mt-2 h-56">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={vista.filas} syncId={SYNC} syncMethod="value" margin={{ top: 14, right: 8, bottom: 0, left: 0 }}>
              <CartesianGrid vertical={false} stroke="var(--color-borde)" strokeOpacity={0.6} />
              <XAxis dataKey="t" type="number" domain={[eje.desde, eje.hasta]} allowDataOverflow ticks={ticksEje(eje)} tickFormatter={horas}
                stroke="var(--color-borde)" tick={{ fill: TEXTO, fontSize: 12 }} />
              <YAxis width={44} axisLine={false} tickLine={false} tick={{ fill: TEXTO, fontSize: 12 }} domain={dominio} allowDecimals={parametro.decimales > 0}
                tickFormatter={(v) => Number(Number(v).toFixed(1)).toLocaleString("es")}
                label={{ value: unidadCorta, angle: -90, position: "insideLeft", fill: TEXTO, fontSize: 12 }} />
              <Tooltip cursor={{ stroke: "var(--color-secundario)", strokeDasharray: "3 3" }} isAnimationActive={false}
                content={<TooltipComparar nombres={nombres.filter((_, j) => vista.series[j].dibujada)} formato={formato} />} />
              <ReferenceLine x={0} stroke="var(--color-texto)" strokeDasharray="4 3" label={{ value: "caída", position: "top", fill: "var(--color-texto)", fontSize: 12 }} />
              {referencia !== null && <ReferenceLine y={referencia} stroke="var(--color-sin-datos)" strokeDasharray="2 4" />}
              {nombres.map((n, j) => vista.series[j].dibujada && (
                <Line key={n.clave} dataKey={n.clave} name={n.nombre} type={escalon ? "stepAfter" : "linear"} stroke={n.color} strokeWidth={2} strokeDasharray={n.trazo}
                  connectNulls={false} isAnimationActive={!reducido}
                  dot={(p) => (p.value !== null && p.value !== undefined && vista.filas[p.index - 1]?.[n.clave] == null && vista.filas[p.index + 1]?.[n.clave] == null
                    ? <circle key={p.index} cx={p.cx} cy={p.cy} r={3} fill={n.color} /> : <g key={p.index} />)}
                  activeDot={{ r: 4 }} />
              ))}
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
    </section>
  );
}

// Cambios de frecuencia, potencia, GPS y reinicios del AP sobre la línea de tiempo de cada alarma.
function Discretos({ items, eje }) {
  const span = eje.hasta - eje.desde;
  const x = (t) => ((Math.min(eje.hasta, Math.max(eje.desde, t)) - eje.desde) / span) * 1000;
  const filas = items.map(({ a, i }) => ({ a, i, marcas: marcasDiscretas(a).filter((m) => m.t >= eje.desde && m.t <= eje.hasta) }));
  return (
    <section className="min-w-0 rounded-xl border border-borde bg-tarjeta p-3" aria-label="Cambios del AP">
      <h2 className="flex items-center gap-1 text-sm font-semibold">
        Cambios del AP
        <Ayuda texto={`Marcas donde cambió ${DISCRETOS_COMPARAR.map((d) => d.nombre.toLowerCase()).join(", ")} en la ventana de cada alarma. Solo coinciden en el tiempo con la caída; no dicen por qué ocurrió.`} />
      </h2>
      <ul className="mt-2 space-y-2">
        {filas.map(({ a, i, marcas }) => (
          <li key={a.id} className="text-xs">
            <p className="flex items-center gap-1"><svg aria-hidden="true" width="18" height="6"><line x1="0" y1="3" x2="18" y2="3" stroke={colorAlarma(i)} strokeWidth="3" strokeDasharray={trazoAlarma(i)} /></svg>{nombreAlarma(a)}</p>
            <svg viewBox="0 0 1000 24" preserveAspectRatio="none" className="mt-1 h-6 w-full" role="img"
              aria-label={marcas.length ? `${marcas.length} cambios en la ventana` : "Sin cambios en la ventana"}>
              <line x1="0" x2="1000" y1="12" y2="12" stroke="var(--color-borde)" strokeWidth="2" />
              <line x1={x(0)} x2={x(0)} y1="0" y2="24" stroke="var(--color-texto)" strokeWidth="2" strokeDasharray="6 4" />
              {marcas.map((m, k) => <rect key={k} x={x(m.t) - 3} y="3" width="6" height="18" fill={colorAlarma(i)}><title>{`${m.nombre}: ${m.antes} a ${m.despues}`}</title></rect>)}
            </svg>
            <p className="text-secundario">
              {marcas.length === 0 ? "Sin cambios en la ventana." : marcas.map((m) => `${m.nombre} ${m.antes} → ${m.despues} (${m.t === 0 ? "en la caída" : `${m.t > 0 ? "+" : "−"}${Math.abs(Math.round(m.t))} min`})`).join(" · ")}
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}

export default function Comparar() {
  const [params] = useSearchParams();
  const navegar = useNavigate();
  const reducido = useMovimientoReducido();
  const ids = useMemo(() => idsDeUrl(params.get("ids")), [params]);
  const { estado, reintentar } = useAlarmas(ids);
  const [modoElegido, setModoElegido] = useState(null); // null: lo predeterminado (clientes comparado con lo habitual, el resto real)
  const [buscando, setBuscando] = useState(false);
  const irA = (lista) => navegar(urlComparar(lista), { replace: true });

  // El color de cada alarma sale de su lugar en la URL, también en los gráficos (aunque otra no se haya encontrado).
  const items = useMemo(
    () => ids.flatMap((id, i) => (estado[id]?.estado === "lista" ? [{ a: estado[id].datos, i }] : [])),
    [ids, estado],
  );
  const lista = useMemo(() => items.map((x) => x.a), [items]);
  const eje = useMemo(() => ejeComparar(lista), [lista]);
  const vistas = useMemo(
    () => PARAMETROS_COMPARAR.map((p) => {
      const modo = modoElegido ?? (p.id === "clientes" ? "relativo" : "real");
      return { p, modo, vista: vistaParametro(lista, p.id, modo, eje) };
    }),
    [lista, eje, modoElegido],
  );

  return (
    <section className="min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-semibold">Comparar alarmas</h1>
        <div className="flex flex-wrap items-center gap-2">
          <div role="group" aria-label="Modo de los valores" className="inline-flex overflow-hidden rounded border border-borde">
            {[[null, "Predeterminado"], ["real", "Valores reales"], ["relativo", "Comparado con lo habitual"]].map(([v, t]) => {
              const activo = modoElegido === v;
              return (
                <button key={String(v)} type="button" aria-pressed={activo} onClick={() => setModoElegido(v)}
                  className={`min-h-11 px-3 text-sm sm:min-h-9 ${activo ? "bg-acento font-semibold text-sobre-acento" : "bg-tarjeta hover:bg-fondo"}`}>{t}</button>
              );
            })}
          </div>
          <Ayuda texto="Predeterminado: Clientes comparado con lo habitual (% de lo habitual) y el resto en valores reales. Los otros dos modos valen para todos los gráficos." />
          <button type="button" aria-expanded={buscando} disabled={ids.length >= MAX_COMPARAR} onClick={() => setBuscando((b) => !b)} className={`${BOTON} disabled:opacity-50`}>
            <Plus aria-hidden="true" size={16} />Agregar alarma
          </button>
        </div>
      </div>
      <p className="mt-1 text-sm text-secundario">Curvas alineadas en la caída (minuto 0), de −6 h a +1 h después de la recuperación más larga. Hasta {MAX_COMPARAR} alarmas.</p>

      {buscando && <Buscador elegidas={ids} lleno={ids.length >= MAX_COMPARAR} agregar={(id) => irA([...ids, id])} />}

      {ids.length === 0 ? (
        <p className="mt-4 rounded border border-borde bg-tarjeta p-4 text-secundario">
          No hay alarmas elegidas. Usa Agregar alarma o elígelas desde <Link to="/alarmas" className="underline underline-offset-2">Alarmas</Link>.
        </p>
      ) : (
        <>
          <ul aria-label="Alarmas comparadas" className="mt-3 grid grid-cols-1 gap-2 md:grid-cols-2">
            {ids.map((id, i) => <ItemLeyenda key={id} i={i} id={id} info={estado[id]} quitar={(q) => irA(ids.filter((x) => x !== q))} reintentar={reintentar} />)}
          </ul>
          {lista.length === 0 && ids.some((id) => estado[id]?.estado !== "no_encontrada" && estado[id]?.estado !== "error") && (
            <p role="status" className="mt-4 flex items-center gap-2 text-secundario"><Loader2 aria-hidden="true" size={16} className="animate-spin" />Cargando</p>
          )}
          {lista.length > 0 && (
            <div className="mt-3 grid grid-cols-1 gap-3 lg:grid-cols-2">
              {vistas.map(({ p, modo, vista }) => <GraficoParametro key={p.id} parametro={p} vista={vista} modo={modo} items={items} eje={eje} reducido={reducido} />)}
              <div className="lg:col-span-2"><Discretos items={items} eje={eje} /></div>
            </div>
          )}
        </>
      )}
    </section>
  );
}
