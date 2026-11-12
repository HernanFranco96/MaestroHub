# Vigía ePMP Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Renombrar MaestroHub a Vigía ePMP, rediseñar todas sus pantallas (estilo B), guardar automáticamente cada alarma con la historia del AP y de sus clientes, compararlas alineadas en la caída y cerrar la app con login propio y dos roles.

**Architecture:** Backend Express 5 + Mongo 4.4 (driver nativo en `repos/`): se agregan `auth/` (usuarios, sesiones, middleware) y `alarmas/` (ventana y extracción puras, armador que corre cada 5 min fuera de la ronda y lee las rondas gzip rodantes de `/rondas`). Frontend React 19 + Tailwind 4 + recharts: tema claro nuevo, marco con menú lateral, componentes de gráfico compartidos (`GraficoArea`, `FilaMetrica`), páginas nuevas (Entrar, Alarmas, Alarma, Comparar, Usuarios) y el resto reestilado. Nginx deja de pedir login básico; todo lo exige el backend.

**Tech Stack:** Node 22 (ESM), Express 5.2.1, mongoose 9.8.0 + driver nativo, socket.io 4.8.4, `node:crypto` (scrypt), `node:zlib`; React 19.2.8, react-router-dom 7.18.5, Tailwind 4.3.3, recharts 3.10.0, lucide-react 1.27.0; fuentes `@fontsource-variable/inter` y `@fontsource/jetbrains-mono` (nuevas, versión fija).

**Spec:** `docs/superpowers/specs/2026-11-12-vigia-epmp-design.md` (maquetas en `docs/superpowers/specs/maquetas/2026-11-12-vigia/`).

## Global Constraints

