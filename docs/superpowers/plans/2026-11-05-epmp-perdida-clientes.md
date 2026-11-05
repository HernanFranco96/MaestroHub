# MaestroHub ePMP: plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Convertir MaestroHub en una herramienta que muestrea los ePMP de cnMaestro `.100` cada 30 s, compara cada muestra con las anteriores del mismo AP, y genera alarmas y reportes de pérdida de clientes.

**Architecture:** Un colector sin solapamiento alimenta un comparador de funciones puras. Un motor persiste eventos, incidentes y alarmas en MongoDB y publica cambios por Socket.IO. La interfaz React consume REST y recibe cambios en vivo.

**Tech Stack:** Node 22 (ESM), Express 5, Mongoose 9, Socket.IO 4, pino, `node:test`; React 19, Vite, Tailwind 4, recharts, lucide-react; MongoDB 4.4, Nginx, Docker Compose.

**Spec:** `docs/superpowers/specs/2026-11-05-epmp-perdida-clientes-design.md`

## Global Constraints

- Se trabaja en la VM, en `~/MaestroHub`, rama `epmp-analisis`. Commits locales, **sin push**. Cada mensaje termina con `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- **Nunca tocar `ngn-app`, `oxidized`, `ngn-netops` ni su base.** Prohibido leer su SQLite.
- **No borrar `maestrohub_mongo_data`** sin confirmación explícita de Hernán en ese momento.
- La herramienta solo lee de cnMaestro: únicamente `POST /cn-srv/login` y `GET /0/cn-srv/stats/devices`.
- Muestreo 30 s. Ronda de más de 25 s: la siguiente se saltea y queda como hueco. Un hueco nunca cuenta como caída.
- Sin `$lookup` por AP, sin consultas sin límite, `maxTimeMS` en toda ruta, ordenamientos sobre índice. Mongo 4.4 falla al ordenar más de 100 MB en memoria.
- Datos sin validar nunca detienen el colector: número no finito → `null`; `sys.online` no booleano → `null`.
- Vocabulario de interfaz: "coincide", nunca "causa". Textos de usuario en castellano. Nombres de código en castellano, como el proyecto.
- Valores iniciales, en `backend/src/config/umbrales.js`: `caidaPct: 30`, `caidaMin: 5`, `ventana: 10`, `minMuestras: 5`, `ventanaGradual: 20`, `recuperaPct: 90`, `recuperaMuestras: 4`, `sinRecuperacionMs: 7200000`, `recaidaMs: 1800000`, `muestrasSinContacto: 2`, `incidenteTorreAps: 3`, `incidenteVentanaMs: 60000`, `incidenteCierreMs: 900000`, `redPct: 25`, `dudaCnMaestroPct: 50`, `cegueraCaidaPct: 50`, `huecoReiniciaMs: 600000`.
- Retención: `estado_ap` y `metricas_ap` 90 días; `muestras_recolector` 30 días; `transiciones_sm`, eventos e incidentes 1 año.
- Comandos de prueba backend: `cd ~/MaestroHub/backend && node --test`. Frontend: `cd ~/MaestroHub/frontend && node --test src/utils/ && npm run lint && npm run build`.

## Review Focus

1. **Datos raros de cnMaestro** (campos faltantes, texto en un número, `model` vacío, MAC ausente): el registro se ignora o queda en `null`, sin caer ni abrir eventos falsos. Prueba en la Tarea 3.
2. **Reinicio del backend durante un evento abierto:** el evento continúa, no se duplica ni se cierra. Prueba en la Tarea 9.
3. **Corte largo del colector o de cnMaestro, seguido de vuelta:** no se compara contra una referencia vieja ni se abre una caída falsa. Prueba en la Tarea 6.
4. **AP nuevo, retirado o con IP o torre cambiada:** la identidad sigue la MAC, y un AP que desaparece de la lista no queda como vigente. Prueba en la Tarea 5.
5. **Pestaña abierta días o que pierde el socket:** los datos se marcan como sin datos, y al reconectar se recarga el estado. Prueba en la Tarea 13.

---

## Mapa de archivos

```
backend/
  app.js                         arranque y rutas
  src/config/umbrales.js         valores por defecto
  src/colector/campos.js         listas de campos
  src/colector/clienteCnMaestro.js  HTTPS con huella fijada, sesión, gzip, timeout
  src/colector/normalizar.js     crudo → ApNorm/SmNorm
  src/colector/anilloSm.js       últimas 10 métricas por SM, en memoria
  src/colector/colector.js       ciclo de 30 s e identidad horaria
  src/comparador/estadistica.js  mediana, banda
  src/comparador/detector.js     máquina de estados por AP
  src/comparador/salud.js        clasificar ronda
  src/comparador/agrupador.js    incidentes
  src/comparador/evidencia.js    tabla de valores de un evento
  src/motor/motor.js             une colector, comparador, base y sockets
  src/modelos/*.js               ap, estadoAp, metricaAp, transicionSm, evento, incidente, muestraRecolector, config
  src/repos/*.js                 acceso a base
  src/rutas/*.js                 salud, ahora, eventos, aps, reportes, config
  src/reportes/coincidencias.js  comparación con control
  src/sockets.js                 publicación de cambios
  scripts/anonimizar-grabacion.js
  tests/                         pruebas y fixtures
frontend/src/
  tema.css, App.jsx
  utils/{frescura,grilla,formato}.js
  hooks/{useTiempoReal,useApi}.js
  componentes/{Marco,EstadoBadge,BarraFrescura,GrillaAps,GraficoSerie,TablaEvidencia,LineaTiempo}.jsx
  paginas/{Ahora,Evento,Ap,Reportes,Ajustes}.jsx
```

Se eliminan: `backend/src/{controllers,lib,jobs,models,repositories,routes,services,middlewares,utils}` y `frontend/src/components`, en las tareas indicadas.

---

## Etapa 0: preparación

### Task 1: Rama, pruebas y línea de base

**Files:**
- Create: `backend/tests/humo.test.js`, `backend/scripts/linea-base-ngn.sh`
- Modify: `backend/package.json`, `.gitignore`

**Interfaces:**
- Produces: `npm test` en backend; `~/mh-medicion/linea-base.csv` con columnas `ts,http_ms,http_code,mem_disponible_mb`.

- [ ] **Step 1: Crear la rama con lo pendiente.** `git checkout -b epmp-analisis`, y commit de `index.routes.js` (parche `$first`), `docker-compose.override.yml` y `docs/superpowers/`. `.env` sigue ignorado; ignorar también `.env*` salvo `.env.example`, y agregar `.env.example` sin secretos.
- [ ] **Step 2: Configurar pruebas.** En `backend/package.json`: `"test": "node --test"`, quitar `nodemon`, `node-cron` queda hasta la Tarea 5. Agregar `tests/humo.test.js` con `assert.equal(1, 1)`.
- [ ] **Step 3: Verificar.** Run: `cd backend && npm ci && npm test`. Expected: `pass 1`.
- [ ] **Step 4: Línea de base en segundo plano.** `linea-base-ngn.sh` agrega una fila por minuto a `~/mh-medicion/linea-base.csv`: `curl` a `http://127.0.0.1:8080/` y `free -m`. Solo HTTP contra la portada. Lanzar con `nohup setsid`, durante 24 h.
- [ ] **Step 5: Commit.** `chore: preparar rama, pruebas y línea de base`

---

## Etapa 1: colector y almacenamiento

### Task 2: Cliente de cnMaestro con huella fijada

**Files:**
- Create: `backend/src/colector/clienteCnMaestro.js`, `backend/tests/clienteCnMaestro.test.js`, `backend/tests/fixtures/cert-prueba.{pem,key}`
- Modify: `.env.example`

**Interfaces:**
- Produces: `crearCliente({ host, usuario, clave, certPem, timeoutMs = 25000 }) → { consultar(campos): Promise<{ equipos: object[], ms: number, bytesRed: number }> }`.
- Errores: clase `ErrorCnMaestro` con `tipo`: `"certificado" | "login" | "http" | "timeout" | "formato"`.

- [ ] **Step 1: Escribir pruebas contra un servidor HTTPS local con el certificado de prueba.**

`consulta_ok` devuelve `equipos` y descomprime gzip. `certificado_distinto_no_envia_clave`: servidor con otro certificado → `tipo === "certificado"` y el servidor no recibió ningún body. `reintenta_login_tras_401`: un solo reintento. `no_relogin_si_sesion_valida`: dos consultas, un login. `respuesta_sin_lista`: `{data:{}}` → `tipo === "formato"`. `timeout_cubre_el_cuerpo`: servidor que envía encabezados y se cuelga → `tipo === "timeout"`.

- [ ] **Step 2: Verificar que fallan.** Run: `node --test tests/clienteCnMaestro.test.js`. Expected: FAIL.
- [ ] **Step 3: Implementar con `node:https`,** `Accept-Encoding: gzip` y un `https.Agent` con `ca: certPem`, `checkServerIdentity` comparando `fingerprint256` contra el certificado (sin validar nombre, porque es una IP). No usar `NODE_TLS_REJECT_UNAUTHORIZED`. Si la cadena real no valida con `ca`, parar y consultar antes de relajar la validación.
- [ ] **Step 4: Verificar que pasan.** Expected: 6 pass.
- [ ] **Step 5: Obtener el certificado real** de `181.225.12.100:443` con `openssl s_client`, guardarlo en `~/MaestroHub/certs/cnmaestro.pem` (ignorado por git) y comparar su huella con la que informe Hernán o, si no puede, avisar que se fija por primera confianza.
- [ ] **Step 6: Commit.** `feat: cliente cnMaestro con certificado fijado`

### Task 3: Campos y normalización

**Files:**
- Create: `backend/src/colector/campos.js`, `backend/src/colector/normalizar.js`, `backend/tests/normalizar.test.js`

**Interfaces:**
- Produces: `CAMPOS_RONDA`, `CAMPOS_IDENTIDAD` (spec 5.1).
- Produces: `normalizarRonda(crudos, ts) → { aps: ApNorm[], sms: SmNorm[], descartados: number }`, `normalizarIdentidad(crudos) → IdentidadAp[]`.
- `ApNorm`: `{ mac, torre, red, modelo, enLinea, clientesOnline, clientesOffline, nosta, lstUpd, motivoCaida, motivoReinicio, metricas: { cpu, dlTPut, ulTPut, frameDl, retransDl, dropCount, rfFreq, chWidth, txPower, dfsSts, gpsSync, gpsSats, rebCnt, alarmasCrit, alarmasMaj } }`.
- `SmNorm`: `{ mac, apMac, enLinea, dnTime, motivoCaida, lstUpd, metricas: { dlRSSI, ulRSSI, dlSNR, ulSNR, dlMCS, ulMCS, retransDl, retransUl, txcap, txqul, txPower, dlTPut, ulTPut } }`.
- `IdentidadAp`: `{ mac, nombre, ip, modelo, firmware, torre, red, serie }`.

- [ ] **Step 1: Escribir pruebas.** `filtra_solo_epmp`: un `C3VoIP` y un `cnmatrix` no salen; `eType:"ePMP"` sin `mode` se descarta. `numero_invalido_es_null`: `radio.txPower: "N/A"` → `null`. `online_no_booleano_es_null`: sin `sys` → `enLinea === null`, nunca `false`. `sin_mac_se_descarta`: `descartados === 1`. `tid_vacio_es_null`. `motivo`: `sys.lastCls[0].code`. `identidad_lee_cfg_net_mgmt`: `cfg.name`, `net.ip`, `mgmt.actSw`.
- [ ] **Step 2: Verificar que fallan.**
- [ ] **Step 3: Implementar funciones puras** con un `num(v)` que devuelve `Number.isFinite(v) ? v : null`.
- [ ] **Step 4: Verificar con la API real.** Script temporal: una consulta con cada lista, ambas 200, y más del 90 % de los AP en línea con `cpu`, `dlTPut` y `clientesOnline` no nulos. Registrar en el commit qué campos de la spec no llegan.
- [ ] **Step 5: Commit.** `feat: normalización de equipos ePMP`

### Task 4: Modelos y repositorios de muestras

**Files:**
- Create: `backend/src/modelos/{ap,estadoAp,metricaAp,transicionSm,muestraRecolector}.js`, `backend/src/repos/muestras.js`, `backend/tests/repos.muestras.test.js`
- Modify: `backend/package.json` (las pruebas usan un Mongo 4.4 temporal en `127.0.0.1:27118` con `tests/mongo-prueba.sh`)

**Interfaces:**
- Produces, en `repos/muestras.js`: `guardarIdentidades(IdentidadAp[])`, `guardarEstados(ts, ApNorm[])`, `guardarMetricasNuevas(ApNorm[], agregadosSm) → string[]` (MACs con `lstUpd` nuevo), `guardarTransiciones(TransicionSm[])`, `guardarRonda({ts,ms,bytesRed,equipos,error,hueco})`, `leerEstadosDesde(ts) → Map<mac, MuestraEstado[]>`, `leerUltimasMetricas(mac, n) → Metrica[]`.
- `MuestraEstado`: `{ ts, clientes, offline, nosta, enLinea, lstUpd, hueco }`.
- Esquemas: `estado_ap` por AP y hora, `_id: "<mac>|<hora ISO>"`, con array `m`, y `fecha: Date` para TTL. `metrica_ap` con índice único `(mac, lstUpd)` y `fecha` TTL. `muestras_recolector` TTL 30 días. Retención según Global Constraints.

- [ ] **Step 1: Crear `tests/mongo-prueba.sh`** que levanta `mongo:4.4` temporal con `--tmpfs`, y **Pruebas:** `estado_mismo_doc_por_hora`: 120 muestras → 1 documento. `metrica_no_duplica_lstupd`. `metrica_nueva_devuelve_mac`. `lee_estados_cruzando_hora`. `ttl_existe`: los índices tienen `expireAfterSeconds` de 90 días.
- [ ] **Step 2: Verificar que fallan.**
- [ ] **Step 3: Implementar** con `bulkWrite` (upsert y `$push`) e `insertMany({ordered:false})` tolerando error 11000.
- [ ] **Step 4: Verificar que pasan.**
- [ ] **Step 5: Commit.** `feat: almacenamiento de muestras`

### Task 5: Ciclo de recolección y despliegue de la etapa

**Files:**
- Create: `backend/src/colector/anilloSm.js`, `backend/src/colector/colector.js`, `backend/src/rutas/salud.js`, `backend/tests/colector.test.js`, `backend/mongo-init/01-usuario.js`
- Modify: `backend/app.js`, `docker-compose.yml`, `docker-compose.override.yml`, `.env.example`
- Delete: `backend/src/{controllers,jobs,lib,models,repositories,routes,services,middlewares,utils}`

**Interfaces:**
- Consumes: Tareas 2, 3 y 4.
- Produces: `crearColector({ cliente, repos, reloj, alRonda, grabarEn? }) → { iniciar(), detener() }`, donde `alRonda({ ts, hueco, error, aps, sms, huecoMs })` se llama siempre.
- Produces: `crearAnilloSm(n = 10) → { agregar(SmNorm), ultimas(mac), agregadosPorAp() }`. `agregadosPorAp`: `Map<apMac, { smOnline, medianas y extremos de dlRSSI, ulRSSI, dlSNR, ulSNR, dlMCS, ulMCS, retransDl, retransUl, txcap }>`.
- `GET /api/salud` → `{ ultimaRondaTs, ultimaExitosaTs, edadS, ultimoError, rondasHoy, huecosHoy, apsConocidos, apsEnLinea }`. `GET /api` queda como healthcheck de Docker.

- [ ] **Step 1: Escribir pruebas con reloj y cliente falsos.** `no_se_solapa`: consulta de 40 s → se registra hueco y hay una sola en curso. `error_notifica_hueco`: `alRonda` con `hueco:true`. `identidad_al_arrancar_y_cada_hora`. `mac_nueva_pide_identidad`. `identidad_actualiza_ip_y_torre_por_mac`: misma MAC, IP distinta → un solo AP con la nueva IP. `ap_ausente_no_genera_muestra`: un AP deja de venir → no se le inventa muestra, y `apsConocidos` lo sigue contando sin marcarlo vigente. `anillo_limita_a_10`.
- [ ] **Step 2: Verificar que fallan.**
- [ ] **Step 3: Implementar** con `setTimeout` encadenado, alineado a múltiplos de 30 s. Si `GRABAR_RONDAS` está definido, escribir cada ronda con gzip en ese directorio.
- [ ] **Step 4: Verificar que pasan.**
- [ ] **Step 5: Reescribir `app.js`:** Mongo, Express sin `cors()`, `/api` + `/api/salud`, y colector. Quitar `dotenv` si el compose inyecta el entorno.
- [ ] **Step 6: Compose.** Volumen nuevo `mongo_epmp`, conservar declarado `mongo_data` como `external` sin montar para que no se borre. Usuario propio `readWrite` por `mongo-init/01-usuario.js`, variables `MONGO_APP_USER` y `MONGO_APP_PASSWORD`. Backend con solo las variables necesarias, sin `env_file`, `mem_limit: 400m`, `cpus: 0.5`, puerto `127.0.0.1:3000`, volumen `certs` de solo lectura. Logs con `max-size: 10m`, `max-file: 3`.
- [ ] **Step 7: Desplegar.** `docker compose down` (**sin `-v`**), y `docker compose up -d --build mongodb backend` con `GRABAR_RONDAS=/grabacion` montado en `~/mh-medicion/grabacion`. Esto deja el 8081 sin servicio hasta la Tarea 14.
- [ ] **Step 8: Verificar.** A los 5 minutos: `curl 127.0.0.1:3000/api/salud` con `edadS < 40`, `huecosHoy` 0 y `apsConocidos` 324 ±5; `docker stats` por debajo de los límites. Medir bytes/día por `bytesRed` y comparar contra 2 GB.
- [ ] **Step 9: Commit.** `feat: colector de 30 s y despliegue de la etapa 1`

---

## Etapa 2: comparador, eventos y alarmas

### Task 6: Detector por AP

**Files:**
- Create: `backend/src/config/umbrales.js`, `backend/src/comparador/estadistica.js`, `backend/src/comparador/detector.js`, `backend/tests/detector.test.js`

**Interfaces:**
- Produces: `mediana(valores)`, `banda(valores) → { mediana, q1, q3, n }`.
- Produces: `estadoInicial() → EstadoDetector`, `evaluar(estado, muestra: MuestraEstado, umbrales) → { estado, cambios: CambioEvento[] }`, función pura.
- `CambioEvento`: `{ tipo: "abre"|"reclasifica"|"cierra"|"reabre", clase: "clientes_en_linea"|"ap_sin_contacto"|"gradual", inicioTs, finTs?, referencia, cierre?: "recuperado"|"sin_recuperacion" }`.

- [ ] **Step 1: Escribir pruebas, una por regla, con estos valores.**

```js
// serie: 10 muestras de 40 clientes, luego...
caida_brusca_abre:      [..., 28]  // 30 % y 12 clientes → abre clientes_en_linea, referencia 40
no_abre_bajo_pct:       [..., 30]  // 25 %
no_abre_bajo_minimo:    serie de 10 → 6  // 40 % pero 4 clientes
perdida_total:          serie de 5 → 0   // abre
ap_sin_contacto:        2 muestras enLinea:false → abre, aunque clientes = 2
una_sola_falsa_no_abre: 1 muestra enLinea:false
reclasifica:            40 → 16 (en línea) → 0 (enLinea:false) → reclasifica, conserva inicioTs
gradual:                40, 39, 38 ... sin saltos ≥ umbral → abre gradual
no_gradual_si_rebota:   baja y vuelve
sin_referencia:         4 muestras válidas y caída → no abre
referencia_con_5:       5 válidas y caída → abre
offline_no_alimenta:    muestras enLinea:false no cuentan como válidas
cierra_con_4:           3 muestras al 90 % no cierran; la 4.ª sí
referencia_fija:        la mediana no cambia durante el evento
sin_recuperacion:       en línea, 2 h sin recuperar → cierra sin_recuperacion y recalcula
ap_no_vuelve:           sin contacto 3 h → sigue abierto
recaida_reabre:         cierra y vuelve a caer a los 20 min → reabre, referencia original
recaida_tarde:          a los 40 min → abre evento nuevo
hueco_no_es_caida:      hueco:true → sin cambios
hueco_largo_reinicia:   hueco de más de 10 min → ventana vacía, y sin caída falsa al volver
null_no_es_caida:       clientes:null → ignorada
```

Gradual: mediana de las 5 primeras frente a las 5 últimas de `ventanaGradual`, cumple `caidaPct` y `caidaMin`, y ningún salto entre muestras alcanza el umbral brusco.

- [ ] **Step 2: Verificar que fallan.**
- [ ] **Step 3: Implementar `detector.js`** como función pura sin reloj propio: el tiempo sale de `muestra.ts`.
- [ ] **Step 4: Verificar que pasan.** Expected: todas pasan.
- [ ] **Step 5: Commit.** `feat: detector de pérdida de clientes`

### Task 7: Salud de ronda y agrupador

**Files:**
- Create: `backend/src/comparador/salud.js`, `backend/src/comparador/agrupador.js`, `backend/tests/agrupador.test.js`

**Interfaces:**
- Produces: `clasificarRonda({ error, apsRecibidos, apsConocidos, sinContactoNuevos }, umbrales) → "normal"|"ceguera"|"duda_cnmaestro"`.
- Produces: `agrupar(estado, cambiosConAp, ts, total, umbrales) → { estado, cambios: CambioIncidente[] }`. `cambiosConAp`: `{ mac, torre, eventoId, cambio }`. `CambioIncidente`: `{ tipo: "abre"|"suma"|"cierra", alcance: "torre"|"red", clave, rotulo?, eventoIds }`.

- [ ] **Step 1: Escribir pruebas.** `ceguera_por_error`, `ceguera_por_caida_de_lista`: 324 → 150. `duda_lista_completa_mitad_sin_contacto`: 324 recibidos y 170 sin contacto nuevos. `normal`. `tres_ap_misma_torre_abre`: en 60 s. `dos_no_abre`. `fuera_de_ventana_no_abre`. `alternante_un_incidente`: caídas a las 10:01:27, 10:05:57 y 10:09:57 en la torre → 1 incidente. `cierra_tras_15_min`: todos recuperados 15 min. `recaida_antes_de_15_no_cierra`. `torre_null_no_agrupa`. `red_25_pct_en_mas_de_una_torre`. `red_una_sola_torre_no_es_red`.
- [ ] **Step 2: Verificar que fallan.**
- [ ] **Step 3: Implementar.**
- [ ] **Step 4: Verificar que pasan.**
- [ ] **Step 5: Commit.** `feat: agrupación en incidentes y salud de ronda`

### Task 8: Evidencia

**Files:**
- Create: `backend/src/comparador/evidencia.js`, `backend/tests/evidencia.test.js`

**Interfaces:**
- Produces: `armarEvidencia({ inicioTs, metricasPrevias, bandas, identidad, smAfectados }) → Evidencia`. `Evidencia`: `{ valores: [{ campo, serie:[{ts,valor}], ultimo, antiguedadS, banda, estado: "normal"|"fuera"|"sin_referencia" }], cambiosDiscretos: [{ campo, antes, despues, ts }], clientes: [...], parcial: boolean }`.
- Produces: `confirmarAlVolver(evidencia, metricaPosterior) → { confirmada: boolean, motivos: string[] }`.

- [ ] **Step 1: Escribir pruebas.** `antiguedad`: última métrica 240 s antes → `antiguedadS === 240`. `fuera_de_banda`: mediana ± 1,5 × IQR. `pocos_datos_sin_referencia`: menos de 20 valores. `diez_muestras_distintas`: colapsa `lstUpd` repetidos. `cambios_discretos`: `rfFreq`, `chWidth`, `txPower`, `firmware`, `gpsSync`, `dfsSts`, `rebCnt`. `parcial_tras_reinicio`: anillo vacío → `parcial:true`. `confirma_nosta_bajo`: 43 → 15 (cae al menos 30 %). `confirma_dropcount`: 0 → 164 (sube 5 o más). `confirma_reinicio`: `rebCnt` sube. `no_confirma`: sin cambios.
- [ ] **Step 2: Verificar que fallan.**
- [ ] **Step 3: Implementar funciones puras.** Validar sobre la grabación si `sys.upTime` indica reinicios; si no es fiable, usar solo `rebCnt` y anotarlo.
- [ ] **Step 4: Verificar que pasan.**
- [ ] **Step 5: Commit.** `feat: evidencia de eventos`

### Task 9: Motor y persistencia de eventos

**Files:**
- Create: `backend/src/modelos/{evento,incidente}.js`, `backend/src/repos/eventos.js`, `backend/src/motor/motor.js`, `backend/tests/motor.test.js`
- Modify: `backend/app.js`

**Interfaces:**
- Consumes: `alRonda` (Tarea 5), `evaluar` (6), `clasificarRonda`, `agrupar` (7), `armarEvidencia`, `confirmarAlVolver` (8).
- Produces: `crearMotor({ repos, umbrales, publicar }) → { reconstruir(): Promise<void>, procesarRonda(ronda): Promise<void> }`. `publicar(evento, datos)` con `"ronda" | "alarma"`.
- `Evento`: `{ mac, torre, clase, estado: "abierto"|"reconocido"|"cerrado", cierre?, inicioTs, finTs?, referencia, confirmada?, repeticiones, episodios: [{ inicioTs, finTs?, clase, evidencia }], incidenteId?, sinContactoProlongado }`. Índices `(estado, inicioTs desc)`, `(mac, inicioTs desc)`, `(torre, inicioTs desc)`, `(inicioTs desc)`, TTL 1 año sobre `fecha`.
- Alarma: se expone por incidente si existe, si no por evento. No hay colección aparte.

- [ ] **Step 1: Escribir pruebas contra Mongo temporal.** `caida_crea_evento_con_evidencia`. `ceguera_no_crea_eventos`. `duda_sin_alarmas_por_ap`: un incidente rotulado "Posible falla de cnMaestro o de su enlace". `transiciones_sm_se_guardan`. `inicio_refinado_con_dntime`. `reinicio_durante_evento`: se crea un motor nuevo, `reconstruir()` y la ronda siguiente no duplica ni cierra el evento. `reconocido_reabre_y_avisa_una_vez`. `primera_metrica_posterior_confirma`. `ap_sin_contacto_prolongado`: tras 24 h marca el indicador, sin nuevos avisos. `publica_cambios`.
- [ ] **Step 2: Verificar que fallan.**
- [ ] **Step 3: Implementar.** Las bandas se calculan después de abrir el evento, sin bloquear la ronda, sobre `metricas_ap` de 7 días en la misma franja de ±1 hora, con `maxTimeMS: 5000`; si falla, `sin_referencia`. Un error de una ronda se registra y no detiene el colector.
- [ ] **Step 4: Verificar que pasan.**
- [ ] **Step 5: Conectar en `app.js` y commit.** `feat: motor de eventos e incidentes`

### Task 10: Aceptación con la grabación

**Files:**
- Create: `backend/scripts/anonimizar-grabacion.js`, `backend/tests/fixtures/yrigoyen-2026-11-05.json.gz`, `backend/tests/replay.test.js`, `backend/tests/fixtures/README.md`

**Interfaces:**
- Consumes: `normalizarRonda`, `crearMotor` con repos en memoria o Mongo temporal.

- [ ] **Step 1: Generar el fixture.** El script toma `~/mh-medicion/rondas`, reemplaza MAC con HMAC y clave descartable, agrega torre seudonimizada (tabla MAC-torre pedida una vez a la API, con la torre de los 13 AP como `torre-Y`), y quita nombres, IP y coordenadas. Verificar con `grep` que el fixture no contiene IP, MAC real ni nombres; tamaño menor a 5 MB. El README indica que es un corte de luz confirmado por Hernán.
- [ ] **Step 2: Escribir la prueba.**

```js
test("corte de luz en torre-Y", async () => {
  const r = await reproducir("yrigoyen-2026-11-05.json.gz");
  const inc = r.incidentes.filter(i => i.clave === "torre-Y");
  assert.equal(inc.length, 1);
  assert.equal(inc[0].eventoIds.length, 13);
  assert.ok(r.eventosDe("torre-Y").every(e => e.episodios.at(-1).clase === "ap_sin_contacto"));
  assert.ok(r.eventosDe("torre-Y").some(e => e.episodios.length >= 2));
  assert.equal(r.rondasCeguera, 0);
});
```

- [ ] **Step 3: Verificar que falla o pasa** y corregir el detector si falla por una regla, nunca ajustando el fixture.
- [ ] **Step 4: Revisar el resto.** Imprimir los demás eventos y su resultado. Con los hasta 16 AP sin contacto, revisar a mano y fijar en la prueba los esperados, marcados como "revisado".
- [ ] **Step 5: Revisar con la grabación larga.** Con las 24 h de la Tarea 5, comparar cantidad de eventos, incidentes y falsos evidentes, y reportar a Hernán las cifras. Ajustar umbrales solo con su acuerdo.
- [ ] **Step 6: Commit.** `test: aceptación con grabación real`

---

## Etapa 3: interfaz

### Task 11: API de lectura

**Files:**
- Create: `backend/src/rutas/{ahora,eventos,aps}.js`, `backend/tests/rutas.test.js`
- Modify: `backend/app.js`

**Interfaces:**
- `GET /api/ahora` → `{ salud, resumen: { aps, apsEnLinea, apsSinContacto, clientes }, alarmas: AlarmaResumen[], sinContactoProlongado: [...], grilla: { pasos:[ts], filas:[{ mac, nombre, torre, red, valores:[clientes|null], estados:[...] , gravedad }] } }`. Última hora, en caché por ronda.
- `GET /api/eventos?desde&hasta&torre&clase&estado&page&limit` (máximo 200, ordenado por `inicioTs`). `GET /api/eventos/:id`. `GET /api/incidentes/:id`. `GET /api/eventos.csv`.
- `POST /api/eventos/:id/reconocer`, `POST /api/eventos/:id/cerrar`, `POST /api/incidentes/:id/reconocer`.
- `GET /api/aps`, `GET /api/ap/:mac?desde&hasta` → `{ identidad, clientes, metricas, eventos, rango, reducido }`. Por defecto 24 h, máximo 30 días (más → 400), máximo 1.000 puntos por serie, reducidos en el servidor.

- [ ] **Step 1: Escribir pruebas.** `ahora_ordena_por_gravedad`. `ap_rango_excesivo_400`. `ap_reduce_a_1000`. `ap_mac_invalida_400`. `eventos_limit_200`. `eventos_query_con_objeto_400`: rechaza parámetros no string. `sin_lookup`: inspecciona que no se use `$lookup`. `csv_con_encabezado`. `csv_neutraliza_formulas`: un nombre `=SUMA(...)` sale con apóstrofo. `max_time_ms`: errores de tiempo devuelven 503.
- [ ] **Step 2: Verificar que fallan.**
- [ ] **Step 3: Implementar.**
- [ ] **Step 4: Verificar que pasan.**
- [ ] **Step 5: Commit.** `feat: API de lectura`

### Task 12: Sockets

**Files:**
- Create: `backend/src/sockets.js`, `backend/tests/sockets.test.js`
- Modify: `backend/app.js`

**Interfaces:**
- Produces: `crearSockets(server) → { publicar(evento, datos) }`. Eventos: `ronda` `{ ts, hueco, ceguera, resumen, deltaGrilla: [{ mac, valor, estado }] }`, `alarma` `AlarmaResumen`. Sin `origin` abierto y sin snapshot al conectar: el cliente pide REST.

- [ ] **Step 1: Escribir pruebas.** `ronda_menor_a_30kb`: 324 AP. `no_envia_snapshot_al_conectar`. `alarma_llega_a_conectados`.
- [ ] **Step 2: Verificar que fallan.**
- [ ] **Step 3: Implementar y pasar `publicar` al motor.**
- [ ] **Step 4: Verificar que pasan.**
- [ ] **Step 5: Commit.** `feat: publicación de cambios por socket`

### Task 13: Base de la interfaz

**Files:**
- Create: `frontend/src/tema.css`, `frontend/src/utils/{frescura,grilla,formato}.js` con sus `.test.js`, `frontend/src/hooks/{useTiempoReal,useApi}.js`, `frontend/src/componentes/{Marco,EstadoBadge,BarraFrescura}.jsx`
- Modify: `frontend/src/App.jsx`, `frontend/src/index.css`, `frontend/index.html`, `frontend/package.json`, `frontend/vite.config.js`, `frontend/nginx.conf`
- Delete: `frontend/src/components`, `frontend/src/services`, `frontend/src/utils/eventos.js`, `frontend/tailwind.config.js`

**Interfaces:**
- Produces: `estadoFrescura(ultimaTs, ahora) → "vigente"|"demorado"|"sin_datos"` (hasta 45 s, hasta 90 s, más de 90 s); `aplicarDelta(grilla, delta) → grilla`; `formatearAntiguedad(s)`.
- Produces: `useTiempoReal() → { conectado, ronda, alarmas, recargar }`, que recarga `/api/ahora` en cada conexión; `useApi(url) → { datos, error, cargando, reintentar }`.
- Produces: `<EstadoBadge estado>` con ícono Lucide y texto; `<Marco>` con navegación Ahora, Reportes y Ajustes.

- [ ] **Step 1: Escribir pruebas de utilidades.** `vigente_40s`, `demorado_60s`, `sin_datos_91s`, `delta_actualiza_fila`, `delta_mac_nueva_agrega`, `socket_caido_es_sin_datos`: sin `conectado` y con última ronda vieja → `sin_datos`. `antiguedad_legible`.
- [ ] **Step 2: Verificar que fallan.**
- [ ] **Step 3: Implementar.** Tema según spec sección 8, como variables de `@theme`: fondo `#0F172A`, tarjeta `#1B2336`, borde `#475569`, texto `#F8FAFC`, secundario `#94A3B8`, normal `#22C55E`, crítico `#EF4444`, más un ámbar y un gris azulado con contraste de al menos 4,5:1 comprobado. `lang="es"`. Números tabulares. Sin animaciones permanentes, y respetar `prefers-reduced-motion`. `ErrorBoundary` en `App`. Quitar `echarts`, `leaflet`, `react-leaflet`, `@types/leaflet`, `tslib`, `axios` y usar `npm ci`.
- [ ] **Step 4: `nginx.conf`.** `/assets/` con `try_files $uri =404` y caché `immutable`; `index.html` con `no-cache`; `resolver 127.0.0.11` para `backend`; `server_tokens off` y cabeceras `X-Content-Type-Options`, `Referrer-Policy` y `Content-Security-Policy`.
- [ ] **Step 5: Verificar.** Pruebas, lint y build pasan.
- [ ] **Step 6: Commit.** `feat: base visual y tiempo real`

### Task 14: Pantalla Ahora

**Files:**
- Create: `frontend/src/paginas/Ahora.jsx`, `frontend/src/componentes/GrillaAps.jsx`

**Interfaces:**
- Consumes: `GET /api/ahora`, `useTiempoReal`, `aplicarDelta`.

- [ ] **Step 1: Implementar.** Orden de pantalla: `BarraFrescura` ("última muestra hace 12 s", en rojo pasados 90 s), aviso de ceguera, resumen de AP y clientes, alarmas abiertas por incidente con botón Reconocer y sección "sin contacto prolongado", y grilla con última hora, ordenada por gravedad, filtrable por torre y red. Cada celda imprime valor o símbolo además del color, con versión en tabla y enlace al AP.
- [ ] **Step 2: Desplegar frontend.** `docker compose up -d --build frontend`, 8081 otra vez en servicio. Actualizar la spec si cambia el nombre de algo.
- [ ] **Step 3: Verificar en navegador** con Claude in Chrome, a 1440 y 375 px: los datos cambian solos a los 30 s; `docker stop maestrohub-backend` lleva la barra a "sin datos" antes de 100 s, sin datos viejos presentados como vigentes, y al arrancar se recupera. Sin errores en consola, teclado y foco visibles.
- [ ] **Step 4: Commit.** `feat: pantalla Ahora`

### Task 15: Pantalla de evento e incidente

**Files:**
- Create: `frontend/src/paginas/Evento.jsx`, `frontend/src/componentes/{LineaTiempo,TablaEvidencia}.jsx`

**Interfaces:**
- Consumes: `GET /api/eventos/:id`, `GET /api/incidentes/:id`.

- [ ] **Step 1: Implementar** `/eventos/:id` e `/incidentes/:id`: encabezado con clase y texto de "qué se puede afirmar" (spec 6.3), línea de tiempo con episodios, AP y clientes afectados, y `TablaEvidencia` con columnas valor, antes, inicio, después, normal, antigüedad y estado. Los campos sin documentar (`txcap`, `txqul`, `dropCount`) llevan su nombre original. Botones Reconocer, Cerrar y Descargar CSV. Si `parcial`, se indica.
- [ ] **Step 2: Verificar en navegador** con un evento real o de la grabación: responde las cuatro preguntas de la spec sección 1 y el enlace directo funciona. Ningún texto dice "causa".
- [ ] **Step 3: Commit.** `feat: pantalla de evento e incidente`

### Task 16: Pantalla de AP

**Files:**
- Create: `frontend/src/paginas/Ap.jsx`, `frontend/src/componentes/GraficoSerie.jsx`

**Interfaces:**
- Consumes: `GET /api/ap/:mac`.

- [ ] **Step 1: Implementar** `/ap/:mac`: identidad, selector 1 h, 24 h (por defecto), 7 d y 30 d, gráfico de clientes con eventos marcados por forma y texto, y gráficos sincronizados de CPU, throughput, utilización y retransmisión. Eje de tiempo real, con huecos visibles. Tabla alternativa de los datos. Lista de eventos del AP.
- [ ] **Step 2: Verificar en navegador** los 4 rangos: 30 días responde en menos de 3 s, con menos de 1.000 puntos por serie; 404 distinto de error de conexión.
- [ ] **Step 3: Commit.** `feat: pantalla de AP`

---

## Etapa 4: reportes y ajustes

### Task 17: Reporte de coincidencias

**Files:**
- Create: `backend/src/reportes/coincidencias.js`, `backend/src/rutas/reportes.js`, `backend/tests/coincidencias.test.js`, `frontend/src/paginas/Reportes.jsx`
- Modify: `backend/app.js`

**Interfaces:**
- Produces: `compararConControl(casos: Bandera[][], controles: Bandera[][]) → [{ condicion, enEventos: {n,total,pct}, enNormal: {n,total,pct}, distingue: boolean, pocosCasos: boolean }]`. `distingue`: diferencia de al menos 20 puntos con 10 casos o más.
- `GET /api/reportes/coincidencias?desde&hasta[&torre]` → `{ casos, episodios, porTorre, porModelo, porFirmware, porFrecuencia, porHora, apsMasAfectados, condiciones }`. Máximo 90 días. `GET /api/reportes/coincidencias.csv`.
- Control: 200 pares `(mac, ts)` de los mismos AP, sin evento en ±1 hora, con semilla derivada del rango, para que sea repetible. Se evalúa con las mismas banderas de la evidencia.

- [ ] **Step 1: Escribir pruebas.** `ejemplo_no_distingue`: 60 % frente a 55 % → `distingue:false`. `distingue`: 60 % frente a 20 %, con 20 casos. `pocos_casos`: 5 casos → `pocosCasos:true`. `incidente_cuenta_una_vez`: un incidente de 13 AP y 3 episodios → `casos` 1, `episodios` 3. `control_repetible`. `rango_excesivo_400`. `sin_eventos`: responde vacío, sin error.
- [ ] **Step 2: Verificar que fallan.**
- [ ] **Step 3: Implementar backend** con `maxTimeMS: 20000` y `allowDiskUse`. Sin calcular más de una vez: caché por rango de 10 minutos.
- [ ] **Step 4: Verificar que pasan.**
- [ ] **Step 5: Implementar `Reportes.jsx`:** selector de fechas, tablas con cantidad de casos, gráfico de barras con valores impresos, CSV. Mensaje "coincide" y aviso con pocos casos.
- [ ] **Step 6: Verificar en navegador** con los datos acumulados, y commit. `feat: reporte de coincidencias`

### Task 18: Ajustes

**Files:**
- Create: `backend/src/modelos/config.js`, `backend/src/rutas/config.js`, `backend/tests/config.test.js`, `frontend/src/paginas/Ajustes.jsx`
- Modify: `backend/src/motor/motor.js`, `backend/src/colector/colector.js`, `backend/app.js`

**Interfaces:**
- `GET /api/config` → `{ umbrales, porModelo, excluidos, historial }`. `PUT /api/config` con `{ umbrales?, porModelo?, excluidos? }`. Usuario desde `X-Remote-User`, puesto por Nginx.
- `validarConfig(obj) → { ok, errores: [{ campo, mensaje }], valor }`.

- [ ] **Step 1: Escribir pruebas.** `rechaza_tipos`, `rechaza_rangos`: `caidaPct` entre 1 y 100, `caidaMin` de 1 en adelante, `recuperaPct` mayor que `caidaPct`. `rechaza_claves_desconocidas`. `excluidos_son_mac`. `merge_profundo`: cambiar un umbral no borra el resto. `historial_guarda_usuario_y_valores`. `sin_usuario_401`. `aplica_sin_reinicio`: la siguiente ronda usa el nuevo valor. `config_invalida_guardada_usa_defecto`. `excluido_con_evento_abierto_cierra`: `cierre: "excluido"`.
- [ ] **Step 2: Verificar que fallan.**
- [ ] **Step 3: Implementar backend.** Sin `zod`: una validación propia y breve alcanza.
- [ ] **Step 4: Verificar que pasan.**
- [ ] **Step 5: Implementar `Ajustes.jsx`:** etiquetas visibles, error junto al campo, explicación del efecto, historial.
- [ ] **Step 6: Verificar en navegador y commit.** `feat: ajustes con validación e historial`

---

## Etapa 5: reemplazo

### Task 19: Seguridad y despliegue final

**Files:**
- Modify: `frontend/nginx.conf`, `frontend/Dockerfile`, `backend/Dockerfile`, `docker-compose.yml`, `docker-compose.override.yml`, `docker-compose.dev.yml`, `backend/package.json`, `frontend/package.json`, `README.md`, `CLAUDE.md`
- Create: `scripts/acceso-docker-user.sh`, `frontend/.htpasswd.example`

- [ ] **Step 1: Login en escrituras.** Nginx con `auth_basic` en todo método distinto de `GET` y `HEAD` bajo `/api/`, pasando `X-Remote-User`. `.htpasswd` montado desde fuera de git. Eliminar `VITE_API_KEY` y `API_KEY` del compose y del código. Verificar con `curl`: `PUT` sin usuario 401, con usuario 200 y `GET` 200.
- [ ] **Step 2: Imágenes y dependencias.** `node:22-alpine`, Nginx estable actual, versiones fijas, `npm ci` en frontend, Mongoose fijado por compatibilidad con 4.4. `npm audit --omit=dev` sin altas ni críticas alcanzables; lo que quede, listarlo.
- [ ] **Step 3: Endurecer.** `no-new-privileges`, `cap_drop` donde sea posible, comentarios del override corregidos, Mongo sin publicar puerto, compose de desarrollo solo en `127.0.0.1`.
- [ ] **Step 4: Regla de acceso.** `scripts/acceso-docker-user.sh <rango>` agrega la regla en `DOCKER-USER` para el 8081, persistente tras reinicio. **No aplicar hasta que Hernán dé el rango.** Si sigue pendiente, dejarlo escrito como pendiente en el cierre.
- [ ] **Step 5: Actualizar `README.md` y `CLAUDE.md`** con el alcance, los comandos y la operación. Quitar lo de PMP450 y LTU.
- [ ] **Step 6: Commit.** `chore: seguridad y documentación del reemplazo`

### Task 20: Ensayo y cierre

**Files:**
- Create: `docs/2026-11-epmp-ensayo.md`

- [ ] **Step 1: Desplegar y correr 48 h,** sin `GRABAR_RONDAS`.
- [ ] **Step 2: Medir y registrar en el documento:** huecos y duración de rondas, memoria y CPU por contenedor, `db.stats()` contra lo estimado en la spec 5.2, bytes por día (menos de 2 GB), y tiempos y memoria de `ngn-app` contra `linea-base.csv` (no debe empeorar).
- [ ] **Step 3: Simular fallo de cnMaestro.** Con un cliente apuntado a un host inválido por `.env` durante 2 rondas o más: ningún evento de AP, y aviso de ceguera. Restaurar y confirmar la recuperación sin caídas falsas.
- [ ] **Step 4: Validar un caso real** con Hernán: reporte que responda las cuatro preguntas.
- [ ] **Step 5: Limpiar.** Borrar `~/mh-medicion` tras conservar el fixture, y el script de línea de base. Preguntar a Hernán si borrar el volumen `maestrohub_mongo_data`; sin confirmación, queda.
- [ ] **Step 6: Commit.** `docs: resultado del ensayo`
