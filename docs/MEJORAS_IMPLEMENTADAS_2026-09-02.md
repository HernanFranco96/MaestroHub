# Mejoras implementadas — MaestroHub (2026-09-02)

Implementación completa de las 14 recomendaciones (8 de backend, 6 de frontend) propuestas tras la revisión de código del mismo día. Este documento explica **qué se hizo, dónde, y cómo probarlo/activarlo**.

> Ver también `docs/REVISION_CODIGO_2026-09-02.md` (bugs corregidos en la ronda anterior).

## Backend

### 1. Capturas en paralelo, con lock distribuido

**Archivos:** `backend/src/jobs/capturas.job.js`, `backend/src/models/cronLock.model.js`.

Antes el cron capturaba los 3 servidores cnMaestro uno por uno con una pausa fija de 4 segundos entre cada uno. Ahora se lanzan con `Promise.allSettled`, en paralelo, ya que son servidores independientes que no comparten sesión ni límite de tasa entre sí. El ciclo completo pasa de tardar la suma de los 3 (+ 8s de pausas) a tardar lo que tarde el más lento de los 3.

Se agregó además un **lock distribuido** basado en un documento único de Mongo (`CronLock`, colección `cronlocks`) con índice TTL de 5 minutos: si el proceso backend llegara a correr en más de una réplica, sólo una puede "tomar" el lock por ronda; si el proceso que lo tomó se cae sin liberarlo, el TTL lo libera solo. En una sola instancia (el caso actual) esto sólo agrega dos consultas rápidas a Mongo por ciclo.

### 2. Reutilización de sesión de cnMaestro

**Archivo:** `backend/src/services/cnmaestro.service.js` (reescrito).

Antes se hacía login contra cada servidor cnMaestro en **cada** ciclo de captura (cada 5 minutos, por cada uno de los 3 servidores). Ahora la sesión (token + cookies) se cachea en memoria por servidor durante 4 minutos, y sólo se renueva:
- cuando venció el TTL local, o
- si el servidor responde 401/403 (sesión inválida antes de lo previsto) — en ese caso se fuerza un login nuevo y se reintenta la consulta una única vez.

De paso, se agregó timeout (`AbortController`, 30s) también a la consulta de datos, que antes sólo lo tenía el login.

### 3. Paginación de eventos (REST y WebSocket)

**Archivos:** `backend/src/routes/index.routes.js`, `backend/src/services/socket.service.js`, `frontend/src/services/api.js`, `frontend/src/components/Dashboard.jsx`.

- `GET /api/events` ahora acepta `?estado=&tipo=&page=&limit=` (límite máximo 200) y devuelve `{ items, total, page, limit, pages }` en vez de la colección entera.
- Nuevo endpoint `GET /api/events/resumen` → `{ counts: { ACTIVO, RECUPERADO, INFO }, tipos: [...] }`, calculado sobre **toda** la colección (no sólo la página actual), para que los contadores del dashboard y el selector de filtros sean correctos independientemente de qué página esté cargada.
- El payload que se emite por WebSocket (`actualizacion-dispositivos`) ahora manda como máximo los **50 eventos más recientes** más el resumen agregado, en vez de la colección completa en cada actualización.
- El frontend carga la primera página al entrar, y tiene un botón **"Cargar más eventos"** que trae páginas siguientes bajo demanda y las fusiona (por `_id`) con lo ya cargado, sin perder eventos ya visibles ni duplicar los que llegan actualizados por socket.

### 4. Logging estructurado con `pino`

**Archivo nuevo:** `backend/src/lib/logger.js`. Aplicado en: `app.js`, `capturas.job.js`, ambos controladores de captura, `socket.service.js`, `config.repository.js`, `event.repository.js`, `index.routes.js`, `aps.controller.js`, `config/db.js`.

`pino` ya estaba en `package.json` pero no se usaba en ningún lado (todo era `console.log`/`console.error`). Ahora los logs salen como JSON estructurado (nivel, timestamp, contexto como `ipServer` o el objeto `error` completo), configurable con la variable de entorno `LOG_LEVEL` (por defecto `info`). No se agregó ninguna dependencia nueva (no se usa `pino-pretty`, que no estaba instalado).

### 5. Perfiles de alarma e IPs excluidas configurables sin redeploy

**Archivos nuevos:** `backend/src/models/config.model.js`, `backend/src/repositories/config.repository.js`, `backend/src/routes/config.routes.js`.
**Archivos modificados:** `backend/src/lib/analisis/clientes.js`, `backend/src/lib/excluidos.js`, `backend/app.js`.