- Nombre visible: "Vigía ePMP" (menú: "Vigía"). Contenedores, volúmenes, base Mongo y carpeta siguen como `maestrohub`.
- Solo lectura de cnMaestro (`POST /cn-srv/login`, `GET /0/cn-srv/stats/devices`), certificado fijado; no se toca el colector salvo la grabación de rondas.
- Un hueco nunca cuenta como caída; un error en el armado de alarmas nunca llega al colector ni a la ronda.
- Sin `$lookup` por AP ni consultas sin límite: `maxTimeMS` en toda lectura de rutas y del armador; orden sobre índice (Mongo 4.4, sin AVX).
- `comparador/` y los módulos puros nuevos (`alarmas/ventana.js`, `alarmas/extraer.js`, `frontend/src/utils/*.js`) no usan reloj, base ni red.
- Vocabulario: "coincide", nunca "causa" para relaciones entre valores; "causa" solo como la clasificación que elige un operador.
- No tocar `ngn-app`, `oxidized`, `ngn-netops`; no borrar el volumen `maestrohub_mongo_data`.
- Límites: backend 400 MB, Mongo 700 MB; contenedores de solo lectura salvo `/tmp` y `/rondas`.
- Ventana de alarma: desde `inicioTs − 6 h` hasta `finTs + 1 h`; si no hay `finTs` o cerró `sin_recuperacion`, hasta `inicioTs + 24 h`. Alarmas sin TTL.
- Rondas: retención rodante de 24 h en `/rondas` (sin apagarse a las 48 h).
- Sesión: cookie `vigia_sesion`, `HttpOnly`, `SameSite=Strict`, `Path=/`, vencimiento fijo 12 h. Roles `admin` y `operador`.
- Causas: `corte_luz` "Corte de luz", `enlace` "Enlace / backhaul", `radio_ap` "Radio / AP", `reinicio_manual` "Reinicio manual", `clientes` "Clientes", `desconocida` "Desconocida", `otra` "Otra".
- Comparativa: hasta 8 alarmas; modo relativo: porcentaje para `clientes`, `dlTPut`, `ulTPut`, `frameDl`, `cpu`; diferencia para `snr`, `rssi`, `retransDl`, `dropCount`. Lo habitual = mediana en `[inicio − 6 h, inicio)`.
- Pruebas: backend `cd backend && bash tests/mongo-prueba.sh up && node --test --test-concurrency=1`; frontend `cd frontend && npm test && npm run lint && npm run build`. Todo verde antes de cada commit.
- Commits en la rama local `epmp-analisis`, sin push. Terminan con `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Trabajo en la VM 10.10.131.114, usuario `ngn`, en `/home/ngn/MaestroHub`. Antes de empezar cada tarea: `git status` limpio (otras personas usan `ngn`).

## Review Focus

1. Un archivo de ronda gzip truncado o ilegible dentro de la ventana: la alarma sigue armándose, cuenta el hueco (`huecosRondas`) y no se detiene el armador (prueba en Task 5).
2. Un evento que se reabre (recaída) después de que su alarma quedó cerrada: la alarma vuelve a abrirse y extiende `hasta` (prueba en Task 5).
3. La sesión vence con la pantalla abierta: la API da 401, el socket se corta y la interfaz lleva a `/entrar?volver=<ruta>`; al entrar vuelve ahí (pruebas en Tasks 2 y 8).
4. Comparar una alarma sin datos de clientes o con mediana 0: no rompe, esa curva figura "sin referencia" (prueba en Task 12).
5. Trece alarmas que se abren a la vez (incidente de torre, AP con 52 clientes): cada ronda se lee una sola vez para todas y el documento queda bajo 16 MB (prueba en Task 5).

---

### Task 1: Usuarios y contraseñas

**Files:**
- Create: `backend/src/auth/claves.js`, `backend/src/repos/usuarios.js`, `backend/scripts/crear-usuario.js`
- Test: `backend/tests/auth.claves.test.js`, `backend/tests/repos.usuarios.test.js`

**Interfaces:**
- Produces: `hashClave(clave: string): Promise<string>` (formato `scrypt$N$r$p$saltB64$hashB64`, N=16384, r=8, p=1, 32 bytes), `verificarClave(clave: string, hash: string): Promise<boolean>` (compara con `timingSafeEqual`; hash mal formado → `false`).
- Produces (repo, colección `usuarios`, `_id` = nombre en minúsculas `^[a-z0-9._-]{3,32}$`): `asegurarIndicesUsuarios()`, `crearUsuario({ usuario, nombre, rol, hash }): Promise<boolean>` (false si existe), `leerUsuario(usuario)`, `listarUsuarios()` (sin `hash`), `actualizarUsuario(usuario, { nombre?, rol?, activo?, hash? }): Promise<boolean>`, `contarAdminsActivos(): Promise<number>`. Documento: `{ _id, nombre, rol: "admin"|"operador", activo: true, hash, creado: Date, actualizado: Date }`.
- Produces: `node scripts/crear-usuario.js <usuario> <admin|operador> "<Nombre>"` lee la contraseña dos veces de stdin sin eco (mínimo 10 caracteres) y la crea o la resetea.

- [ ] **Step 1: Write the failing tests** — `hashClave` da formatos distintos para la misma clave (sal), `verificarClave("buena", await hashClave("buena")) === true`, con "mala" `false`, con `"basura"` `false`; repo: crear dos veces el mismo usuario → segunda `false`; `listarUsuarios()` no trae `hash`; `contarAdminsActivos()` cuenta solo `rol: "admin", activo: true`.
- [ ] **Step 2: Run** `node --test tests/auth.claves.test.js tests/repos.usuarios.test.js` → FAIL (módulos inexistentes).
- [ ] **Step 3: Implement** `claves.js` con `crypto.scrypt` promisificado y el repo con el patrón de `repos/config.js` (`mongoose.connection.collection`, `maxTimeMS: 5000`). Script con `readline` y `process.stdin.setRawMode`.
- [ ] **Step 4: Run** las pruebas → PASS; suite completa → PASS.
- [ ] **Step 5: Commit** `feat(auth): usuarios con contraseña scrypt y script para crearlos`.

### Task 2: Sesiones, middleware y rutas de acceso

**Files:**
- Create: `backend/src/auth/sesiones.js`, `backend/src/repos/sesiones.js`, `backend/src/rutas/sesion.js`, `backend/src/rutas/usuarios.js`
- Modify: `backend/app.js`, `backend/src/sockets.js`, `backend/src/rutas/config.js` (quitar `exigirUsuario`/`X-Remote-User`, usar `req.usuario`), `backend/src/rutas/eventos.js` (POST exigen sesión; guardan usuario)
- Test: `backend/tests/auth.sesiones.test.js`, `backend/tests/rutas.sesion.test.js`, `backend/tests/sockets.test.js`

**Interfaces:**
- Consumes: Task 1.
- Produces (colección `sesiones`, `_id` = sha256 hex del token; token aleatorio 32 bytes base64url; índice TTL `vence` 0 s): `crearSesion(usuario): Promise<{ token, vence }>`, `leerSesion(token): Promise<{ usuario, rol, nombre } | null>` (null si vencida, usuario inexistente o `activo: false`), `borrarSesion(token)`, `borrarSesionesDe(usuario)`.
- Produces middleware: `exigirSesion(req, res, next)` (lee cookie `vigia_sesion`; fija `req.usuario = { usuario, rol, nombre }`; si no, 401 `{ error: "sin_sesion" }`), `exigirAdmin` (403 `{ error: "solo_admin" }`).
- Produces rutas: `POST /api/sesion` `{ usuario, clave }` → 200 `{ usuario, nombre, rol }` + `Set-Cookie`; 401 `{ error: "credenciales" }`; 429 `{ error: "espera", segundos }` tras 5 fallos seguidos por usuario o por IP (espera 30 s, se duplica hasta 15 min; en memoria). `GET /api/sesion` → usuario actual o 401. `DELETE /api/sesion` → 204 y borra cookie. `PUT /api/sesion/clave` `{ actual, nueva }` (nueva ≥ 10). Admin: `GET /api/usuarios`, `POST /api/usuarios` `{ usuario, nombre, rol, clave }`, `PUT /api/usuarios/:usuario` `{ nombre?, rol?, activo?, clave? }` (desactivar o cambiar clave borra sus sesiones; no se puede dejar 0 admins activos → 409 `ultimo_admin`).
- Orden en `app.js`: `/api` (healthcheck) y `/api/salud` sin sesión; `rutaSesion`; luego `app.use("/api", exigirSesion)` antes de las demás rutas; `PUT /api/config` y `/api/usuarios` con `exigirAdmin`.
- Socket.IO: `io.use` lee la cookie del handshake con `leerSesion`; sin sesión → `next(new Error("sin_sesion"))`. Cada 60 s se revalidan las sesiones conectadas y se desconecta la vencida emitiendo `sesion_vencida`.

- [ ] **Step 1: Write the failing tests** — sin cookie `GET /api/ahora` → 401; `POST /api/sesion` correcto → cookie con `HttpOnly; SameSite=Strict; Path=/; Max-Age=43200`; con la cookie `GET /api/ahora` → 200; sesión con `vence` pasado → 401; usuario desactivado con sesión abierta → 401 en el siguiente pedido; 6.º intento fallido → 429; operador `PUT /api/config` → 403; desactivar al único admin → 409; socket sin cookie → `connect_error` "sin_sesion"; `GET /api` y `/api/salud` sin cookie → 200.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement**; reloj inyectable (`ahora()`), como en `rutas/eventos.js`.
- [ ] **Step 4: Run** pruebas nuevas y la suite (ajustar `rutas.test.js` para entrar con un usuario de prueba) → PASS.
- [ ] **Step 5: Commit** `feat(auth): sesiones con cookie, roles y Socket.IO con sesión`.

### Task 3: Nginx sin login básico

**Files:**
- Modify: `frontend/nginx.conf` (quitar los `map` `$login_escritura`/`$usuario_remoto`, `auth_basic*` y `proxy_set_header X-Remote-User`; quitar el `X-Remote-User` del cliente con `proxy_set_header X-Remote-User ""`), `docker-compose.yml` (quitar el montaje de `secretos/`), `backend/tests/despliegue.test.js` (lo que verifica la config de Nginx/compose).

- [ ] **Step 1: Update** `despliegue.test.js`: nginx.conf no contiene `auth_basic`, compose no monta `secretos`.
- [ ] **Step 2: Run** → FAIL. **Step 3:** editar. **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `chore(nginx): el login lo exige el backend`.

### Task 4: Rondas rodantes de 24 h y lector

**Files:**
- Create: `backend/src/colector/rondas.js`
- Modify: `backend/src/colector/colector.js` (`LIMITES_GRABACION` → `RETENCION_RONDAS_MS = 24 * 3600000`; `grabar` no se detiene; tras escribir borra archivos con ts < `ts − RETENCION_RONDAS_MS`, como máximo una pasada por minuto)
- Test: `backend/tests/colector.test.js`, `backend/tests/rondas.test.js`

**Interfaces:**
- Produces: `listarRondas(dir: string, desde: number, hasta: number): Promise<number[]>` (ts ordenados de archivos `ronda-<ts>.json.gz`), `leerRonda(dir, ts): Promise<{ ts, equipos } | null>` (null si falta o el gzip/JSON es inválido; nunca lanza).

- [ ] **Step 1: Write the failing tests** — con archivos de 25 h, 23 h y ahora, tras grabar una ronda queda el de 23 h y el nuevo; la grabación no se apaga pasadas 48 h; `leerRonda` de un gzip truncado → `null`; `listarRondas` filtra por rango e ignora otros nombres.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(colector): grabación de rondas continua con 24 h de retención`.

