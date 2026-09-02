# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

MaestroHub monitors Cambium Networks wireless access points (ePMP, PMP450/450i/450m, LTU) across three cnMaestro on-prem servers. A cron job polls each server's REST API every 5 minutes, diffs the results against MongoDB, derives alarms/events (AP offline, CPU high, client drops, client recoveries), persists everything, and pushes live updates to connected browsers over Socket.IO. The frontend is a React dashboard showing device status, per-AP metric history, and an event/alarm feed.

Backend and frontend are independent Node/npm projects (`backend/`, `frontend/`) with no shared package — always `cd` into the relevant one before running its scripts.

## Commands

Backend (from `backend/`):
- `npm run dev` — run with `node --watch` (auto-restart on file change)
- `npm start` — run once, no watch
- No test suite and no lint script exist in the backend.

Frontend (from `frontend/`):
- `npm run dev` — Vite dev server on port 5173, proxies `/api` and `/socket.io` to `VITE_DEV_PROXY_TARGET` (defaults to `http://localhost:3000`)
- `npm run build` — production build to `frontend/dist`
- `npm run lint` — oxlint (config in `frontend/.oxlintrc.json`)
- `npm run preview` — preview the production build
- No test suite exists.

Docker (from repo root, needs `.env` with `MONGO_ROOT_USER`, `MONGO_ROOT_PASSWORD`, `MONGO_DATABASE`, `CNMAESTRO_USER`, `CNMAESTRO_PASS`, optionally `BACKEND_PORT`/`FRONTEND_PORT`):
- `docker compose -f docker-compose.yml -f docker-compose.dev.yml up` — dev stack: Mongo (port 27017 exposed), backend with `--watch` and a bind mount, Vite dev server on 5173, all hot-reloading from the local source
- `docker compose up` — production stack: Mongo (internal only), backend built to a slim runner image, frontend built and served via Nginx on `FRONTEND_PORT` (default 8080)

Required env vars (see `backend/.env`, root `.env`): `MONGO_URI`, `PORT`, `HOST`, `CNMAESTRO_USER`, `CNMAESTRO_PASS`. The backend throws at import time in `capturar_100.controller.js` / `capturar_450.controller.js` if the cnMaestro credentials are missing. Optional: `LOG_LEVEL` (pino, default `info`), `API_KEY` (backend) + matching `VITE_API_KEY` (frontend build arg / `.env`) to turn on API-key auth for REST + Socket.IO — both are unset by default, which keeps everything open (see `middlewares/apiKey.middleware.js`).

## Architecture

### Backend request/data flow

1. **`app.js`** connects to Mongo, creates the Express app + HTTP server, wires Socket.IO (`socket.service.js`), mounts `/api` routes, then starts the capture cron (`jobs/capturas.job.js`).
2. **`jobs/capturas.job.js`** runs every 5 minutes (`node-cron`, `America/Argentina/Buenos_Aires` TZ). The three servers are independent, so each round launches all three capture entrypoints concurrently (`Promise.allSettled`) instead of sequentially. Two layers of guard prevent overlap: a local `estaEjecutandose` flag (fast in-process short-circuit) and a distributed lock — a single Mongo document (`models/cronLock.model.js`, collection `cronlocks`, TTL 5 min) acquired via a unique-key insert — so that if the backend is ever scaled to multiple replicas, only one of them runs a given round. At the start of each round it also calls `repositories/config.repository.js: cargarConfig()` to refresh the in-memory config cache (see point 5 below). There are three sources, each with its own IP and its own capture controller:
   - `181.225.12.100` → `controllers/capturar_100.controller.js` → `lib/procesador.100.aps.js` (uses a different field set/shape, historically the "100 server" behaves slightly differently from the other two)
   - `10.10.128.106` / `10.10.128.107` → `controllers/capturar_450.controller.js` (single `ejecutarCaptura(ipServer)` shared by both) → `lib/procesador.aps.js`