Los umbrales de alarma por tipo de AP (`PERFILES`, antes hardcodeados en `clientes.js`) y la lista de IPs excluidas (antes hardcodeada en `excluidos.js`) ahora viven en una colección `configs` de Mongo, con los valores actuales como default embebido (si no hay override guardado, se comportan exactamente igual que antes). Se cargan en una caché en memoria al arrancar el proceso y al inicio de cada ronda de captura, para que los analizadores (que corren de forma síncrona por cada AP) no dependan de una consulta a Mongo por AP.

Nuevos endpoints para editarlos sin redeploy:

```
GET  /api/config/perfiles
PUT  /api/config/perfiles   body: { epmp: {...}, pmp450: {...}, ... }

GET  /api/config/excluidos
PUT  /api/config/excluidos  body: { "ips": ["10.0.0.1", ...] }
```

Cualquier `PUT` recarga la caché en memoria inmediatamente (no hace falta esperar al próximo ciclo de captura). **No se construyó una pantalla de administración en el frontend** para esto — la recomendación original pedía "un endpoint simple", así que por ahora se edita vía curl/Postman; si se quiere una UI de administración, es un paso siguiente natural.

### 6. Evento `CAPTURE_FAILED`

**Archivos:** `backend/src/controllers/capturar_100.controller.js`, `backend/src/controllers/capturar_450.controller.js`, `backend/src/repositories/event.repository.js`.

Si `consultarCnMaestro` (o cualquier paso del pipeline) falla para un servidor, antes el ciclo simplemente se saltaba con un `console.error` y no quedaba ningún rastro visible para el operador — un hueco de datos se veía igual que "todo normal, sin cambios". Ahora se registra un evento `CAPTURE_FAILED` (severidad `WARNING`, categoría informativa) con el mensaje del error, y se dispara un broadcast para que se vea en tiempo real en el dashboard. Es un evento informativo simple (no un ciclo completo de alarma ACTIVO→RECUPERADO); si en el futuro se quiere distinguir "una falla puntual" de "el servidor lleva N ciclos sin responder", habría que extenderlo con lógica de alarma persistente como la de `AP_OFFLINE`.

### 7. Autenticación opcional por API key

**Archivos nuevos:** `backend/src/middlewares/apiKey.middleware.js`.
**Archivos modificados:** `backend/app.js`, `backend/src/services/socket.service.js`, `frontend/src/services/api.js`, `frontend/src/components/Dashboard.jsx`, `docker-compose.yml`, `frontend/Dockerfile`.

Si se define la variable de entorno `API_KEY` en el backend:
- la REST API exige el header `x-api-key` en todas las rutas bajo `/api/*` **excepto** `GET /api` (el health check que usa Docker, que no manda headers custom),
- la conexión de Socket.IO exige `socket.handshake.auth.apiKey` igual a ese valor.

Si `API_KEY` **no** está definida (comportamiento por defecto, igual que antes), no se exige nada — es opt-in, no rompe despliegues existentes. Para activarla:

```
# .env (raíz, usado por docker-compose.yml)
API_KEY=algun-valor-secreto-largo
```

El mismo valor se pasa como build-arg `VITE_API_KEY` al frontend (ver `docker-compose.yml` y `frontend/Dockerfile`), que lo manda tanto en el header `x-api-key` de las llamadas REST como en el `auth.apiKey` del socket. Si corrés el frontend fuera de Docker (`npm run dev`), definí `VITE_API_KEY` en `frontend/.env`.

### 8. Lock distribuido del cron

Ver punto 1 — implementado junto con la paralelización, en el mismo archivo (`capturas.job.js`) y modelo (`cronLock.model.js`).

## Frontend

### 1. Paginación de eventos + botón "Cargar más"

Ver punto 3 del backend. `frontend/src/services/api.js` expone `getEvents({ estado, tipo, page, limit })` y `getEventsResumen()`. `Dashboard.jsx` carga la primera página (150 eventos) al entrar, usa `resumen.counts` para las tarjetas de KPI y `resumen.tipos` para el selector de filtros (en vez de derivarlos del subconjunto cargado), y agrega un botón **"Cargar más eventos"** al final de la página que trae la siguiente tanda y la fusiona con lo ya visible.

### 2. `window._nuevosEventosIds` → estado de React

**Archivos:** `Dashboard.jsx`, `EventTable.jsx`.

Se reemplazó la variable global `window._nuevosEventosIds` (usada para resaltar eventos recién llegados) por un estado `nuevosEventosIds` (`useState<Set>`) en `Dashboard.jsx`, pasado como prop a `EventTable`. Ya no depende de una variable fuera del ciclo de vida de React ni se pierde su reactividad bajo Strict Mode.

### 3. Sin `dangerouslySetInnerHTML`

**Archivo:** `EventTable.jsx`.