### Task 5: Armado de alarmas guardadas

**Files:**
- Create: `backend/src/alarmas/ventana.js`, `backend/src/alarmas/extraer.js`, `backend/src/alarmas/armador.js`, `backend/src/repos/alarmas.js`
- Modify: `backend/app.js` (crear y arrancar el armador; detenerlo en `cerrar`)
- Test: `backend/tests/alarmas.ventana.test.js`, `backend/tests/alarmas.extraer.test.js`, `backend/tests/alarmas.armador.test.js`

**Interfaces:**
- Consumes: Task 4 (`listarRondas`, `leerRonda`); repos existentes `leerEstadosDeAp`, `leerMetricasDeAp`, `leerTransicionesAp`, `leerIdentidad`, `leerEvento`.
- Produces (puro): `ventanaAlarma(evento): { desde, hasta }` según Global Constraints (inicio = `evento.episodios[0].inicioTs ?? evento.inicioTs`).
- Produces (puro): `extraerDeRonda(ronda, apMac): { ap: Object|null, sms: Object[] }` — `ap` con los campos de `normalizar.js`; `sms` = equipos `mode: "sm"` con `pmac === apMac`, cada uno `{ mac, enLinea, dnTime, motivo, upTime, radio: { dlRSSI, ulRSSI, dlSNR, ulSNR, dlMCS, ulMCS, dlRetrans, ulRetrans, txcap, txqul, dlTPut, ulTPut }, lstUpd }`.
- Produces (repo, colección `alarmas`, `_id` = id del evento; índices: `{mac:1,inicioTs:-1}`, `{torre:1,inicioTs:-1}`, `{"clasificacion.causa":1,inicioTs:-1}`, `{inicioTs:-1}`, `{cerrada:1}`; sin TTL): `asegurarIndicesAlarmas()`, `crearAlarmaSiFalta(doc)`, `leerAlarma(id)`, `leerAlarmasAbiertas()` (proyección sin series), `guardarParteAp(id, { ap, metricas, evento, desde, hasta, cerrada })`, `agregarRondaClientes(id, ts, clientes)` (`$push` de cambios; `$max` de `rondasHasta`), `marcarHuecoRondas(id, ts)`, `listarAlarmas(filtro, { skip, limit })`, `clasificarAlarma(id, { causa, nota, usuario, ts })`.
- Documento: `{ _id, mac, nombre, torre, red, identidad, clase, inicioTs, finTs, desde, hasta, cerrada, creada, ap: { ts[], clientes[], offline[], nosta[], enLinea[], hueco[] }, metricas: { ts[], cpu[], dlTPut[], ulTPut[], frameDl[], retransDl[], dropCount[], rfFreq[], chWidth[], txPower[], dfsSts[], gpsSync[], gpsSats[], rebCnt[] }, clientes: [{ mac, cambios: [[ts, enLinea, motivo]], radio: { ts[], <campos radio>[] }, upTime[] }], rondasDesde, rondasHasta, huecosRondas, completo: { ap, clientes }, evento: { estado, cierre, episodios, referencia, incidenteId }, clasificacion: { causa, nota, usuario, ts } | null, historialClasificacion: [], reconocidoPor, reconocidoTs }`. En `clientes`, `cambios` y `radio` solo agregan cuando el valor cambia o cambia `lstUpd`.
- Produces: `crearArmadorAlarmas({ repos, dirRondas, reloj, logger, cadaMs = 300000 }): { iniciar(), detener(), tick(): Promise<void> }`. `tick`: (1) eventos con `inicioTs` ≥ `ahora − 25 h` sin alarma → `crearAlarmaSiFalta`, salvo MAC excluida (lee `config.excluidos`); (2) por cada alarma no cerrada recalcula ventana con el evento actual (si el evento se reabrió y `hasta` creció, `cerrada: false`) y reescribe la parte AP desde `estado_ap`/`metricas_ap`; (3) lista las rondas `> min(rondasHasta)` y `≤ min(ahora, max(hasta))`, lee cada una **una sola vez** y reparte a cada alarma cuya ventana la contiene; (4) `cerrada: true` cuando `ahora > hasta` y `rondasHasta ≥ hasta − 60000`. Concurrencia 1 (no empieza un tick si otro sigue), errores al log, nunca lanza.

