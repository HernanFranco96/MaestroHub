# Vigía NOC: Ahora y Alarmas (bloque 1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que el NOC vea en «Ahora» las alarmas activas agrupadas por torre con clientes perdidos, gravedad y motivo probable (lista + detalle al lado), tenga un historial «Alarmas» agrupado con atajos, reciba avisos en la pestaña y pueda elegir tema oscuro.

**Architecture:** Las reglas (gravedad, tipo, motivo) son funciones puras del backend (`alarmas/vista.js`). Una colección chica `alarmas_vista` guarda una fila por alarma (incidente o evento suelto) que el motor refresca en cada ronda para las activas y las rutas al reconocer/clasificar; `/api/ahora` y `/api/alarmas?agrupar=1` leen de ahí. El frontend solo muestra lo que llega y decide los avisos comparando la lista de activas.

**Tech Stack:** Node 22 + Express + Mongo 4.4 (driver nativo vía mongoose), React 19 + Vite + Tailwind 4 + lucide-react + recharts, `node --test`.

**Spec:** `docs/superpowers/specs/2026-11-30-vigia-noc-alarmas-design.md` (leerlo junto con este plan). Refinamiento de este plan sobre la spec: los valores de `vista` se guardan en la colección propia `alarmas_vista` (no como campo de `eventos`/`incidentes`) para listar y filtrar sin leer documentos pesados; misma idea («se guardan, no se recalculan»). Y los avisos no necesitan cambios en el socket: el evento `alarma` que ya existe hace recargar `/api/ahora`, y el navegador compara las `alarmasActivas` anteriores con las nuevas.

## Global Constraints