El link de la IP del dispositivo (que abría `http://<ip>` en una pestaña nueva) se armaba como string HTML y se inyectaba con `dangerouslySetInnerHTML`. Se reescribió como JSX normal (`<a href={...} target="_blank">`), con `onClick={(e) => e.stopPropagation()}` para que hacer clic en el link no dispare también el expandir/colapsar de la fila (mismo comportamiento visual, sin superficie de inyección de HTML).

### 4. Reconexión de socket con backoff exponencial

**Archivo:** `Dashboard.jsx`.

Se agregó `reconnectionDelayMax: 30000` a la configuración de `socket.io-client`. `reconnectionDelay: 1000` sigue siendo el punto de partida, pero ahora el intervalo entre reintentos crece hasta un máximo de 30s en vez de reintentar cada 1s de forma indefinida si el backend queda caído por un rato largo.

### 5. Utilidades compartidas (`frontend/src/utils/eventos.js`, nuevo archivo)

Se extrajo a un módulo común la lógica que estaba duplicada entre `Dashboard.jsx` y `EventTable.jsx`: `emparejarDispositivo`, `obtenerNombreMostrar`, `obtenerIpMostrar`, `toTimestamp` (maneja el caso de fechas que llegan como objeto `{low, high}` tipo `Long` de Mongo), `formatearFecha`, `obtenerCategoria`, `obtenerIconoEvento` y `obtenerEstiloEstado`. Ambos componentes ahora importan de ahí en vez de mantener copias que podían divergir (como ya había pasado). De paso se agregó soporte visual (ícono, categoría "Sistema", estilo propio) para el nuevo tipo de evento `CAPTURE_FAILED`.

### 6. Manejo de errores visible

**Archivo:** `Dashboard.jsx`.

Si falla la carga inicial (`getDevices`/`getMetrics`/`getEvents`/`getEventsResumen`), ahora se muestra una pantalla con el mensaje de error y un botón **"Reintentar"** que vuelve a intentar la carga, en vez de quedar con el dashboard vacío y sólo un `console.error` invisible para el usuario.

## Variables de entorno nuevas

| Variable | Dónde | Default | Efecto |
|---|---|---|---|
| `LOG_LEVEL` | backend | `info` | Nivel de log de `pino` (`debug`, `info`, `warn`, `error`, ...) |
| `API_KEY` | backend | (sin definir) | Si se define, exige `x-api-key` en la REST API y `auth.apiKey` en los sockets |
| `VITE_API_KEY` | frontend (build-arg / `.env`) | (sin definir) | Debe coincidir con `API_KEY` del backend para que el frontend pueda autenticarse |

Ninguna es obligatoria: si no se definen, el comportamiento es idéntico al de antes de esta ronda de cambios.

## Verificación realizada

- Backend: `node --check` sobre todos los archivos nuevos/modificados, y un arranque real del proceso (`node app.js`) contra un Mongo inalcanzable a propósito, para confirmar que **todo el grafo de imports nuevo resuelve correctamente** (falla recién al intentar conectar a Mongo, como se esperaba, con el error ya logueado en formato `pino`).
- Frontend: `npm run build` (Vite) sin errores, y `npm run lint` (oxlint) sin warnings nuevos en los archivos tocados (los warnings restantes son preexistentes en `ApHistoryView.jsx` y `Dashboard.jsx` → `metrics`, ninguno introducido por este trabajo).
- **No se ejecutó una prueba end-to-end contra un servidor cnMaestro real ni contra el dashboard en un navegador** (no hay ese entorno disponible en esta sesión). Antes de desplegar a producción se recomienda una prueba manual del ciclo completo de captura + un vistazo al dashboard en vivo, prestando atención en particular a: la reconexión de socket, el botón "Cargar más eventos", y — si se activa `API_KEY` — que REST y WebSocket sigan funcionando con el header/auth configurados.

## Archivos nuevos

- `backend/src/lib/logger.js`
- `backend/src/models/config.model.js`
- `backend/src/models/cronLock.model.js`
- `backend/src/repositories/config.repository.js`
- `backend/src/routes/config.routes.js`
- `backend/src/middlewares/apiKey.middleware.js`
- `frontend/src/utils/eventos.js`

## Archivos modificados

- `backend/app.js`
- `backend/src/jobs/capturas.job.js`
- `backend/src/services/cnmaestro.service.js`
- `backend/src/services/socket.service.js`
- `backend/src/controllers/capturar_100.controller.js`
- `backend/src/controllers/capturar_450.controller.js`
- `backend/src/repositories/event.repository.js`
- `backend/src/routes/index.routes.js`
- `backend/src/lib/analisis/clientes.js`
- `backend/src/lib/excluidos.js`
- `backend/src/config/db.js`
- `backend/src/controllers/aps.controller.js`
- `docker-compose.yml`
- `frontend/Dockerfile`
- `frontend/src/services/api.js`
- `frontend/src/components/Dashboard.jsx`
- `frontend/src/components/EventTable.jsx`
