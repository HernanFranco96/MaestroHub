<p align="center">
  <img src="frontend/public/maestrohub.png" alt="MaestroHub" width="180" />
</p>

<h1 align="center">MaestroHub</h1>

<p align="center">
  Centro de monitoreo en tiempo real para Access Points Cambium Networks (ePMP, PMP450/450i/450m, LTU)<br/>
  administrados desde múltiples servidores <a href="https://www.cambiumnetworks.com/products/software/cnmaestro-network-management/">cnMaestro</a> on-prem.
</p>

---

## ¿Qué es esto?

MaestroHub sondea periódicamente varios servidores cnMaestro, detecta caídas de AP, picos de CPU y anomalías en la cantidad de clientes conectados, y muestra todo en un dashboard web que se actualiza en vivo por WebSockets — sin necesidad de refrescar la página.

- Un **cron** consulta cada servidor cnMaestro cada 5 minutos.
- Los datos se comparan contra el histórico en **MongoDB** para detectar cambios de estado.
- Se generan **eventos/alarmas** (AP offline, CPU alta/crítica, caída de clientes instantánea o progresiva, clientes en cero, recuperaciones).
- Todo se transmite en tiempo real al frontend vía **Socket.IO**, y queda disponible también por REST para consultas históricas.

## Características

- 📡 Monitoreo simultáneo de múltiples servidores cnMaestro, en paralelo.
- 🚨 Detección de alarmas con perfiles de umbral configurables por tipo de AP (ePMP, PMP450, PMP450i, PMP450m, LTU).
- 📊 Dashboard en tiempo real: estado de dispositivos, feed de eventos/alarmas, histórico de métricas por AP (throughput, CPU, clientes, frame utilization, etc.).
- 🔌 Actualizaciones push por WebSocket, con reconexión automática y backoff exponencial.
- ⚙️ Umbrales de alarma y lista de IPs excluidas **editables sin redeploy** vía API.
- 🔐 Autenticación opcional por API key (REST + WebSocket).
- 🐳 Listo para correr con Docker Compose, tanto en desarrollo (hot-reload) como en producción.

## Arquitectura

```mermaid
flowchart LR
    subgraph cnMaestro["Servidores cnMaestro (on-prem)"]
        S1["Servidor 1"]
        S2["Servidor 2"]
        S3["Servidor 3"]
    end

    subgraph Backend["Backend · Node.js / Express"]
        Cron["Cron de capturas\n(cada 5 min, en paralelo)"]
        Analisis["Analizadores\nCPU · Clientes"]
        API["API REST"]
        Sockets["Socket.IO"]
    end

    Mongo[("MongoDB")]
    Frontend["Frontend · React\n(dashboard en vivo)"]

    S1 & S2 & S3 -->|login + fetch| Cron
    Cron --> Analisis
    Analisis -->|eventos/alarmas| Mongo
    Cron -->|dispositivos + métricas| Mongo
    Mongo --> API
    Mongo --> Sockets
    API -->|REST| Frontend
    Sockets -->|actualizacion-dispositivos| Frontend
```

## Stack tecnológico

| | |
|---|---|
| **Backend** | Node.js (ESM) · Express 5 · Mongoose 9 · Socket.IO · node-cron · pino |
| **Frontend** | React 19 · Vite · Tailwind CSS 4 · Socket.IO Client · Axios · Recharts / ECharts · React Leaflet |
| **Base de datos** | MongoDB 7 |
| **Infraestructura** | Docker · Docker Compose · Nginx (para servir el build de producción) |

## Estructura del proyecto

```
MaestroHub/
├── backend/                 API REST + WebSockets + cron de capturas
│   └── src/
│       ├── controllers/     Orquestan cada captura por servidor cnMaestro
│       ├── services/        cnMaestro (login/fetch), sockets, monitoreo
│       ├── lib/analisis/    Detección de alarmas (CPU, clientes)
│       ├── repositories/    Acceso a MongoDB (devices, eventos, config)
│       ├── models/          Esquemas de Mongoose
│       ├── routes/          Endpoints REST
│       ├── middlewares/     Auth por API key
│       └── jobs/            Cron de capturas
├── frontend/                 Dashboard (React + Vite)
│   └── src/
│       ├── components/       Dashboard, tabla de eventos, gráficos, vista de AP
│       ├── services/         Cliente REST (axios)
│       └── utils/            Lógica compartida entre componentes
├── docs/                     Documentación de revisiones/mejoras del proyecto
├── docker-compose.yml         Stack de producción
└── docker-compose.dev.yml     Overrides para desarrollo (hot-reload)
```

