# Revisión de código — MaestroHub (2026-09-02)

Análisis del backend/frontend en busca de errores, con corrección de los bugs confirmados y recomendaciones de eficiencia/precisión para lo que no se modificó en esta pasada.

## Bugs corregidos

### 1. El broadcast en tiempo real se emitía antes de tiempo y con un formato inválido (crítico)

**Dónde:** `backend/src/services/monitor.service.js`, `backend/src/controllers/capturar_100.controller.js`, `backend/src/controllers/capturar_450.controller.js`.

**Qué pasaba:** en cada ciclo de captura, `procesarMonitoreoDeAPs()` guardaba en Mongo los eventos de CPU y clientes y, acto seguido, llamaba a `broadcastActualizacion()` — pero esto ocurría **antes** de que el controlador guardara los eventos de `AP_OFFLINE`/recuperación (`eventosNuevos`) y **antes** de persistir los dispositivos/métricas actualizados (`guardarDatosProcesadosMongo`). Es decir, el snapshot que recibían los clientes por WebSocket en ese instante correspondía al ciclo *anterior*, no al que se acababa de procesar.

Además, al final del controlador había un segundo intento de notificar los eventos nuevos:

```js
io.emit("actualizacion-dispositivos", eventosNuevos);
```

Este emit reutilizaba el mismo nombre de evento (`actualizacion-dispositivos`) pero enviaba un **arreglo plano** de eventos en lugar del objeto `{ devices, metrics, events, timestamp }` que espera el frontend (`Dashboard.jsx` hace `if (data.devices) ...`, `if (data.metrics) ...`, `if (data.events) ...`). Como un arreglo no tiene esas propiedades, el frontend ignoraba silenciosamente esa emisión: no había error visible, pero el usuario no se enteraba de la caída/recuperación de un AP hasta el siguiente ciclo (5 minutos después) o hasta refrescar la página manualmente.

**Corrección:** `procesarMonitoreoDeAPs()` ahora es una función pura y síncrona que sólo *analiza* CPU y clientes y **devuelve** el arreglo de eventos, sin guardar nada ni emitir nada. Cada controlador junta esos eventos con `eventosNuevos` (offline/recuperación), guarda **todo** en Mongo, persiste dispositivos/métricas/alarmas y **recién al final** llama una sola vez a `broadcastActualizacion()` (la función correcta, que ya arma el objeto `{devices, metrics, events, timestamp}`). Se eliminó el `io.emit` manual con el payload incorrecto.

**Impacto de la corrección:** las alarmas y recuperaciones ahora llegan al dashboard en tiempo real, en el mismo ciclo en que se detectan, en vez de con un retraso de hasta un ciclo de cron completo.

### 2. El procesador del servidor "100" descartaba métricas que sí pedía a la API

**Dónde:** `backend/src/lib/procesador.100.aps.js`.

**Qué pasaba:** `CAMPOS_100` (la lista de campos solicitados a cnMaestro) incluye `radio.ulframeutil`, `radio.dlRetransPktsPer` y `uptime`, pero al armar la `nuevaMuestra` que se guarda en Mongo, esos tres campos nunca se leían — se descartaban en silencio. El servidor `181.225.12.100` es el único de los tres que usa este procesador (los otros dos usan `procesador.aps.js`, que sí captura estos campos), así que sólo los APs de ese servidor tenían utilización de subida (`ulFrmUtil`), porcentaje de reintentos (`dlRetransPktsPer`) y `uptime` permanentemente en blanco.

**Corrección:** se agregó la extracción de `ulFrmUtil`, `dlRetransPktsPer` y `uptime` (con el mismo parseo de fecha/segundos que ya usa `procesador.aps.js`) a la muestra guardada.

### 3. Consulta sin límite que crece indefinidamente en cada ciclo de captura (eficiencia)

**Dónde:** `backend/src/repositories/device.repository.js`, función `obtenerEstadoActualMongo`.

**Qué pasaba:** al inicio de cada captura (cada 5 minutos, para cada uno de los 3 servidores, para cada dispositivo) se ejecutaba:

```js
await Metric.find({ device: dev._id }).sort({ timestamp: -1 }).lean();
```

sin ningún `.limit()`. Los analizadores de eventos (CPU, caída/recuperación de clientes) sólo necesitan las últimas 2 a 4 muestras, pero esta consulta traía **todo el historial** de métricas de cada AP desde que existe el sistema. Como las métricas se acumulan para siempre (no hay TTL ni purga), esta consulta —y la memoria que ocupa su resultado— crece sin cota con el tiempo: cuantos más meses lleve corriendo MaestroHub, más lento y más pesado se vuelve cada ciclo de captura, hasta convertirse en un cuello de botella o un riesgo de quedarse sin memoria.

**Corrección:** se agregó `.limit(100)` a la consulta (coherente con el tope de 100 muestras en memoria que ya usa `procesador.100.aps.js`). No afecta al historial completo que se muestra en el detalle de cada AP (`/api/ap/:ip`), que consulta `Metric` de forma independiente.

