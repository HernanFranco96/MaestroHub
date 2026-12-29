# CLAUDE.md

Guía para Claude Code (claude.ai/code) al trabajar en este repositorio.

## Qué es

Vigía ePMP (nombre visible; el proyecto, las carpetas, los contenedores, los volúmenes y la base de Mongo siguen llamándose `maestrohub`) detecta cuándo empieza una pérdida de clientes en los AP ePMP y muestra qué tenía de distinto ese AP en ese momento. Lee solo del cnMaestro `181.225.12.100`, solo equipos ePMP, cada 30 s; guarda muestras en MongoDB, corre un detector por AP, agrupa los eventos en incidentes de torre o de red y publica los cambios por Socket.IO. Cada evento genera una alarma guardada (historia del AP y de sus clientes alrededor de la caída) y la web exige login con usuarios propios. Se quitaron el monitoreo de PMP450 y LTU y los servidores `.106` y `.107`. La documentación de diseño está en `docs/superpowers/specs/2026-11-05-epmp-perdida-clientes-design.md` y, para el rediseño (login, alarmas guardadas, comparar), en `docs/superpowers/specs/2026-11-12-vigia-epmp-design.md`; el README tiene el despliegue.

`backend/` y `frontend/` son proyectos npm independientes, sin paquete compartido: hay que hacer `cd` al que corresponde antes de correr sus scripts. Código y textos de usuario en castellano; los nombres de código también (`torre` es el nodo, `red` es la ciudad).

## Reglas que no se rompen

- La herramienta solo lee de cnMaestro: únicamente `POST /cn-srv/login` y `GET /0/cn-srv/stats/devices`. TLS no se desactiva: `clienteCnMaestro.js` exige el certificado fijado en `certs/cnmaestro.pem` (huella SHA-256).
- Un hueco nunca cuenta como caída. Una ronda de más de 25 s se saltea la siguiente y queda como hueco; nunca hay dos rondas a la vez. Si cnMaestro falla, no devuelve lista o la cantidad de equipos cae más de 50 %, no se abre ningún evento.
- Un dato sin validar nunca detiene el colector: un número no finito pasa a `null` y un `sys.online` no booleano también.
- Sin `$lookup` por AP, sin consultas sin límite: `maxTimeMS` en toda ruta y ordenamientos sobre índice (Mongo 4.4 falla al ordenar más de 100 MB en memoria).
- Vocabulario de interfaz: "coincide", nunca "causa". Un reporte de coincidencias no afirma causalidad.
- `comparador/`, `alarmas/ventana.js` y `alarmas/causas.js` son funciones puras: sin reloj, base ni red. El tiempo sale de `muestra.ts` (ms epoch, UTC). En el frontend `utils/` también es puro (lo que toca `fetch` o el navegador va en `hooks/` o en la página).
- Todo `/api` exige sesión salvo `GET /api`, `GET /api/salud` y `POST /api/sesion`. Toda escritura (todo lo que no es `GET` o `HEAD`) exige además `Origin` igual a `Host` (o `Sec-Fetch-Site: same-origin`); si no, 403 `origen`. En el frontend las escrituras van por `pedirEscritura` (`hooks/useApi.js`), que avisa de la sesión perdida; no usar `fetch` directo para escribir.
- Las alarmas guardadas no vencen (sin TTL) y las arma el armador; solo `rellenar-alarmas.js` las crea fuera de él. Lo único que edita el operador es la clasificación (causa y nota).
- No tocar `ngn-app`, `oxidized` ni `ngn-netops` (comparten la VM). No borrar el volumen `maestrohub_mongo_data` (datos de la etapa anterior) sin confirmación expresa.

## Comandos

Backend (`cd backend`):
- `npm run dev`: `node --watch app.js`. `npm start`: una sola vez.
- Pruebas, con el Mongo 4.4 temporal: `bash tests/mongo-prueba.sh up`, luego `node --test --test-concurrency=1`, y `bash tests/mongo-prueba.sh down` (levanta `maestrohub-mongo-prueba` en `127.0.0.1:27118`, datos en memoria). Sin ese Mongo las pruebas que lo necesitan fallan a propósito; `SIN_MONGO=1` las saltea de forma explícita. `MONGO_URI_PRUEBA` apunta a otro Mongo.
- No hay script de lint en el backend.

Frontend (`cd frontend`):
- `npm run dev`: Vite en `:5173`, con proxy de `/api` y `/socket.io` a `VITE_DEV_PROXY_TARGET` (por defecto `http://localhost:3000`).
- `npm test` (`node --test "src/utils/*.test.js"`), `npm run lint` (oxlint, configuración en `.oxlintrc.json`) y `npm run build`. Antes de dar algo por terminado: `npm test && npm run lint && npm run build`.