- [ ] **Step 1: Write the failing tests (puros)** — `ventanaAlarma({ inicioTs: T, finTs: T+600000, cierre: "recuperado" })` → `{ desde: T−21600000, hasta: T+600000+3600000 }`; sin `finTs` → `hasta: T+86400000`; `cierre: "sin_recuperacion"` → `hasta: T+86400000`; `extraerDeRonda` con la fixture `tests/fixtures/yrigoyen-2026-11-05.json.gz` devuelve el AP y solo los SM de su `pmac`.
- [ ] **Step 2: Write the failing tests (armador, con Mongo de prueba y un dir temporal de rondas sintéticas)** — evento nuevo → alarma creada con `desde/hasta`; tras un tick con rondas, `clientes[i].cambios` refleja online→offline; ronda gzip truncada en medio → `huecosRondas: 1` y el resto armado; evento reabierto con `finTs` mayor tras quedar `cerrada: true` → `cerrada: false` y `hasta` nuevo; 13 eventos abiertos a la vez y 60 rondas → `leerRonda` llamado 60 veces (espía), documento de una alarma con 52 SM durante 31 h < 16 MB (`BSON.calculateObjectSize`); MAC en `excluidos` → sin alarma.
- [ ] **Step 3: Run** → FAIL. **Step 4: Implement.** **Step 5: Run** → PASS (suite completa).
- [ ] **Step 6: Commit** `feat(alarmas): alarmas guardadas con historia del AP y de sus clientes`.