### 4. Argumento `io` fantasma en el arranque del cron

**Dónde:** `backend/app.js`.

**Qué pasaba:** `app.js` llamaba `iniciarCronCapturas(io)`, pero `jobs/capturas.job.js` exporta `iniciarCronCapturas()` sin parámetros. JavaScript no falla por pasar argumentos de más, así que no era un error en ejecución, pero sí era código confuso: parecía que el cron usaba la instancia de sockets recibida, cuando en realidad todos los módulos de captura obtienen la instancia de Socket.IO de forma independiente a través del singleton `getIO()`/`broadcastActualizacion()` de `socket.service.js`.

**Corrección:** se quitó el argumento no utilizado (`iniciarCronCapturas()`), para que la firma refleje lo que realmente ocurre.

### 5. Inconsistencia en el filtro `device` entre endpoints (defensivo)

**Dónde:** `backend/src/routes/index.routes.js` (`/api/devices` y `/api/metrics`).

**Qué pasaba:** el broadcast por WebSocket (`socket.service.js`) compara `Metric.device` contra el `_id` del dispositivo probando tanto como `ObjectId` como convertido a `string` (`$or`), mientras que los endpoints REST `/api/devices` y `/api/metrics` sólo comparaban como `ObjectId`. Si en algún momento existieran métricas históricas con `device` guardado como string (referencia legada), esos dos endpoints REST las ignorarían silenciosamente mientras que el broadcast en vivo sí las tomaría en cuenta, mostrando datos distintos según la vía de acceso.

**Corrección:** se igualó el criterio de matcheo de `/api/devices` y `/api/metrics` al que ya usa `socket.service.js`, para que las tres vías sean consistentes entre sí.

## Recomendaciones (no aplicadas en esta pasada)

Cosas detectadas que no representan un bug activo pero conviene tener en el radar:

1. **Rama de código inalcanzable en `event.repository.js`.** `guardarHistorialMongo` contempla un estado `evento.estado === "ACTUALIZAR"` para actualizar una alarma de CPU que cambia de nivel (HIGH↔CRITICAL), pero `lib/analisis/cpu.js` nunca produce un evento con ese `estado` (siempre usa `"ACTIVO"`). Es código muerto; no rompe nada, pero conviene limpiarlo o corregir `cpu.js` para que use ese estado explícitamente si la intención original era distinguir "creación" de "actualización" de alarma.
2. **Sin TTL/purga de métricas.** La colección `metrics` crece para siempre. Aunque el punto 3 de arriba evita que cada ciclo de captura lea todo el historial, la colección seguirá creciendo en disco indefinidamente. Conviene definir una política de retención (por ejemplo, un índice TTL de Mongo, o un job que archive/purgue muestras más allá de N meses) si el volumen de datos empieza a ser un problema.
3. **`/api/ap/:ip` también trae el historial completo de métricas sin límite ni paginación.** Es una consulta on-demand (no corre cada 5 minutos como la de `obtenerEstadoActualMongo`), por lo que es menos urgente, pero para APs con mucha antigüedad la respuesta y el gráfico del frontend pueden volverse pesados. Vale la pena paginar o limitar por rango de fechas.
4. **Reintentos de la API de cnMaestro.** `cnmaestro.service.js` no reintenta ante fallos transitorios de red/login; un error puntual hace que ese servidor se salte por completo el ciclo de 5 minutos (el `catch` en `capturas.job.js` sólo loggea). Un reintento simple con backoff reduciría los huecos de datos por fallos intermitentes.
5. **`NODE_TLS_REJECT_UNAUTHORIZED = '0'` es global y permanente** (`cnmaestro.service.js`), desactivando la verificación de certificados TLS para *todo* el proceso Node, no sólo para las llamadas a los servidores cnMaestro. Si en el futuro el backend hace alguna otra llamada HTTPS saliente, quedaría igual de expuesta. Si los certificados de cnMaestro son autofirmados y no se pueden cambiar, es preferible pasar un `https.Agent({ rejectUnauthorized: false })` sólo en esas llamadas puntuales, en vez de una variable de entorno de alcance global.
6. **Falta de tests.** Ni backend ni frontend tienen suite de pruebas. La lógica de `lib/analisis/clientes.js` y `lib/analisis/cpu.js` es la más sensible del proyecto (define cuándo se dispara una alarma real) y sería la de mayor retorno para cubrir con pruebas unitarias, dado que ya está aislada en funciones puras.

## Archivos modificados

- `backend/src/services/monitor.service.js`
- `backend/src/controllers/capturar_100.controller.js`
- `backend/src/controllers/capturar_450.controller.js`
- `backend/src/repositories/device.repository.js`
- `backend/src/lib/procesador.100.aps.js`
- `backend/app.js`
- `backend/src/routes/index.routes.js`

Todos los archivos modificados fueron validados con `node --check` (sintaxis correcta). No existe suite de tests automatizados en el repositorio para correr una verificación funcional más profunda; se recomienda una prueba manual del ciclo de captura contra un servidor cnMaestro real (o de staging) antes de desplegar a producción.