Docker (desde la raíz; necesita `.env`, ver `.env.example`):
- Producción: `docker compose up -d --build`. Necesita `certs/cnmaestro.pem` (fuera de git).
- Usuarios: `docker compose exec -it backend node scripts/crear-usuario.js <usuario> <admin|operador> "<Nombre>"` (exige terminal; pide la clave dos veces, mínimo 10 caracteres; si el usuario existe, le resetea la clave y cierra sus sesiones). El primer administrador se crea así.
- Alarmas de eventos anteriores al despliegue: `docker compose run --rm backend node scripts/rellenar-alarmas.js --desde <ISO> [--rondas <dir>]` (repetible, no duplica).
- Desarrollo: `docker compose -f docker-compose.yml -f docker-compose.dev.yml up`. Todo puerto en `127.0.0.1`; sin Nginx (el login lo exige el backend igual).
- `scripts/acceso-docker-user.sh <rango-CIDR>` limita el puerto de la web (8081) en `DOCKER-USER`. Se ejecuta a mano, con el rango que dé Hernán; no aplicarlo por iniciativa propia.

Variables del backend (`app.js` exige las cinco primeras): `MONGO_URI`, `CNMAESTRO_HOST`, `CNMAESTRO_USER`, `CNMAESTRO_PASS`, `CNMAESTRO_CERT_PATH`. Opcionales: `PORT` (3000), `HOST` (por defecto `127.0.0.1`; compose fija `0.0.0.0` porque dentro del contenedor tiene que atender en todas las interfaces y publica solo `127.0.0.1` en el host), `GRABAR_RONDAS` (directorio donde grabar cada ronda cruda en gzip; en compose, `/rondas`; retención rodante de 24 h, sin tope de grabación; de ahí el armador de alarmas lee la historia por cliente, así que sin esto las alarmas quedan sin clientes), `LOG_LEVEL` (pino, por defecto `info`).

## Arquitectura

### Flujo del backend

1. `app.js` valida las variables, lee el certificado, conecta a Mongo (`config/db.js`, con `socketTimeoutMS: 60000`), asegura los índices, arma el motor (`motor.reconstruir()` lee su estado guardado; si falla, el proceso sale para que Docker lo reintente), monta las rutas bajo `/api` e inicia el colector.
2. `colector/colector.js`: una ronda cada 30 s alineada a múltiplos de 30 s. `clienteCnMaestro.js` hace el login y la consulta; `normalizar.js` filtra ePMP y pasa a muestras (nunca lanza); `anilloSm.js` mantiene en memoria las últimas muestras de cada SM. Cada ronda guarda estados, métricas nuevas, transiciones de SM y la muestra de la ronda, y recién entonces llama a `motor.procesarRonda`.
3. `motor/motor.js`: por ronda corre `comparador/detector.js` (máquina de estados por AP: caída brusca, pérdida total, gradual, AP sin contacto, recuperación, sin recuperación, recaída) y `comparador/agrupador.js` (incidentes de torre y de red). `comparador/salud.js` decide si la ronda es confiable (`normal`, `duda_cnmaestro` o `ceguera`). `motor/cambiosEvento.js` y `cambiosIncidente.js` aplican a la base lo que devuelven; `evidencia.js` congela la evidencia del evento. Un error de una ronda se registra y nunca llega al colector.
4. `alarmas/armador.js`: cada 5 min arma las alarmas guardadas. Crea la de cada evento reciente (salvo AP excluidos), reabre las cerradas cuyo evento se reabrió, recalcula la ventana de las abiertas y lee las rondas grabadas (hasta 240 por pasada) para la historia por cliente. Ventana (`ventana.js`): de 6 h antes del inicio a 1 h después de la recuperación; sin recuperación, 24 h tras el inicio; tope duro 48 h (`recortada`). `causas.js` es la lista de causas; `extraer.js`, `series.js` y `clientes.js` arman las series; `relleno.js` sirve al script de relleno.
   `avisos/`: mensaje de Discord cuando un AP en línea que tenía clientes queda en 0 durante 2 min. `ceros.js` (estado por AP), `clasificar.js` (gradual o de golpe, y qué se descarta: menos de 3 clientes, o cayó a la vez el 80 % del nodo, posible corte de luz) y `texto.js` son puros; `discord.js` es el webhook (su dirección es secreta: no va al log); `avisador.js` corre después del motor en cada ronda, junta en un mensaje los que caen dentro de 3 min y guarda su estado en `estado_motor`, `_id: "avisos_cero"`. No depende del detector ni de `caidaMin`; un AP sin contacto no avisa. Variables `DISCORD_WEBHOOK_URL` y `AVISOS_URL` (opcionales; sin la primera queda apagado). Prueba: `docker compose exec backend node scripts/probar-discord.js`.