3. **`services/cnmaestro.service.js`** (`consultarCnMaestro`) logs into a cnMaestro server (`POST /cn-srv/login`) and fetches all AP-mode devices with a fixed field list (`GET .../stats/devices?mode=ap...`). The session (token + cookies) is cached in memory per server for 4 minutes instead of logging in every cycle, and is force-renewed on a 401/403 (one retry). TLS verification is disabled process-wide for these calls (`NODE_TLS_REJECT_UNAUTHORIZED = '0'`) because the on-prem servers use self-signed certs.
4. Each capture controller runs the same pipeline:
   - fetch raw devices from cnMaestro
   - load the current per-IP historical state from Mongo (`repositories/device.repository.js: obtenerEstadoActualMongo` — capped to the last 100 samples per device; the event analyzers only ever look at a short recent window, so this bounds both the query and the in-memory history instead of re-reading a device's entire lifetime every cycle)
   - load currently-active persistent alarms (`repositories/event.repository.js: obtenerAlarmasActivasMongo`) — only `AP_OFFLINE`, `CPU_HIGH`, `CPU_CRITICAL` are persistent; everything else is transient `INFO`
   - run the processor (`lib/procesador.aps.js` or `lib/procesador.100.aps.js`) which normalizes raw fields into a `muestra` (sample), appends it to in-memory history, and raises/clears `AP_OFFLINE` alarms
   - run `services/monitor.service.js: procesarMonitoreoDeAPs`, a pure function that for every AP calls `lib/analisis/cpu.js` (CPU threshold alarms, state machine: none → ACTIVO → RECUPERADO, or HIGH↔CRITICAL level changes) and `lib/analisis/clientes.js` (client-count anomaly detection: instant drop, progressive drop over a rolling window, drop-to-zero, recovery/growth) and *returns* the detected events — thresholds come from a per-device-type profile (`epmp`, `pmp450`, `pmp450i`, `pmp450m`, `ltu`) resolved by `obtenerPerfil()` against the dynamic config cache (see point 5)
   - the controller merges those events with the offline/recovery ones, persists **all** of them (`repositories/event.repository.js: guardarHistorialMongo`), then persists devices+latest sample (`device.repository.js: guardarDatosProcesadosMongo`) and updated alarm state (`guardarAlarmasActivasMongo`)
   - only *after* everything above is persisted does it call `socket.service.js: broadcastActualizacion()` once, to push a consistent devices/metrics/events snapshot to all connected clients. (Do not call `procesarMonitoreoDeAPs` and then broadcast before saving `eventosNuevos`/devices — a past version did this and real-time alarms lagged a full cron cycle behind.)
   - if the whole pipeline throws, the `catch` also writes a `CAPTURE_FAILED` info event (so a failed capture is visible in the event feed instead of silently looking like "no change") and broadcasts

**Important invariant (see comments in `procesador.aps.js` / `procesador.100.aps.js`):** CPU alarms are generated *only* by `lib/analisis/cpu.js`, which respects per-profile thresholds. Do not add a second CPU-alarm code path in the processors — a previous version did this with hardcoded 90/75 thresholds and produced alarms that were created and "recovered" in the same cycle.

Devices are excluded from processing entirely via `lib/excluidos.js` (`apExcluido`), and alarm thresholds are resolved via `lib/analisis/clientes.js` (`obtenerPerfil`) — both now delegate to `repositories/config.repository.js`, which holds the previously-hardcoded defaults (`PERFILES_DEFAULT`, `EXCLUIDOS_DEFAULT`) and an in-memory cache that can be overridden at runtime from the `configs` Mongo collection via `PUT /api/config/perfiles` / `PUT /api/config/excluidos` (`routes/config.routes.js`), with no redeploy needed. If no override exists, behavior is identical to the old hardcoded values.

### Data model (MongoDB via Mongoose)

- **`Device`** (`models/device.model.js`): one document per physical AP, keyed by unique `mac`. Holds identity/config fields (`ip`, `name`, `model`, `tipo`, `sitio`, `nodo`, `firmware`) — not time series data.
- **`Metric`** (`models/metric.model.js`): one document per captured sample, referencing `device`, indexed on `(device, timestamp desc)`. `strict: false` so processors can add new radio fields without a schema migration.
- **`Event`** (`models/event.model.js`): both alarms and info events live here, disambiguated by `tipo` and `estado` (`ACTIVO` | `RECUPERADO` | `INFO`). `idEvento` is a stable id used to find-and-update a given alarm's lifecycle (create → update → recover) across capture cycles; INFO events (including `CAPTURE_FAILED`) are deduplicated by a 30s time window around `inicio` (see `guardarHistorialMongo`) rather than by `idEvento`.
- **`Config`** (`models/config.model.js`): keyed by `clave` (`"perfiles"` | `"excluidos"`), free-form `valor` — see above.
- **`CronLock`** (`models/cronLock.model.js`): single-document distributed lock for the capture cron, `_id: "captura"`, TTL-expired after 5 min as a safety net.

### API surface (`/api/...`)

- `GET /` — health check (always open, even if `API_KEY` is set — Docker's HEALTHCHECK hits this with no headers)
- `GET /status` — cron status placeholder
- `GET /devices` — all devices with last-5-sample aggregates
- `GET /metrics` — dashboard summary counts (total/online/offline), derived from each device's most recent sample's `status`
- `GET /events?estado=&tipo=&page=&limit=` — paginated (default `limit=50`, max 200), returns `{ items, total, page, limit, pages }`. Not the full history in one shot — see below.
- `GET /events/resumen` — `{ counts: { ACTIVO, RECUPERADO, INFO }, tipos: [...] }` computed over the *entire* collection regardless of pagination/filters, for dashboard KPIs and the type filter dropdown
- `GET /ap/:ip` — full detail for one AP: device doc, full metric history (normalized via `utils/normalizeMetric.js`), full event history (`controllers/aps.controller.js`)
- `GET/PUT /config/perfiles`, `GET/PUT /config/excluidos` — see dynamic config above

If `API_KEY` is set in the backend env, every route above except `GET /` requires a matching `x-api-key` header (`middlewares/apiKey.middleware.js`); unset by default (open).

Socket.IO emits one event, `actualizacion-dispositivos`, both on initial client connection and after every capture cycle, built by the shared `construirSnapshot()` helper in `socket.service.js` (used by both the connection handler and `broadcastActualizacion()`, so they can't drift): `{ devices, metrics, events, resumenEventos, timestamp }`, where `events` is capped to the 50 most recent (not the full history — see pagination above) and `resumenEventos` mirrors `GET /events/resumen`. If `API_KEY` is set, the socket handshake requires `auth.apiKey` to match.

### Frontend

Vite + React 19 SPA (`frontend/src`). `services/api.js` wraps axios (`VITE_API_URL`, default `/api`; adds `x-api-key` from `VITE_API_KEY` if set) for the REST endpoints; components consume the `actualizacion-dispositivos` socket event directly via `socket.io-client` (also sends `auth.apiKey` if `VITE_API_KEY` is set) for live updates. Key views: `Dashboard.jsx` (overview — owns the paginated event list, a "cargar más eventos" button that fetches+merges further pages, and the KPI/filter state derived from `/events/resumen`), `EventTable.jsx` (event/alarm feed, client-side search/pagination over whatever subset `Dashboard` hands it), `MetricsChart.jsx` (echarts/recharts time series), `ApHistoryView.jsx` (single-AP detail, backs `/ap/:ip`). `utils/eventos.js` holds logic shared between `Dashboard.jsx` and `EventTable.jsx` (device matching, date formatting incl. Mongo `Long`-shaped timestamps, category/icon/style-by-event-type) — put new event-display logic there rather than duplicating it into both components. Styling is Tailwind v4 via `@tailwindcss/vite`. Map views use `react-leaflet`/`leaflet`.

In dev, Vite proxies `/api` and `/socket.io` to the backend (`VITE_DEV_PROXY_TARGET`); in prod, Nginx (`frontend/nginx.conf`) serves the built SPA and proxies `/api/` and `/socket.io/` (with upgrade headers) to the `backend:3000` container, so the browser talks to a single origin with no CORS involved.