### Task 6: API de alarmas y reconocer con causa

**Files:**
- Create: `backend/src/rutas/alarmas.js`
- Modify: `backend/src/rutas/eventos.js` (`POST /eventos/:id/reconocer` acepta cuerpo opcional `{ causa?, nota? }`, guarda `reconocidoPor`/`reconocidoTs` en evento y alarma; `POST /incidentes/:id/reconocer` acepta `{ causa? }` y la aplica a todas sus alarmas), `backend/src/repos/lecturas.js`, `backend/app.js`
- Test: `backend/tests/rutas.alarmas.test.js`

**Interfaces:**
- Consumes: Task 2 (`req.usuario`), Task 5 (repo).
- Produces: `GET /api/alarmas?desde&hasta&red&torre&mac&clase&causa&estado&pagina` → `{ total, filas: [{ id, mac, nombre, torre, red, clase, inicioTs, finTs, cerrada, clientesAntes, clientesMin, causa, estado }] }` (50 por página, orden `inicioTs` desc, `maxTimeMS: 5000`); `GET /api/alarmas/:id` → documento completo (404 `alarma_no_encontrada`); `PUT /api/alarmas/:id/clasificacion` `{ causa: <clave de Global Constraints> | null, nota: string ≤ 500 }` → 200, agrega al historial `{ causa, nota, usuario, ts }`; vale en cualquier estado del evento. `causa` fuera de la lista → 400.

- [ ] **Step 1: Write the failing tests** — listar filtra por `causa` y pagina; clasificar guarda usuario de la sesión y suma historial; operador puede clasificar; reconocer con `{ causa: "corte_luz" }` deja evento `reconocido` y alarma clasificada; reconocer sin cuerpo sigue funcionando como hoy; causa inválida → 400.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(alarmas): API de alarmas y reconocer con causa y nota`.

### Task 7: Relleno de alarmas existentes

**Files:**
- Create: `backend/scripts/rellenar-alarmas.js`
- Test: `backend/tests/rellenar.test.js`

**Interfaces:**
- Consumes: Task 5 (`crearArmadorAlarmas` con `desdeTs` explícito).
- Produces: `node scripts/rellenar-alarmas.js --desde 2026-11-10T21:58:00Z [--rondas /rondas]`: crea las alarmas faltantes de eventos con `inicioTs ≥ desde` (uno por vez), arma la parte AP y, si hay rondas en la ventana, la de clientes; marca `completo.clientes: false` y `rondasDesde` cuando faltan; imprime un resumen por alarma.

- [ ] **Step 1: Write the failing test** — dos eventos, rondas solo para uno → ambos con alarma; uno `completo.clientes: true`, el otro `false`; correrlo dos veces no duplica.
- [ ] **Step 2–4:** Run FAIL → implement → PASS.
- [ ] **Step 5: Commit** `feat(alarmas): script de relleno para eventos anteriores`.

### Task 8: Tema claro, marco con menú lateral y login en la interfaz

**Files:**
- Modify: `frontend/package.json` (+ `@fontsource-variable/inter`, `@fontsource/jetbrains-mono`, versión fija), `frontend/src/tema.css` (tokens claros: `fondo #F8FAFC`, `tarjeta #FFFFFF`, `borde #E2E8F0`, `texto #0F172A`, `secundario #475569`, `lateral #0F172A`, `lateral-texto #CBD5E1`, `acento #2563EB`, `critico #DC2626`, `critico-texto #991B1B`, `critico-fondo #FEE2E2`, `atencion #D97706`, `atencion-fondo #FEF3C7`, `normal #16A34A`, `normal-fondo #DCFCE7`, `sin-datos #64748B`, y una variable por métrica: `m-clientes #2563EB`, `m-cpu #7C3AED`, `m-trafico #059669`, `m-canal #DB2777`, `m-retrans #D97706`, `m-senal #0891B2`), `frontend/src/index.css` (`color-scheme: light`, fuentes importadas), `frontend/src/utils/contraste.test.js` (pares nuevos), `frontend/index.html` (título "Vigía ePMP", favicon nuevo `public/vigia.svg`), `frontend/src/componentes/Marco.jsx`, `frontend/src/App.jsx`, `frontend/src/hooks/useApi.js`, `frontend/src/hooks/useTiempoReal.js`
- Create: `frontend/src/paginas/Entrar.jsx`, `frontend/src/hooks/useSesion.js`, `frontend/src/componentes/MenuLateral.jsx`, `frontend/src/componentes/Etiqueta.jsx`, `frontend/src/componentes/Ayuda.jsx`, `frontend/src/utils/sesion.js`, `frontend/src/utils/sesion.test.js`