5. `rutas/`: `sesion`, `usuarios`, `ahora`, `aps`, `eventos`, `alarmas`, `reportes`, `config`, `copias` y `salud`. Todas validan la query con `leerQuery` (cada clave una sola vez, claves desconocidas dan 400). `reportes/coincidencias.js` calcula el reporte; `rutas/reportes.js` guarda 10 minutos por rango, comparte la promesa entre pedidas iguales y responde 503 `calculo_en_curso` si ya hay otro cálculo.
6. `sockets.js`: solo emite `ronda` y `alarma`; no manda estado al conectar (la interfaz lo pide por REST). El handshake exige la cookie de sesión y el mismo origen; una sesión vencida o un usuario desactivado recibe `sesion_vencida` y se desconecta.

Los umbrales iniciales están en `config/umbrales.js`; los efectivos se editan desde `/ajustes` (`PUT /api/config`, validación en `config/ajustes.js`, valor vigente en `config/servicioConfig.js`). Si la base falla se sigue con lo último conocido: un ajuste nunca detiene una ronda. `excluidos` es la lista negra de AP: el motor no los evalúa (cierra su evento con cierre `excluido`) ni los cuenta en el resumen ni en el porcentaje de red (la salud del feed sí los cuenta), y las rutas de lista y reportes los filtran en cada pedido (`sinListaNegra` en `rutas/comun.js`); por enlace directo se ven con `listaNegra: true`.

### Datos (MongoDB 4.4, driver nativo en `repos/`, esquemas e índices en `modelos/`)

`usuarios` (contraseña con scrypt), `sesiones` (en la base va el sha256 del token; TTL por `vence`), `alarmas` (sin TTL), `aps` (identidad por MAC), `estado_ap` (un documento por AP y hora), `metricas_ap`, `transiciones_sm`, `eventos`, `incidentes`, `muestras_recolector`, `config` y `config_historial`, y el estado del motor. Retención por índice TTL sobre `fecha`: `estado_ap` y `metricas_ap` 90 días; `muestras_recolector` 30 días; `transiciones_sm`, `eventos`, `incidentes` y `config_historial` 1 año. Se usa Mongo 4.4 porque la CPU virtual de la VM no tiene AVX y Mongo 5 o más nuevo no arranca. Mongoose está fijado en la versión probada contra 4.4.

### Seguridad

- Login en el backend (`auth/`, `rutas/sesion.js`): usuarios propios en Mongo con contraseña scrypt, cookie `vigia_sesion` (`HttpOnly; SameSite=Strict`, token aleatorio), vencimiento fijo a las 12 h sin renovarse con el uso. Cada pedido relee el usuario: desactivarlo o cambiarle el rol rige en el pedido siguiente. Roles `admin` (ajustes y usuarios: `exigirAdmin`) y `operador` (ver, reconocer, cerrar, clasificar). Freno a los intentos fallidos por usuario e IP (espera creciente hasta 15 min). Chequeo de `Origin` en todas las escrituras y en el handshake de Socket.IO. Nginx ya no tiene login: solo reenvía y vacía `X-Remote-User`, que el backend ignora.
- Sin `Secure` en la cookie mientras producción sea HTTP. El aislamiento total de las cookies frente a otros servicios del mismo host (otros puertos) pide un hostname propio o TLS con prefijo `__Host-`.
- Contenedores con `no-new-privileges` y `cap_drop: ALL`; Nginx es `nginx-unprivileged` (escucha en 8080 dentro del contenedor); backend y frontend con el sistema de archivos de solo lectura (escribible: `/tmp` y, en el backend, `/rondas`).
- Versiones fijas de imágenes (`node:22.23.4-alpine`, `nginxinc/nginx-unprivileged:1.30.6-alpine`, `mongo:4.4`) y de dependencias npm. No hay clave de API compartida: el control es el login del backend.
- Pendiente de Hernán: limitar el puerto 8081 por rango de red (`scripts/acceso-docker-user.sh`).

### Frontend

SPA de Vite con React 19 y Tailwind 4, en `frontend/src`: `paginas/` (`Entrar`, `Ahora`, `APs`, `Ap`, `Alarmas`, `Alarma`, `Comparar`, `Incidente`, `Reportes`, `Ajustes`, `Usuarios`, `Cuenta` o Mi contraseña, `NoEncontrada`; rutas en `App.jsx`, todas protegidas salvo `/entrar`, y `/ajustes` y `/ajustes/usuarios` solo para administradores; `/eventos/:id` redirige a la alarma), `componentes/`, `hooks/` (`useApi` pide JSON con cancelación; `useTiempoReal` escucha `ronda` y `alarma` y recarga) y `utils/`, donde va la lógica pura con su prueba al lado (`*.test.js`): poner ahí lo que se pueda probar sin el navegador. Las acciones del operador (reconocer con causa y nota, cerrar, guardar ajustes) escriben con `pedirEscritura` y traducen 401, 404 y 409 a mensajes en castellano. En producción Nginx sirve el build y proxea `/api/` y `/socket.io/` a `backend:3000`, de modo que el navegador usa un solo origen y no hay CORS; en desarrollo lo hace el proxy de Vite.