## Puesta en marcha

### Con Docker (recomendado)

Requisitos: Docker y Docker Compose.

1. Creá un archivo `.env` en la raíz del proyecto:

   ```env
   NODE_ENV=production
   BACKEND_PORT=3000
   FRONTEND_PORT=8080

   MONGO_ROOT_USER=admin
   MONGO_ROOT_PASSWORD=cambiar-esta-clave
   MONGO_DATABASE=maestrohub

   CNMAESTRO_USER=usuario-cnmaestro
   CNMAESTRO_PASS=clave-cnmaestro

   # Opcional: protege la API y los sockets con una API key
   # API_KEY=

   # Opcional: nivel de log (debug | info | warn | error)
   # LOG_LEVEL=info
   ```

2. **Desarrollo** (hot-reload en backend y frontend, Mongo expuesto en `27017`):

   ```bash
   docker compose -f docker-compose.yml -f docker-compose.dev.yml up
   ```

   - Frontend: http://localhost:5173
   - Backend: http://localhost:3000/api

3. **Producción** (build optimizado, frontend servido por Nginx):

   ```bash
   docker compose up -d --build
   ```

   - Frontend: http://localhost:8080 (o el puerto definido en `FRONTEND_PORT`)
   - Backend: http://localhost:3000/api (o el puerto definido en `BACKEND_PORT`)

### Sin Docker

**Backend** (necesita una instancia de MongoDB accesible y Node 20+):

```bash
cd backend
npm install
# Crear un archivo .env con MONGO_URI, PORT, HOST, CNMAESTRO_USER, CNMAESTRO_PASS
# (ver tabla de variables de entorno más abajo)
npm run dev             # con --watch, o `npm start` para correr una sola vez
```

**Frontend:**

```bash
cd frontend
npm install
npm run dev              # Vite dev server en :5173, proxea /api y /socket.io al backend
```

## Variables de entorno

### Backend

| Variable | Obligatoria | Descripción |
|---|---|---|
| `MONGO_URI` | Sí | Cadena de conexión a MongoDB |
| `PORT` / `HOST` | No | Puerto y host de escucha (default `3000` / `0.0.0.0`) |
| `CNMAESTRO_USER` / `CNMAESTRO_PASS` | Sí | Credenciales usadas para autenticarse contra los servidores cnMaestro |
| `LOG_LEVEL` | No | Nivel de log de `pino` (default `info`) |
| `API_KEY` | No | Si se define, exige el header `x-api-key` (REST) y `auth.apiKey` (WebSocket) en cada request |

### Frontend

| Variable | Obligatoria | Descripción |
|---|---|---|
| `VITE_API_URL` | No | Base de la API REST (default `/api`) |
| `VITE_SOCKET_URL` | No | URL del servidor de sockets (default: mismo origen) |
| `VITE_API_KEY` | No | Debe coincidir con `API_KEY` del backend si está activada |

## API REST

Todos los endpoints están bajo `/api`.

| Método | Ruta | Descripción |
|---|---|---|
| `GET` | `/` | Health check |
| `GET` | `/devices` | Dispositivos con sus últimas muestras y promedios |
| `GET` | `/metrics` | Resumen (total / online / offline) |
| `GET` | `/events?estado=&tipo=&page=&limit=` | Historial de eventos, paginado |
| `GET` | `/events/resumen` | Conteo de eventos por estado + tipos existentes |
| `GET` | `/ap/:ip` | Detalle completo de un AP: dispositivo, histórico de métricas y eventos |
| `GET` / `PUT` | `/config/perfiles` | Umbrales de alarma por tipo de AP |
| `GET` / `PUT` | `/config/excluidos` | IPs excluidas del monitoreo |

Además, el servidor emite el evento de Socket.IO `actualizacion-dispositivos` (al conectar y tras cada ronda de captura) con dispositivos, métricas, los eventos más recientes y un resumen agregado, para actualizar el dashboard en tiempo real.

## Documentación adicional

El directorio [`docs/`](./docs) contiene el detalle de revisiones de código y mejoras aplicadas al proyecto (bugs corregidos, decisiones de arquitectura, cómo probar cada cambio).