- Español en interfaz, código, nombres y mensajes de commit (como el resto del repo). Commits con `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Mongo 4.4: sin `$getField` ni operadores 5.0+. Toda lectura con `limit` y `maxTimeMS` (patrón de `repos/*.js`).
- Nada de consultas nuevas por ronda que escaneen colecciones grandes (`alarmas`, `metricas_ap`, `estado_ap`); la VM tiene 2 núcleos y comparte con Centinela.
- AP de la lista negra (`config.excluidos`) fuera de todo: vistas, conteos de AP de la torre, avisos.
- Colores: solo tokens de `frontend/src/tema.css`; nunca solo color para significar (siempre texto). Íconos lucide, sin emojis.
- Gravedad: **critica** si `todaLaTorre`, o `clientesAhora === 0 && clientesAntes >= 5`, o perdidos ≥ 50; **alta** si perdidos 20–49; **media** si < 20; **info** si la causa clasificada es `corte_luz` (gana sobre todo).
- Torre sin contacto: ≥ 2 eventos, todos clase `ap_sin_contacto`, `max(inicioTs) − min(inicioTs) ≤ 120000` ms. No se oculta sola.
- Causas existentes sin cambios (`backend/src/alarmas/causas.js`). Motivos con «Confirmar» → `radio_ap`: reinicio, canal, dfs, gps, interferencia, firmware. Sin «Confirmar»: sin_respuesta, torre_sin_contacto, sin_motivo.
- Avisos para gravedad ≥ la mínima del operador (por defecto `alta`); no al cargar la página; sin repetir por evento ya avisado; notificación del navegador solo con `window.isSecureContext && "Notification" in window`.
- Preferencias del operador (tema, sonido, gravedad mínima) en `localStorage` con try/catch; sin ellas, valores por defecto.
- Pruebas: backend `cd backend && bash tests/mongo-prueba.sh up && npm test` (y `down` al terminar); frontend `cd frontend && npm test`. Todo verde antes de cada commit.

## Review Focus

1. Una alarma ya activa al abrir la página: el título muestra el contador pero no suena ni notifica.
2. Un evento suelto que se suma a un incidente mientras está activo: no vuelve a avisar; una URL `/?alarma=<idEvento>` abre el incidente.
3. AP en lista negra: no aparecen en `alarmas_vista` ni cuentan en «N de M AP de la torre».
4. Si refrescar las vistas falla (Mongo lento), la ronda del motor sigue y se registra el error.
5. Evento sin `referencia` (clientesAntes desconocido): se muestra «? → N», gravedad por `todaLaTorre` o `media`, sin errores.

Cada uno tiene su prueba en la tarea dueña (marcada «RF n»).

---

### Task 1: Reglas puras de la vista de una alarma

**Files:**
- Create: `backend/src/alarmas/vista.js`
- Test: `backend/tests/alarmas.vista.test.js`

**Interfaces:**
- Produces:
  - `GRAVEDADES = ["critica", "alta", "media", "info"]` (orden de mayor a menor).
  - `motivoDe(evidencia: object|null, clase: string) -> { clave: string, texto: string, senales: Array<{ clave, texto, ok: boolean, valor: string|null }> }`. Claves y textos en este orden de precedencia: `sin_respuesta` «AP sin respuesta» (clase `ap_sin_contacto`); `reinicio` «El AP se reinició» (cambio de `rebCnt` con `despues > antes`); `canal` «Cambio de canal» (`rfFreq` o `chWidth`); `dfs` «DFS (radar)» (`dfsSts`); `gps` «Pérdida de GPS / sincronismo» (cambio de `gpsSync` o `gpsSats` con estado `fuera`); `interferencia` «Interferencia o canal saturado» (`retransDl` o `frameDl` con estado `fuera`); `firmware` «Cambio de firmware»; `sin_motivo` «Sin motivo visible». `senales` lista las siete comprobaciones (sin `sin_motivo`) con `ok: true` si NO se dio. Evidencia: `{ valores: [{ campo, ultimo, estado }], cambiosDiscretos: [{ campo, antes, despues, ts }] }` (ver `comparador/evidencia.js`).
  - `motivoDeGrupo(motivos: Array<{clave,texto}>) -> { clave, texto }`: el más frecuente (empate: el de mayor precedencia); con más de uno, texto «k de n AP: <texto>».
  - `causaSugerida(claveMotivo: string) -> "radio_ap" | null`.
  - `esTorreSinContacto(eventos: Array<{ clase, inicioTs }>) -> boolean`.
  - `tipoDe({ torreSinContacto, todaLaTorre, clases: string[] }) -> "torre_sin_contacto" | "toda_la_torre" | "ap_sin_respuesta" | "caida_clientes"` (en ese orden de precedencia; `ap_sin_respuesta` si todas las clases son `ap_sin_contacto`).
  - `gravedadDe({ clientesAntes: number|null, clientesAhora: number|null, todaLaTorre: boolean, causa: string|null }) -> string`.
  - `armarVista({ unidad, eventos, clientesPorMac, apsDeTorre, clasificaciones, ahora }) -> VistaAlarma` donde `unidad` es un incidente (`{ _id, alcance, clave, rotulo, estado, inicioTs, finTs, eventoIds }`) o un evento suelto; `eventos` sus eventos; `clientesPorMac: Map<mac, number> | null` (null = conservar `clientesAhora` previo, ver Task 2); `apsDeTorre: number|null`; `clasificaciones: Map<eventoId, { causa, usuario }>`. `VistaAlarma`:
    `{ _id, alcance: "ap"|"torre"|"red", torre, red, nombre, macs, eventoIds, estado, inicioTs, finTs, clientesAntes, clientesAhora, clientesPerdidos, apAfectados, apTorre, todaLaTorre, torreSinContacto, tipo, gravedad, motivo: { clave, texto }, senales, causaSugerida, causa, reconocidoPor, actualizada }`.
    `clientesAntes` = suma de `referencia` (null si alguna falta); `clientesAhora` = suma de `clientesPorMac` de sus macs (activas) o de `clientesAlCierre` (cerradas); `clientesPerdidos = max(0, antes − ahora)` o null; `todaLaTorre = alcance === "torre" && apAfectados >= apTorre && apTorre >= 2`; `causa` = la clasificación más repetida entre sus eventos (null si ninguna).

- [ ] **Step 1: Write the failing tests** en `backend/tests/alarmas.vista.test.js`:
  - `motivoDe`: evidencia con `cambiosDiscretos: [{ campo: "rebCnt", antes: 3, despues: 4 }]` → `clave "reinicio"`; clase `ap_sin_contacto` con la misma evidencia → `"sin_respuesta"`; `valores: [{ campo: "retransDl", estado: "fuera" }]` → `"interferencia"`; evidencia `null` → `"sin_motivo"` y 7 señales todas `ok: true`.
  - `motivoDeGrupo([reinicio×7, sin_motivo×2])` → `{ clave: "reinicio", texto: "7 de 9 AP: El AP se reinició" }`.
  - `causaSugerida("canal") === "radio_ap"`, `causaSugerida("sin_respuesta") === null`.
  - `esTorreSinContacto`: 3 eventos `ap_sin_contacto` con inicios 0, 60000, 120000 → true; con 120001 → false; uno solo → false; uno `caida_clientes` → false.
  - `gravedadDe`: `{ 270, 8, true, null }` → `"critica"`; `{ 10, 0, false, null }` → `"critica"`; `{ 4, 0, false, null }` → `"media"`; `{ 65, 15, false, null }` → `"critica"` (50 perdidos); `{ 65, 40, false, null }` → `"alta"`; `{ 30, 15, false, null }` → `"media"`; cualquier caso con `causa: "corte_luz"` → `"info"`; **RF 5:** `{ null, 3, false, null }` → `"media"` y `{ null, 0, true, null }` → `"critica"`.
  - `armarVista` con un incidente de torre de 3 eventos (referencias 20/30/40, clientes ahora 0/1/2, `apsDeTorre: 3`) → `clientesAntes 90, clientesAhora 3, clientesPerdidos 87, todaLaTorre true, tipo "toda_la_torre", gravedad "critica", apAfectados 3, apTorre 3`; un evento suelto cerrado con `clientesAlCierre: 12`, `referencia: 30` → `clientesAhora 12, alcance "ap"`; **RF 5:** evento sin `referencia` → `clientesAntes null, clientesPerdidos null` sin lanzar.
- [ ] **Step 2:** `cd backend && node --test tests/alarmas.vista.test.js` → FAIL (módulo inexistente).
- [ ] **Step 3:** Implementar las funciones de arriba en `backend/src/alarmas/vista.js` (puras: sin reloj, base ni red; `ahora` entra por parámetro).
- [ ] **Step 4:** `node --test tests/alarmas.vista.test.js` → PASS.
- [ ] **Step 5:** Commit `feat(alarmas): reglas de la vista de una alarma (gravedad, tipo, motivo)`.

### Task 2: Colección `alarmas_vista` y su repositorio

**Files:**
- Create: `backend/src/repos/vistas.js`
- Test: `backend/tests/repos.vistas.test.js`

**Interfaces:**
- Consumes: `armarVista`, `GRAVEDADES` (Task 1); `Evento`, `Incidente`, `Alarma`, `Ap` (modelos existentes).
- Produces:
  - `asegurarIndicesVistas()`: índices `{ inicioTs: -1 }`, `{ estado: 1, inicioTs: -1 }`, `{ gravedad: 1, inicioTs: -1 }`, `{ eventoIds: 1 }`, y TTL de 365 días sobre `fecha` (Date de `inicioTs`), igual que `eventos`.
  - `unidadDe(id: string) -> string|null`: id de la unidad que contiene a `id` (el incidente si `id` es un evento con `incidenteId`; si no, el mismo `id`; null si no existe).
  - `refrescarVistas({ ids: string[], clientesPorMac: Map|null, excluidos: Set<string>, ahora: number }) -> number`: para cada id (evento o incidente) resuelve su unidad, lee sus eventos y la clasificación de sus alarmas (`alarmas`, proyección `{ "clasificacion.causa": 1, "clasificacion.usuario": 1, reconocidoPor: 1 }`), cuenta los AP de la torre en `aps` sin excluidos, arma la vista y hace upsert; si un evento pertenece a un incidente, borra su vista suelta (`_id` = id del evento). Con `clientesPorMac: null` conserva el `clientesAhora` guardado. Devuelve cuántas escribió. Saltea eventos de AP excluidos.
  - `idsActivos() -> string[]`: `_id` de vistas con `estado` en `["abierto", "reconocido"]` (límite 500).
  - `listarVistas(filtro: object, { skip, limit }) -> VistaAlarma[]` (pide `limit + 1`, orden `inicioTs: -1`) y `contarVistas(filtro) -> number` (tope 100000), mismo patrón que `listarAlarmas`/`contarAlarmas`.
  - `leerVistas(ids: string[]) -> VistaAlarma[]`.
- [ ] **Step 1: Write the failing tests** (`describe` con `skip: motivoSalto`, `conectarMongoPrueba`, `dropDatabase` en `before`, como `repos.usuarios.test.js`):
  - Fixture: `aps` con 3 AP de la torre «T1» y 1 de la torre «T1» excluido; incidente `torre|T1|1000` con 3 eventos abiertos. `refrescarVistas({ ids: [incidenteId], clientesPorMac: new Map([[macA,0],[macB,1],[macC,2]]), excluidos: new Set([macX]), ahora })` → 1 vista con `apTorre 3`, `todaLaTorre true`, `gravedad "critica"` (**RF 3**: el excluido no cuenta).
  - Un evento suelto con vista propia que después recibe `incidenteId`: `refrescarVistas({ ids: [idEvento] })` deja solo la vista del incidente; `unidadDe(idEvento)` devuelve el id del incidente (**RF 2**).
  - `refrescarVistas` con `clientesPorMac: null` conserva el `clientesAhora` anterior.
  - `listarVistas({ gravedad: { $in: ["critica"] } }, { skip: 0, limit: 10 })` y `contarVistas` devuelven la del incidente; `idsActivos()` la incluye y tras cerrar el incidente y refrescar, no.
- [ ] **Step 2:** `bash tests/mongo-prueba.sh up && node --test tests/repos.vistas.test.js` → FAIL.
- [ ] **Step 3:** Implementar `backend/src/repos/vistas.js` (driver nativo vía `mongoose.connection.db.collection("alarmas_vista")`, como `repos/sesiones.js`; `maxTimeMS` 10000).
- [ ] **Step 4:** Mismo comando → PASS.
- [ ] **Step 5:** Commit `feat(alarmas): colección alarmas_vista con una fila por alarma`.

### Task 3: Mantener las vistas al día (motor, rutas, relleno)

**Files:**
- Modify: `backend/src/motor/motor.js` (en `ejecutarRonda`, antes de `for (const a of alarmas) await emitirAlarma(a)`), `backend/app.js`, `backend/src/rutas/eventos.js` (reconocer/cerrar evento e incidente), `backend/src/rutas/alarmas.js` (clasificar)
- Create: `backend/scripts/rellenar-vistas.js`
- Test: `backend/tests/motor.test.js` (agregar), `backend/tests/rutas.alarmas.test.js` (agregar), `backend/tests/rutas.test.js` (agregar)

**Interfaces:**
- Consumes: `refrescarVistas`, `idsActivos`, `unidadDe`, `asegurarIndicesVistas` (Task 2).
- Produces:
  - `crearMotor({ ..., refrescarVistas = async () => {} })`: opción nueva. En cada ronda no replay llama `refrescarVistas({ ids: [...alarmas.map((a) => a.id), ...(await idsActivosDe())], clientesPorMac })` con `clientesPorMac` armado de `evaluables` (`mac → clientesOnline`), dentro de `try/catch` que registra `"Motor: no se pudieron refrescar las vistas de alarmas"` y sigue (**RF 4**).
  - En `app.js`: `refrescarVistas` del motor = `(args) => reposVistas.refrescarVistas({ ...args, excluidos: <Set de config.excluidos en mayúsculas>, ahora: Date.now() })` y la lista de activos con `reposVistas.idsActivos`. `asegurarIndicesVistas()` al arrancar junto con los demás índices.
  - Rutas: tras reconocer/cerrar un evento o incidente y tras clasificar una alarma, `refrescarVistas({ ids: [id], clientesPorMac: null })`.
  - Ruta nueva `PUT /api/incidentes/:id/clasificacion` (cuerpo igual a `PUT /api/alarmas/:id/clasificacion`, validado con `leerClasificacion`): clasifica la alarma de cada `eventoIds` del incidente que exista (`asegurarAlarma` + `clasificarAlarma`) y refresca la vista; 404 `incidente_no_encontrado`.
  - `backend/scripts/rellenar-vistas.js [--desde ISO]`: recorre incidentes y eventos sueltos con `inicioTs >= desde` (por defecto todo) en tandas de 200 y llama `refrescarVistas({ ids, clientesPorMac: null })`; imprime `{ procesadas, ms }`. Se copia en la imagen igual que los demás scripts del backend.
- [ ] **Step 1: Write the failing tests:**
  - Motor: con un `refrescarVistas` falso que registra llamadas, una ronda que abre un evento lo llama con ese id y `clientesPorMac` con el valor de la ronda; un `refrescarVistas` que lanza no impide que se emita la alarma ni que la ronda devuelva `{ salud }`, y el logger recibe el error (**RF 4**).
  - Rutas: `PUT /api/incidentes/:id/clasificacion` con `{ causa: "corte_luz" }` deja `clasificacion.causa` en las alarmas de sus eventos y la vista con `gravedad "info"`; id inexistente → 404.
  - Relleno: con 2 incidentes y 1 evento suelto en la base de prueba, correr la función exportada `rellenarVistas({ desde: 0 })` deja 3 vistas.
- [ ] **Step 2:** `node --test tests/motor.test.js tests/rutas.alarmas.test.js tests/rutas.test.js` → FAIL en las nuevas.
- [ ] **Step 3:** Implementar lo de arriba (exportar `rellenarVistas` desde el script para la prueba; el `main` solo corre si es el módulo principal).
- [ ] **Step 4:** `npm test` (backend completo) → PASS.
- [ ] **Step 5:** Commit `feat(alarmas): refrescar las vistas en cada ronda, al reconocer y al clasificar; relleno`.

### Task 4: API para Ahora y Alarmas agrupadas

**Files:**
- Modify: `backend/src/rutas/ahora.js`, `backend/src/rutas/alarmas.js`
- Test: `backend/tests/rutas.test.js`, `backend/tests/rutas.alarmas.test.js`

**Interfaces:**
- Consumes: `leerVistas`, `idsActivos`, `listarVistas`, `contarVistas`, `unidadDe` (Task 2).
- Produces:
  - `/api/ahora` agrega `alarmasActivas: VistaAlarma[]` (las de `idsActivos()`), ordenadas por `GRAVEDADES` y luego `clientesPerdidos` desc (null al final), sin `senales` (se piden al elegir). Se cachea con el resto de `/api/ahora`.
  - `GET /api/alarmas?agrupar=1` con filtros `gravedad` (lista separada por comas), `activas=1`, `sinReconocer=1`, `ocultarTorreSinContacto=1`, `red`, `q` (texto: nombre, torre o MAC, insensible a mayúsculas, escapado como regex literal), `desde`, `hasta`, `pagina` → `{ total, filas: VistaAlarma[] }` (50 por página). Sin `agrupar` la ruta sigue igual.
  - `GET /api/alarmas/vista/:id` → `VistaAlarma` completa (con `senales`) de la unidad de `:id` (resuelta con `unidadDe`); 404 si no hay.
- [ ] **Step 1: Write the failing tests:** `/api/ahora` con una vista activa crítica y otra media devuelve `alarmasActivas` en ese orden; `/api/alarmas?agrupar=1&gravedad=critica` filtra; `ocultarTorreSinContacto=1` excluye `torreSinContacto: true`; `q=t1` encuentra por torre; `/api/alarmas/vista/<idEvento>` de un evento dentro de un incidente devuelve la vista del incidente (**RF 2**).
- [ ] **Step 2:** Correr esas pruebas → FAIL.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** `npm test` (backend) → PASS.
- [ ] **Step 5:** Commit `feat(api): alarmas activas en /api/ahora y lista agrupada de alarmas`.

### Task 5: Tema oscuro

**Files:**
- Modify: `frontend/src/tema.css`, `frontend/src/utils/contraste.test.js`, `frontend/src/componentes/MenuLateral.jsx`, `frontend/src/main.jsx`
- Create: `frontend/src/utils/tema.js`, `frontend/src/utils/tema.test.js`

**Interfaces:**
- Produces:
  - En `tema.css`: bloque `[data-tema="oscuro"] { ... }` que redefine los mismos `--color-*` (fondo `#0B1120`, tarjeta `#111827`, borde `#1F2937`, texto `#F1F5F9`, secundario `#94A3B8`, lateral `#020617`; críticos/atención/normal con variantes «-texto» y «-fondo» claras sobre fondo oscuro) y tokens nuevos de gravedad para ambos temas: `--color-g-critica`, `--color-g-alta`, `--color-g-media`, `--color-g-info` (+ `-texto` y `-fondo`).
  - `utils/tema.js`: `leerTema(almacen = globalThis.localStorage, prefiereOscuro: boolean) -> "claro" | "oscuro"`, `guardarTema(tema, almacen)`, `aplicarTema(tema, raiz = document.documentElement)` (pone `data-tema`). Con `almacen` que lanza, `leerTema` devuelve según `prefiereOscuro` y `guardarTema` no lanza.
  - Botón «Tema claro/oscuro» (ícono `Sun`/`Moon`, con texto accesible) en el pie del menú lateral; `main.jsx` aplica el tema antes de montar.
- [ ] **Step 1: Write the failing tests:** `contraste.test.js` lee también el bloque oscuro y exige ≥ 4,5:1 para cada par texto/fondo que ya comprueba en claro (y para los `-texto` de gravedad sobre tarjeta y sobre su `-fondo`); `tema.test.js`: sin dato guardado y `prefiereOscuro: true` → `"oscuro"`; guardado `"claro"` gana; almacén que lanza → no lanza.
- [ ] **Step 2:** `cd frontend && npm test` → FAIL.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** `npm test` → PASS.
- [ ] **Step 5:** Commit `feat(ui): tema oscuro opcional por operador`.

### Task 6: Piezas comunes de una alarma (frontend)

**Files:**
- Create: `frontend/src/utils/alarmasNoc.js`, `frontend/src/utils/alarmasNoc.test.js`, `frontend/src/componentes/ChipGravedad.jsx`, `frontend/src/componentes/ResumenAlarma.jsx`
- Modify: `frontend/src/utils/alarma.js` (lista de causas: solo si hace falta para «Corregir»)

**Interfaces:**
- Consumes: `VistaAlarma` (Task 1, por API Task 4); `DialogoReconocer.jsx` existente para «Corregir».
- Produces:
  - `utils/alarmasNoc.js`: `ETIQUETA_GRAVEDAD = { critica: "Crítica", alta: "Alta", media: "Media", info: "Info" }`; `ETIQUETA_TIPO = { torre_sin_contacto: "Torre sin contacto (luz o enlace)", toda_la_torre: "Toda la torre", ap_sin_respuesta: "AP sin respuesta", caida_clientes: "Caída de clientes" }`; `textoEstado(vista) -> string` («Activa · sin reconocer», «Activa · reconocida», «Cerrada · <usuario>» o «Cerrada · se recuperó»); `textoClientes(vista) -> string` («270 → 8», «? → 3»); `textoDonde(vista) -> string` («Iglesia Adoración · 9 de 9 AP», «AP217 · Nahuel Huapi»); `ordenarActivas(vistas) -> vistas`.
  - `ChipGravedad({ gravedad })`: chip con texto y tokens `g-*`.
  - `ResumenAlarma({ vista, alCambiar })`: título, gravedad, estado, clientes, «Motivo probable: <texto>», lista de `senales` (ícono `Check`/`X` + texto + valor), botones «Confirmar motivo» (solo si `causaSugerida`; llama reconocer + `PUT` de clasificación de evento o incidente según `alcance`), «Corregir» (abre `DialogoReconocer` con la causa sugerida preseleccionada) y «Abrir detalle». Para `tipo === "torre_sin_contacto"` muestra la leyenda «Confirmar luz o enlace en las otras herramientas».
- [ ] **Step 1: Write the failing tests** (`alarmasNoc.test.js`): los cuatro textos con vistas de ejemplo (incidente 9 AP 270→8 reconocido; evento cerrado recuperado; evento sin referencia → «? → 3»); `ordenarActivas` pone crítica antes que alta y, a igual gravedad, más perdidos primero (null al final).
- [ ] **Step 2:** `npm test` → FAIL.
- [ ] **Step 3:** Implementar utils y componentes.
- [ ] **Step 4:** `npm test` → PASS y `npx vite build` sin errores (desde `~/MaestroHub/frontend`, no desde un worktree con node_modules enlazado: ahí no resuelve las fuentes).
- [ ] **Step 5:** Commit `feat(ui): resumen de alarma con motivo probable y gravedad`.

### Task 7: Pantalla «Ahora»: lista + detalle

**Files:**
- Modify: `frontend/src/paginas/Ahora.jsx`, `frontend/src/hooks/useTiempoReal.js` (pasar `alarmasActivas`), `frontend/src/componentes/GrillaAps.jsx` (nombre completo en `title`, leyenda de «S/C» y «!», resaltar filas con alarma activa)
- Create: `frontend/src/componentes/ListaAlarmasActivas.jsx`, `frontend/src/componentes/PanelAlarma.jsx`, `frontend/src/utils/ahoraNoc.js`, `frontend/src/utils/ahoraNoc.test.js`

**Interfaces:**
- Consumes: `ResumenAlarma`, `ChipGravedad`, `ordenarActivas` (Task 6); `GET /api/alarmas/vista/:id` (Task 4); `GraficoArea` existente.
- Produces:
  - `utils/ahoraNoc.js`: `variacionHora(grilla) -> number|null` (suma de clientes de la última columna con datos contra la primera de la grilla de la última hora, en %; null sin datos); `fraseEstado(alarmasActivas) -> { nivel: "bien"|"atencion"|"critico", texto }` («Sin pérdidas de clientes», «2 alarmas activas · 318 clientes perdidos»); `elegida(alarmasActivas, idEnUrl) -> id|null` (el de la URL si está; si no, la primera).
  - Diseño (spec «Pantalla Ahora»): franja con «En vivo · datos de hace N s» (aviso «datos viejos» con la frescura existente), AP en línea, clientes, variación vs. 1 h; columna izquierda `ListaAlarmasActivas`; derecha `PanelAlarma` (curva de clientes de la alarma guardada si existe, si no la del AP/torre en las últimas 6 h, + `ResumenAlarma`); sin alarmas: franja verde y últimas cerradas a la derecha; elegir actualiza `?alarma=<id>`; abajo la grilla.
- [ ] **Step 1: Write the failing tests** (`ahoraNoc.test.js`): `variacionHora` con columnas de 100 y 93 clientes → −7; sin datos → null; `fraseEstado([])` → nivel `bien`; con una crítica de 262 perdidos y una alta de 56 → `critico`, «2 alarmas activas · 318 clientes perdidos»; `elegida` con id inexistente → primera.
- [ ] **Step 2:** `npm test` → FAIL.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** `npm test` → PASS; `npx vite build` OK.
- [ ] **Step 5:** Commit `feat(ui): Ahora con lista de alarmas activas y detalle al lado`.

### Task 8: Pantalla «Alarmas» agrupada y cabecera del detalle

**Files:**
- Modify: `frontend/src/paginas/Alarmas.jsx`, `frontend/src/utils/alarmas.js`, `frontend/src/utils/alarmas.test.js`, `frontend/src/paginas/Alarma.jsx`, `frontend/src/paginas/Incidente.jsx`

**Interfaces:**
- Consumes: `GET /api/alarmas?agrupar=1` (Task 4), `ChipGravedad`, `ResumenAlarma`, textos de Task 6.
- Produces:
  - `utils/alarmas.js`: `ATAJOS = [{ clave: "hoy" }, { clave: "activas" }, { clave: "sinReconocer" }, { clave: "criticas" }, { clave: "ocultarTorreSinContacto" }]`; `paramsDeAtajos(atajos: Set, filtros) -> URLSearchParams` (siempre con `agrupar=1`; `hoy` → `desde` = 00:00 local; `criticas` → `gravedad=critica`); `atajosDeUrl(search) -> Set` (ida y vuelta con la URL).
  - Pantalla: chips de atajos con cantidad, buscador único, «Más filtros ▾» con el formulario actual, tabla Gravedad · Cuándo · Dónde · Clientes · Tipo y motivo · Estado; fila de torre desplegable con sus AP (`antes → ahora` y enlace a la alarma de cada AP con su casilla para Comparar).
  - `Alarma.jsx` e `Incidente.jsx`: cabecera con `ResumenAlarma` de `GET /api/alarmas/vista/:id`; el resto de la página igual.
- [ ] **Step 1: Write the failing tests** (`alarmas.test.js`): `paramsDeAtajos(new Set(["criticas","activas"]))` incluye `agrupar=1&activas=1&gravedad=critica`; `atajosDeUrl(paramsDeAtajos(s).toString())` devuelve `s`; `hoy` pone `desde` a medianoche local.
- [ ] **Step 2:** `npm test` → FAIL.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** `npm test` → PASS; `npx vite build` OK.
- [ ] **Step 5:** Commit `feat(ui): Alarmas agrupadas por torre con atajos; cabecera con motivo en el detalle`.

### Task 9: Avisos

**Files:**
- Create: `frontend/src/utils/avisos.js`, `frontend/src/utils/avisos.test.js`, `frontend/src/hooks/useAvisos.js`
- Modify: `frontend/src/componentes/Marco.jsx` (montar `useAvisos`), `frontend/src/paginas/Cuenta.jsx` (preferencias: sonido sí/no, gravedad mínima, probar sonido)

**Interfaces:**
- Consumes: `alarmasActivas` del contexto en vivo (Task 7).
- Produces:
  - `decidirAvisos({ previas: VistaAlarma[] | null, actuales: VistaAlarma[], avisadas: Set<string>, minimo: "critica"|"alta"|"media" }) -> { avisar: VistaAlarma[], avisadas: Set<string> }`: con `previas === null` (primera carga) no avisa nada y marca como avisados todos los `eventoIds` actuales; después avisa una vista activa de gravedad ≥ `minimo` (y distinta de `info`) si tiene algún `eventoId` no avisado, o si su gravedad subió respecto de la misma vista en `previas` y ahora alcanza `minimo`.
  - `tituloPestana(sinReconocer: number) -> string`: `"(n) Alarmas · Vigía"` si n > 0, si no `"Vigía"`.
  - `leerPreferenciasAviso(almacen) -> { sonido: boolean, minimo }` (por defecto `{ sonido: false, minimo: "alta" }`, tolerante a almacén que lanza) y `guardarPreferenciasAviso(p, almacen)`.
  - `useAvisos(alarmasActivas)`: título; ícono de la pestaña con punto rojo (canvas sobre el favicon actual) mientras haya activas sin reconocer; beep corto con WebAudio si `sonido`; `new Notification(...)` solo si `window.isSecureContext && "Notification" in window` y permiso concedido.
- [ ] **Step 1: Write the failing tests** (`avisos.test.js`): **RF 1** primera carga con una crítica → `avisar` vacío; después aparece una crítica nueva → la avisa; **RF 2** un evento ya avisado que reaparece dentro de un incidente (mismo `eventoId`, otra vista) → no avisa; un incidente que suma un evento nuevo y pasa de media a crítica → avisa; una `info` nunca; `minimo: "critica"` ignora una alta; `tituloPestana(0) === "Vigía"`, `tituloPestana(2) === "(2) Alarmas · Vigía"`; **RF 5-bis** `leerPreferenciasAviso` con almacén que lanza → valores por defecto.
- [ ] **Step 2:** `npm test` → FAIL.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** `npm test` → PASS; `npx vite build` OK.
- [ ] **Step 5:** Commit `feat(ui): avisos en la pestaña, sonido opcional y preferencias`.

### Task 10: Relleno, revisión en el navegador y despliegue

**Files:**
- Modify: `docs/superpowers/specs/2026-11-30-vigia-noc-alarmas-design.md` (anotar la colección `alarmas_vista`)

- [ ] **Step 1:** Backend y frontend completos en verde (`npm test` en ambos, con el Mongo de prueba) y `docker compose build backend frontend` sin errores.
- [ ] **Step 2:** Relleno sobre una copia: `mongodump` de `maestrohub` a un volumen temporal, restaurar en el Mongo de prueba y correr `rellenar-vistas.js` contra él; anotar `{ procesadas, ms }` y revisar a mano 3 vistas (una de torre como Iglesia Adoración 30/11 10:26, un AP suelto, una torre sin contacto).
- [ ] **Step 3:** Etiquetar las imágenes actuales `:antes-noc`, desplegar `backend` y `frontend` (`docker compose up -d --no-deps backend frontend`), esperar `healthy`, correr el relleno en producción (`docker exec -i maestrohub-backend node scripts/rellenar-vistas.js`) y verificar `/api/salud` sin huecos.
- [ ] **Step 4:** Revisar en Chrome (login existente) Ahora, Alarmas, detalle de alarma e incidente, en claro y en oscuro: sin errores de consola, atajos y URL, Confirmar/Corregir sobre una alarma real, título de la pestaña al aparecer una alarma.
- [ ] **Step 5:** Commit de la nota en la spec, `git push origin vigia-epmp vigia-epmp:main`, apagar el Mongo de prueba.