**Interfaces:**
- Consumes: Task 2 (rutas `/api/sesion`).
- Produces: `SesionProvider` y `useSesion(): { usuario, nombre, rol, entrar(usuario, clave), salir(), cargando }`; `pedirJson` lanza `ErrorApi("sin_sesion")` en 401 y el provider redirige a `/entrar?volver=<ruta actual>`; `volverSeguro(param: string|null): string` (solo rutas internas que empiezan con `/` y no `//`; si no, `/`). `<Etiqueta tono="critico|atencion|normal|neutro" icono={Componente}>`; `<Ayuda texto="…"/>` (botón "i" con tooltip accesible, reemplaza párrafos de ayuda). Menú: Ahora, APs, Alarmas, Comparar, Reportes, Ajustes (solo admin); abajo nombre del usuario y "Salir"; en < 768 px se pliega en un botón.

- [ ] **Step 1: Write the failing tests** — `volverSeguro("/alarmas/x") === "/alarmas/x"`, `volverSeguro("//evil.com") === "/"`, `volverSeguro("https://x") === "/"`, `volverSeguro(null) === "/"`; contraste ≥ 4,5:1 para cada par texto/fondo nuevo (incluido `lateral-texto` sobre `lateral` y `critico-texto` sobre `critico-fondo`).
- [ ] **Step 2: Run** `npm test` → FAIL. **Step 3: Implement** (pantalla Entrar según spec 4.2: logo, usuario, contraseña, Entrar, error claro, espera de 429 con los segundos). **Step 4:** `npm test && npm run lint && npm run build` → PASS.
- [ ] **Step 5: Commit** `feat(ui): tema claro, menú lateral, login y nombre Vigía ePMP`.

### Task 9: Gráficos compartidos y página del AP

**Files:**
- Create: `frontend/src/componentes/GraficoArea.jsx` (gráfico grande, recharts, franjas de alarma, `syncId`), `frontend/src/componentes/FilaMetrica.jsx` (nombre | gráfico fino | valor actual), `frontend/src/utils/metricas.js`, `frontend/src/utils/metricas.test.js`
- Modify: `frontend/src/paginas/Ap.jsx`, `frontend/src/componentes/ListaEventosAp.jsx`, `frontend/src/componentes/SelectorRango.jsx`; Delete: `frontend/src/componentes/GraficoSerie.jsx` (reemplazado)

**Interfaces:**
- Produces: `METRICAS_AP` (lista `{ id, nombre, unidad, color: "var(--color-m-…)", decimales, series: [claves] }` para cpu, tráfico, uso del canal, retransmisión, GPS), `valorActual(serie: (number|null)[]): number|null` (último no nulo), `fueraDeLoNormal(valor, banda): boolean`, `formatoValor(id, valor): string` (Mb/s desde kbps, %, sat.). `<GraficoArea filas series rango marcas syncId alto />`, `<FilaMetrica metrica filas rango marcas syncId actual fuera />`.
- Página según spec 4.2 "Página del AP": cabecera de una línea + `Etiqueta` de estado; rango y Actualizar arriba a la derecha; `GraficoArea` de clientes; `FilaMetrica` por métrica; lista compacta de alarmas con enlace a `/alarmas/:id`.

- [ ] **Step 1: Write the failing tests** — `formatoValor("dlTPut", 6111) === "6,1 Mb/s"`, `formatoValor("cpu", 13.2) === "13 %"`, `valorActual([1, null, 3, null]) === 3`, `fueraDeLoNormal(10.2, { mediana: 1, q1: 0.8, q3: 1.2 }) === true`.
- [ ] **Step 2–4:** FAIL → implement → `npm test && npm run lint && npm run build` PASS.
- [ ] **Step 5: Commit** `feat(ui): página del AP con gráfico de clientes y métricas en filas`.

### Task 10: Página de alarma y diálogo Reconocer

**Files:**
- Create: `frontend/src/paginas/Alarma.jsx`, `frontend/src/componentes/DialogoReconocer.jsx`, `frontend/src/componentes/TablaClientes.jsx`, `frontend/src/componentes/QueCambio.jsx`, `frontend/src/utils/alarma.js`, `frontend/src/utils/alarma.test.js`
- Modify: `frontend/src/App.jsx` (`/alarmas/:id`; `/eventos/:id` → `<Navigate>` a `/alarmas/:id`), `frontend/src/componentes/AccionesEvento.jsx` (Reconocer abre el diálogo), Delete: `frontend/src/paginas/Evento.jsx`, `frontend/src/componentes/TablaEvidencia.jsx`, `frontend/src/componentes/BloqueRepite.jsx` (su contenido pasa a `Alarma.jsx`/`QueCambio.jsx`)

**Interfaces:**
- Consumes: Task 6 (`GET /api/alarmas/:id`, `PUT …/clasificacion`, `POST /api/eventos/:id/reconocer`), `GET /api/eventos/:id` (evidencia y repeticiones), Task 9 (`GraficoArea`, `FilaMetrica`).
- Produces: `CAUSAS` (claves y textos de Global Constraints), `MOTIVOS` (`DEV_PING_TIMEOUT` → "Comunicación perdida", `DEV_CFG_UPDATE` → "Cambio de configuración", `DEV_SW_REBOOT` → "Reinicio del cliente", otro → el código), `seriesAlarma(alarma): { clientes, metricas, snrMediana }` (SNR/RSSI medianos de los clientes en línea por instante de `radio.ts`), `filasClientes(alarma, evento): [{ mac, rssiAntes, snrAntes, motivo, volvio: "no"|"a los N min", reiniciado: boolean }]` (reiniciado = `upTime` posterior al inicio), `etiquetasCambio(evidencia, alarma): [{ tono, texto }]`, `textoParcial(alarma): string|null` ("Datos de clientes desde HH:MM" / "Sin señal de clientes").
- Página según spec 4.2 "Página de una alarma"; en `TablaClientes`, al hacer clic en un cliente se despliega debajo su RSSI y SNR (bajada y subida) en la ventana guardada con `GraficoArea` (`clienteSeries(alarma, mac): filas`, exportada de `utils/alarma.js`, con prueba: cliente sin `radio` → filas vacías). El diálogo: causa (opcional, radio), nota (opcional, ≤ 500), "Reconocer" y "Guardar causa" si ya estaba reconocida; muestra el historial de clasificación.

- [ ] **Step 1: Write the failing tests** — `filasClientes` con un cliente que volvió con `upTime` posterior → `reiniciado: true` y `volvio: "a los 74 min"`; sin `cambios` de vuelta → `"no"`; `seriesAlarma` con clientes sin radio → `snrMediana` todo `null` sin lanzar; `textoParcial({ completo: { clientes: false }, rondasDesde: null })` → "Sin señal de clientes".
- [ ] **Step 2–4:** FAIL → implement → PASS.
- [ ] **Step 5: Commit** `feat(ui): página de alarma con línea de tiempo guardada y reconocer con causa`.

### Task 11: Lista de alarmas

**Files:**
- Create: `frontend/src/paginas/Alarmas.jsx`, `frontend/src/utils/alarmas.js`, `frontend/src/utils/alarmas.test.js`
- Modify: `frontend/src/App.jsx` (`/alarmas`)

**Interfaces:**
- Consumes: Task 6 (`GET /api/alarmas`).
- Produces: `queryAlarmas(filtros): string` (solo claves con valor, en el orden de la API), `urlComparar(ids: string[]): string` (`/comparar?ids=` con ids codificados, como máximo 8). Tabla compacta con casillas; botón "Comparar (N)" deshabilitado con 0–1 o > 8 elegidas.

- [ ] **Step 1: Write the failing tests** — `urlComparar` con 9 ids recorta a 8; `queryAlarmas({ causa: "radio_ap", torre: "" })` → `?causa=radio_ap`.
- [ ] **Step 2–4:** FAIL → implement → PASS. **Step 5: Commit** `feat(ui): lista de alarmas con filtros y selección para comparar`.

### Task 12: Comparar alarmas

**Files:**
- Create: `frontend/src/paginas/Comparar.jsx`, `frontend/src/utils/comparar.js`, `frontend/src/utils/comparar.test.js`
- Modify: `frontend/src/App.jsx` (`/comparar`, carga diferida como `Ap`)

**Interfaces:**
- Consumes: Task 6 (`GET /api/alarmas/:id` por cada id), Task 10 (`seriesAlarma`), Task 11 (`urlComparar`).
- Produces: `PARAMETROS_COMPARAR` (`clientes`, `retransDl`, `snr`, `rssi`, `frameDl`, `dlTPut`, `cpu`, `dropCount`; cada uno con `modoRelativo: "porcentaje"|"diferencia"` según Global Constraints), `alinear(alarma, parametro): { t: number[] (min relativos al inicio), v: (number|null)[] }`, `habitual(alarma, parametro): number|null` (mediana en `[inicio − 6 h, inicio)`), `relativo(serie, habitual, modo): (number|null)[]` (porcentaje con habitual ≤ 0 o null → todo null), `unirParaGrafico(series[]): filas` (eje común de minutos, sin interpolar: los huecos quedan `null`), `colorAlarma(i)` (8 colores fijos distinguibles).
- Página según spec 4.2 "Comparar": leyenda con quitar y "+ Agregar alarma" (buscador que usa `GET /api/alarmas`), selector "Valores reales" / "Comparado con lo habitual", grilla de gráficos con línea punteada en el minuto 0; una alarma sin datos para un parámetro figura "sin referencia" en la leyenda de ese gráfico; los discretos (rfFreq, txPower, gpsSync, rebCnt) como marcas.

- [ ] **Step 1: Write the failing tests** — `alinear` pone 0 en el inicio; `relativo([5,5,0], 5, "porcentaje")` → `[100,100,0]`; `relativo([0,2], 0, "porcentaje")` → `[null,null]`; `relativo([-60,-70], -60, "diferencia")` → `[0,-10]`; `unirParaGrafico` de dos alarmas con pasos distintos no inventa valores; alarma sin `clientes` → `alinear(a, "snr").v` todo null sin lanzar.
- [ ] **Step 2–4:** FAIL → implement → PASS. **Step 5: Commit** `feat(ui): comparativa de alarmas alineadas en la caída`.

### Task 13: Ahora, Incidente, Reportes, Ajustes y Usuarios con el estilo nuevo

**Files:**
- Modify: `frontend/src/paginas/Ahora.jsx`, `Incidente.jsx`, `Reportes.jsx`, `Ajustes.jsx`, `NoEncontrada.jsx`, `frontend/src/componentes/AlarmasAbiertas.jsx` (enlaces a `/alarmas/:id`, Reconocer con el diálogo), `GrillaAps.jsx`, `BarraFrescura.jsx`, `LineaTiempo.jsx`, `ListasAjustes.jsx`, `CampoAjuste.jsx`, `HistorialAjustes.jsx`, `CargaApi.jsx`
- Create: `frontend/src/paginas/Usuarios.jsx`, `frontend/src/paginas/APs.jsx` (lista de AP con buscador, usa `GET /api/aps`), `frontend/src/utils/usuarios.js`, `frontend/src/utils/usuarios.test.js`

**Interfaces:**
- Consumes: Task 2 (`/api/usuarios`, `/api/sesion/clave`), Task 8 (`Etiqueta`, `Ayuda`, `useSesion`), Task 10 (`DialogoReconocer`).
- Produces: `validarUsuarioNuevo({ usuario, nombre, rol, clave }): string|null` (mensaje en castellano o null). Ajustes y Usuarios solo visibles y navegables con rol admin (operador → página "Solo administradores"). Mismo contenido que hoy: cifras en tarjetas arriba, tablas compactas, ayudas como `Ayuda`.

- [ ] **Step 1: Write the failing tests** — `validarUsuarioNuevo` rechaza usuario con mayúsculas o espacios, clave < 10, rol desconocido; acepta uno válido; las pruebas existentes de `ahora`, `ajustes`, `reportes`, `grilla` siguen pasando.
- [ ] **Step 2–4:** FAIL → implement → PASS.
- [ ] **Step 5: Commit** `feat(ui): Ahora, Reportes, Ajustes, Incidente y Usuarios con el estilo nuevo`.

### Task 14: Documentación, revisión en navegador y despliegue

**Files:**
- Modify: `README.md`, `CLAUDE.md` (nombre, login y roles, alarmas guardadas, rondas rodantes, `crear-usuario.js`, `rellenar-alarmas.js`, quitar `.htpasswd`), `.env.example` si cambia algo.

- [ ] **Step 1:** actualizar docs; commit `docs: Vigía ePMP`.
- [ ] **Step 2: Revisión en navegador** con el stack de desarrollo (`docker compose -f docker-compose.yml -f docker-compose.dev.yml up`, Mongo de prueba con un volcado reciente) y un túnel `plink -L`: entrar, Ahora, AP25-Batallon, una alarma, comparar 3, Usuarios, salir, sesión vencida (borrar la cookie) → vuelve a `/entrar?volver=…`. Sin errores de consola; 375, 768 y 1440 px sin scroll horizontal.
- [ ] **Step 3: Respaldo previo:** copiar las rondas del ensayo a un volumen aparte antes de activar la retención de 24 h: `docker run --rm -v maestrohub_rondas_epmp:/r:ro -v maestrohub_rondas_ensayo:/c alpine cp -a /r/. /c/`.
- [ ] **Step 4: Construir** `docker compose build backend frontend`.
- [ ] **Step 5: Relleno** con el backend viejo todavía corriendo: `docker compose run --rm -v maestrohub_rondas_ensayo:/rondas-ensayo:ro backend node scripts/rellenar-alarmas.js --desde 2026-11-10T21:58:00Z --rondas /rondas-ensayo`. Esperado: una alarma por evento desde esa fecha.
- [ ] **Step 6: Desplegar** (con aprobación explícita de Hernán): `docker compose up -d backend frontend`. Verificar `docker compose ps` healthy, `/api` 200, `/api/ahora` 401 sin cookie, logs sin errores 2 rondas seguidas, `ngn-app` sin cambios en latencia.
- [ ] **Step 7: Primer administrador:** Hernán corre `docker compose exec backend node scripts/crear-usuario.js hernan admin "Hernán"` y elige su contraseña. Borrar `secretos/.htpasswd` después de entrar.
- [ ] **Step 8:** commit final si hubo ajustes; actualizar memoria del proyecto.
