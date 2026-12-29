<p align="center">
  <img src="frontend/public/maestrohub.png" alt="Vigía ePMP" width="180" />
</p>

<h1 align="center">Vigía ePMP</h1>

<p align="center">
  Detecta cuándo empieza una pérdida de clientes en los AP ePMP y muestra qué tenía de distinto ese AP en ese momento.
</p>

---

## Qué hace

Vigía ePMP (el proyecto, las carpetas, los contenedores, los volúmenes y la base de Mongo siguen llamándose `maestrohub`) lee del cnMaestro `181.225.12.100` (solo equipos ePMP) cada 30 segundos, guarda las muestras en MongoDB y compara cada muestra nueva con las anteriores del mismo AP. Cuando los clientes de un AP caen, abre un **evento** con la evidencia congelada de ese momento. Si varios AP de una torre caen a la vez, los agrupa en un **incidente** de torre, y si cae una parte grande de la red, en un incidente de red. Todo se ve en una web que se actualiza por Socket.IO y que exige entrar con usuario y contraseña.

### Alarmas guardadas

Cada evento genera solo una **alarma guardada**: una copia de lo que pasó alrededor de la caída, que sigue ahí aunque las muestras vencan. Cubre desde 6 h antes del inicio hasta 1 h después de la recuperación; si no hay recuperación, 24 h después del inicio, y nunca más de 48 h (en ese caso queda marcada `recortada`). Tiene la historia del AP y la de cada cliente (sacada de las rondas grabadas), y el operador la clasifica con una causa (corte de luz, enlace, radio/AP, reinicio manual, clientes, desconocida u otra) y una nota. Un proceso (el armador) las arma o actualiza cada 5 minutos, hasta 240 rondas por pasada. Se pueden comparar varias alarmas alineadas en el momento de la caída.

### Usuarios y roles

Los usuarios están en Mongo (contraseña con scrypt) y entran por la web; la sesión es una cookie `vigia_sesion` que vence a las 12 h de entrar (fija, no se renueva). Hay dos roles: `admin` (todo, incluidos ajustes y usuarios) y `operador` (ver, reconocer, cerrar y clasificar). Cada pedido vuelve a leer al usuario: desactivarlo o cambiarle el rol rige de inmediato. Los intentos fallidos se frenan con una espera creciente (por usuario y por IP).

La herramienta solo lee. Contra cnMaestro hace únicamente `POST /cn-srv/login` y `GET /0/cn-srv/stats/devices`.

En esta versión se quitaron el monitoreo de PMP450 y LTU y los servidores `.106` y `.107`.

### Qué significa "coincide"

El reporte de coincidencias compara lo que había en los AP antes de los eventos con lo que había en momentos normales de esos mismos AP. Si una condición aparece más (o menos) en los eventos que en los períodos normales, la interfaz dice que **coincide**. Nunca dice que es la causa: una coincidencia puede ser azar y no explica por qué pasó.

### Reglas que no se rompen

- Un hueco (una ronda que no terminó en 25 s, o cnMaestro sin datos) **nunca cuenta como caída**. Si la consulta falla o la cantidad de equipos cae más de 50 %, no se abre ningún evento y se muestra un aviso.
- Si una ronda se pasa de 25 s, la siguiente se saltea y queda como hueco. Nunca corren dos a la vez.
- Un dato sin validar no detiene el colector: un número no finito pasa a `null`, y un `sys.online` que no es booleano también.
- Nada de `$lookup` por AP ni consultas sin límite: toda ruta lleva `maxTimeMS` y los ordenamientos van sobre índice (Mongo 4.4 falla al ordenar más de 100 MB en memoria).

## Pantallas

| URL | Qué muestra |
|---|---|
| `/entrar` | Entrar con usuario y contraseña (`?volver=` regresa a la página pedida) |
| `/` (Ahora) | Frescura de los datos, resumen, alarmas abiertas agrupadas por incidente y grilla de AP de la última hora |
| `/aps` | Lista de AP |
| `/ap/:mac` | Clientes y métricas del AP con los eventos marcados (rangos 6 h, 24 h, 7 d y 10 d) |
| `/alarmas`, `/alarmas/:id` | Lista con filtros y alarma guardada: línea de tiempo, AP y clientes, evidencia, reconocer con causa y nota (`/eventos/:id` redirige aquí) |
| `/comparar` | Alarmas elegidas en la lista, alineadas en la caída |
| `/incidentes/:id` | Incidente de torre o de red |
| `/reportes` | Reporte de coincidencias y descarga en CSV |
| `/ajustes` | Umbrales, modelos con umbrales propios y lista negra de AP, con historial de cambios (solo admin). Un AP en lista negra no se evalúa ni se muestra en ninguna lista, alarma, reporte ni total; sus muestras se siguen guardando y su página se ve solo por enlace, con un aviso |
| `/ajustes/usuarios` | Alta, cambio de rol, desactivación y reseteo de clave (solo admin) |
| `/cuenta` | Mi contraseña, tema y avisos sonoros de este navegador (alarma nueva; más de 90 s sin lecturas de cnMaestro) |

## Arquitectura

```mermaid
flowchart LR
    CN["cnMaestro .100"] -->|cada 30 s| Col["Colector"]
    Col --> Norm["Normaliza (solo ePMP)"]
    Norm --> Mongo[("MongoDB 4.4")]
    Norm --> Motor["Motor: detector + agrupador"]
    Motor --> Mongo
    Motor -->|ronda, alarma| Sock["Socket.IO"]
    Mongo --> API["API REST"]
    API --> Nginx["Nginx (reenvía; el login es del backend)"]
    Sock --> Nginx
    Nginx --> Web["Interfaz React"]
```

Backend (`backend/src`, Node 22, ESM):

| Carpeta | Contenido |
|---|---|
| `colector/` | `colector.js` (ronda cada 30 s), `clienteCnMaestro.js` (login y consulta, certificado fijado por huella), `normalizar.js`, `anilloSm.js`, `campos.js` |
| `comparador/` | Funciones puras: `detector.js` (máquina de estados por AP), `agrupador.js` (incidentes), `evidencia.js`, `salud.js` (ceguera o duda de cnMaestro), `estadistica.js` |
| `alarmas/` | `armador.js` (cada 5 min), `ventana.js` y `causas.js` (puros), `extraer.js`, `series.js`, `clientes.js`, `relleno.js` |
| `auth/` | `claves.js` (scrypt), `sesiones.js` (cookie, vencimiento, Origin) |
| `motor/` | `motor.js` corre detector y agrupador en cada ronda, persiste y publica |
| `reportes/` | `coincidencias.js`, el reporte de coincidencias |
| `repos/` | Acceso a Mongo con el driver nativo: `muestras.js`, `eventos.js`, `lecturas.js`, `config.js` |
| `rutas/` | Rutas REST bajo `/api` |
| `config/` | `umbrales.js` (valores iniciales), `ajustes.js`, `servicioConfig.js`, `db.js`, `logger.js` |
| `modelos/` | Esquemas e índices (incluye los TTL) |

Frontend (`frontend/src`): `paginas/`, `componentes/`, `hooks/` (`useApi`, `useTiempoReal`) y `utils/` (lógica pura con sus pruebas). React 19, Vite, Tailwind 4, Recharts y Socket.IO Client.

### Por qué MongoDB 4.4

La CPU virtual de la VM no tiene instrucciones AVX y MongoDB 5 o más nuevo no arranca sin ellas. Por eso la imagen es `mongo:4.4` y Mongoose está fijado en una versión probada contra 4.4. No subir de versión sin comprobar antes que la VM tenga AVX.

### Retención de datos

| Colección | Retención |
|---|---|
| `estado_ap`, `metricas_ap` | 90 días |
| `muestras_recolector` | 30 días |
| `transiciones_sm`, `eventos`, `incidentes`, `config_historial` | 1 año |
| `sesiones` | 12 h (hasta que vence la sesión) |
| `alarmas`, `usuarios`, `aps`, `config`, estado del motor | sin vencimiento |
| Rondas crudas en `/rondas` (archivos, no Mongo) | rodante: solo las últimas 24 h |

Se aplica con índices TTL sobre el campo `fecha`.

### Umbrales iniciales

Están en `backend/src/config/umbrales.js` y se pueden cambiar desde `/ajustes` sin desplegar. Son valores iniciales, a revisar tras dos semanas de datos reales: `caidaPct` 30, `caidaMin` 5, `ventana` 10, `minMuestras` 5, `ventanaGradual` 20, `recuperaPct` 90, `recuperaMuestras` 4, `sinRecuperacionMs` 7200000, `recaidaMs` 1800000, `muestrasSinContacto` 2, `incidenteTorreAps` 3, `incidenteVentanaMs` 60000, `incidenteCierreMs` 900000, `redPct` 25, `dudaCnMaestroPct` 50, `cegueraCaidaPct` 50, `huecoReiniciaMs` 600000.

## Despliegue

Requisitos: Docker y Docker Compose en la VM. El stack son tres contenedores: `maestrohub-mongodb`, `maestrohub-backend` y `maestrohub-frontend` (Nginx).

1. **Certificado de cnMaestro.** La herramienta no desactiva TLS: exige que el servidor presente exactamente el certificado guardado en `certs/cnmaestro.pem` (compara la huella SHA-256). Para guardarlo, desde una red que llegue al servidor:

   ```bash
   mkdir -p certs
   openssl s_client -connect 181.225.12.100:443 </dev/null 2>/dev/null | openssl x509 > certs/cnmaestro.pem
   openssl x509 -in certs/cnmaestro.pem -noout -subject -enddate -fingerprint -sha256   # revisar que sea el esperado
   ```

   `certs/` está fuera de git. Si el servidor renueva su certificado hay que repetir este paso y reiniciar el backend.

2. **Variables de entorno.** `cp .env.example .env` y completar los valores. Nombres: `MONGO_ROOT_USER`, `MONGO_ROOT_PASSWORD`, `MONGO_DATABASE`, `MONGO_APP_USER`, `MONGO_APP_PASSWORD`, `CNMAESTRO_HOST`, `CNMAESTRO_USER`, `CNMAESTRO_PASS`, `CNMAESTRO_CERT_PATH`, `BACKEND_PORT`, `FRONTEND_PORT`, `GRABAR_RONDAS` (dejarlo en `/rondas`: de ahí salen las rondas que usa el armador para la historia por cliente). Si existe, conviene una cuenta de solo lectura de cnMaestro. `MONGO_APP_USER` y `MONGO_APP_PASSWORD` deben ser solo letras y números (por ejemplo `openssl rand -hex 24`): el valor va literal a `createUser` y decodificado como URL en `MONGO_URI`, y con otros caracteres las dos lecturas no coinciden; `01-usuario.js` falla con un mensaje claro si no se cumple. El usuario `MONGO_APP_USER` (permiso `readWrite` solo sobre su base) lo crea `backend/mongo-init/01-usuario.js` **únicamente al crear el volumen vacío**: cambiar esas variables después no cambia el usuario ya creado.

3. **Usuarios.** La web exige entrar. Los usuarios están en Mongo, así que el primero se crea después de levantar el stack (paso 4), con el script, desde una terminal (`-it`; el script se niega a correr sin terminal para no mostrar la clave):

   ```bash
   docker compose exec -it backend node scripts/crear-usuario.js hernan admin "Hernán"   # <usuario> <admin|operador> "<Nombre>"; pide la clave dos veces (mínimo 10 caracteres)
   ```

   Usuario: 3 a 32 caracteres entre minúsculas, números, punto, guion y guion bajo. Si el usuario ya existe, el script le resetea la clave. Después el administrador crea y desactiva a los demás desde `/ajustes/usuarios`, y cada uno cambia su clave en `/cuenta`.

4. **Levantar el stack:**

   ```bash
   docker compose up -d --build
   docker compose ps          # los tres deben quedar "healthy"
   docker compose logs -f backend
   ```

   La web queda en `http://<ip-de-la-vm>:${FRONTEND_PORT}` (por defecto 8081, publicado en `0.0.0.0` para que IPv4 e IPv6 dependan de la regla de `DOCKER-USER` y no de ufw). Mongo no publica ningún puerto y el backend solo publica `127.0.0.1:${BACKEND_PORT}`.

5. **Limitar quién llega al puerto de la web.** Docker publica el puerto sin pasar por el firewall del sistema, por eso se limita en la cadena `DOCKER-USER`. El script lo hace y no se ejecuta solo: necesita el rango de la red de gestión.

   ```bash
   sudo scripts/acceso-docker-user.sh <rango-CIDR>              # ejemplo: 10.10.128.0/24
   sudo scripts/acceso-docker-user.sh --persistir <rango-CIDR>  # que se vuelva a aplicar en cada arranque (servicio de systemd)
   sudo scripts/acceso-docker-user.sh --estado                  # ver las reglas
   sudo scripts/acceso-docker-user.sh --quitar                  # deshacer
   ```

   Es idempotente, valida el rango antes de tocar nada y acepta `--puerto N` si no se usa el 8081 (el predeterminado). Las reglas solo alcanzan conexiones nuevas que llegaron por el puerto publicado (`--ctstate DNAT`). Después de aplicarlo hay que comprobar desde un equipo dentro del rango y desde uno fuera: **probar con `curl` desde la propia VM no prueba el firewall**, porque ese tráfico no pasa por `DOCKER-USER`.

   Si se instaló el servicio con `--persistir`, `--quitar` solo deshace las reglas actuales y **vuelven en el próximo arranque**. Para desinstalarlo: `sudo systemctl disable --now maestrohub-acceso-8081.service && sudo rm /etc/systemd/system/maestrohub-acceso-8081.service && sudo systemctl daemon-reload && sudo scripts/acceso-docker-user.sh --quitar`. Repetir `--persistir` con otro rango reemplaza al anterior.

6. **Comprobar:**

   ```bash
   curl -s http://127.0.0.1:${BACKEND_PORT:-3000}/api/salud                                 # última ronda, huecos, AP conocidos
   curl -s -o /dev/null -w '%{http_code}\n' http://<ip>:8081/api                         # 200 (healthcheck)
   curl -s -o /dev/null -w '%{http_code}\n' http://<ip>:8081/api/ahora                    # 401 sin sesión
   ```

### Migrar la VM actual

El `.env` que hoy tiene la VM es de la etapa anterior y **no sirve tal cual** para este compose: `BACKEND_PORT` puede tener el formato `127.0.0.1:3000` (el compose ya antepone `127.0.0.1:`, así que debe ser solo `3000`, y de lo contrario `docker compose config` falla) y faltan `MONGO_APP_USER`, `MONGO_APP_PASSWORD` y `CNMAESTRO_HOST`. **No copiar `.env.example` encima**: se perderían `MONGO_ROOT_*` y `CNMAESTRO_*` reales. Pasos, con el stack viejo todavía corriendo:

```bash
cp -p .env .env.respaldo                      # copia de seguridad; contiene claves, no subir a git
${EDITOR:-nano} .env                          # 1) BACKEND_PORT=3000 (solo el número)
                                              # 2) FRONTEND_PORT=8081
                                              # 3) agregar CNMAESTRO_HOST=181.225.12.100 y CNMAESTRO_CERT_PATH=certs/cnmaestro.pem
[ -z "$(tail -c1 .env)" ] || echo >> .env     # si la última línea no termina en salto, se agrega uno: si no, se pegaría
echo "MONGO_APP_USER=app$(openssl rand -hex 4)" >> .env      # solo letras y números
echo "MONGO_APP_PASSWORD=$(openssl rand -hex 24)" >> .env
cut -d= -f1 .env                              # solo nombres: deben estar todos los de .env.example
docker compose config -q && echo "compose OK" # comprobación previa; cualquier error aparece aquí, antes de tocar nada
```

Después seguir los pasos 1, 4, 3 y 5 del Despliegue (certificado, levantar, primer usuario, regla de acceso). El stack nuevo usa el volumen nuevo `mongo_epmp` (vacío, por eso se crea el usuario de la aplicación) y no migra datos: el volumen viejo `maestrohub_mongo_data` no se toca ni se monta.

### Seguridad en pocas líneas

- Todo `/api` pide sesión, salvo `GET /api` (healthcheck), `GET /api/salud` y `POST /api/sesion` (entrar). La cookie `vigia_sesion` es `HttpOnly; SameSite=Strict`, con un token aleatorio del que en la base solo queda el hash; vence a las 12 h fijas.
- Toda escritura (cualquier método que no sea `GET` o `HEAD`) tiene que traer un `Origin` que coincida con el `Host`, o `Sec-Fetch-Site: same-origin`; si no, 403 `origen`. Un script o `curl` que escriba en `/api` debe mandar ese `Origin` (por ejemplo `-H 'Origin: http://<ip>:8081'` contra ese mismo host y puerto) y la cookie. El handshake de Socket.IO exige lo mismo.
- Nginx no autentica: reenvía y vacía `X-Remote-User`, que el backend ya no usa. Registra quién actuó (usuario de la sesión) al reconocer, cerrar, clasificar y cambiar ajustes.
- Sin `Secure` en la cookie mientras producción sea HTTP. Otros servicios en el mismo host (otro puerto) comparten sitio: el chequeo de `Origin` lo cubre para escrituras, pero aislar del todo las cookies pide un hostname propio o TLS con prefijo `__Host-`.
- Pendiente de decisión: limitar el puerto 8081 por rango de red (paso 5, `scripts/acceso-docker-user.sh`).
- Contenedores con `no-new-privileges` y `cap_drop: ALL` (Mongo conserva solo las capacidades que necesita su entrypoint). Nginx sin root (`nginx-unprivileged`, escucha en 8080 dentro del contenedor) y backend y frontend con el sistema de archivos de solo lectura. No hay `cors()` abierto: el navegador usa un solo origen.
- Imágenes con versión fija: `node:22.23.4-alpine`, `nginxinc/nginx-unprivileged:1.30.6-alpine` y `mongo:4.4`. Dependencias npm con versión exacta y `npm ci` en las imágenes. Al reconstruir conviene correr `npm audit --omit=dev` en `backend` y en `frontend`.

### Rondas crudas (24 h rodantes)

Con `GRABAR_RONDAS=/rondas` en `.env` (valor de `.env.example`), el colector guarda cada ronda cruda en gzip en el volumen `rondas_epmp` (`ronda-<ts>.json.gz`). Para copiarlas: `docker cp maestrohub-backend:/rondas ./rondas`. Sirven para armar pruebas con datos reales (`backend/scripts/anonimizar-grabacion.js`). Si no estuviera definida el backend no graba, avisa en el log al arrancar y las alarmas quedan sin historia por cliente; en compose el valor por defecto es `/rondas`.

La grabación no se apaga: conserva solo las últimas 24 h de rondas (retención rodante en `/rondas`, sin tope de grabación; una pasada de limpieza como mucho por minuto). Una ronda pesa unos 0,6 MB, unos 1,6 GB por día.

### Aviso en Discord cuando un AP queda en 0 clientes

Si un AP **en línea** que tenía clientes pasa 2 minutos en 0, Vigía publica un mensaje en Discord y aclara si los perdió de a poco o de golpe (más del 70 % en 2 minutos). No avisa:

- si se perdió el contacto con el AP, ni por el 0 que queda después hasta que los clientes vuelven;
- si el AP no llegó a tener 3 clientes en las últimas 6 horas;
- si cayó de golpe junto con casi todo su nodo: al menos el 80 % de los AP, contándolo a él, por ejemplo 5 de 6 (cada uno perdió al menos la mitad de sus clientes con 5 minutos de diferencia como máximo): es un posible corte de luz y queda solo en el log. Si el nodo no tiene otro AP con clientes no hay con qué comparar, y avisa;
- por los AP de la lista negra ni por los que nunca tuvieron clientes.

Los que caen casi juntos van en un solo mensaje (3 minutos entre uno y otro). Un AP que va y viene no se repite hasta que pase 10 minutos con clientes. Si el envío falla, reintenta y lo deja en el log.

Se configura en `.env` con `DISCORD_WEBHOOK_URL` (en Discord: canal > Editar canal > Integraciones > Webhooks; es secreta) y `AVISOS_URL` (dirección de Vigía para los enlaces). Sin la primera queda apagado. Después de `docker compose up -d backend`, probarlo con `docker compose exec backend node scripts/probar-discord.js`.

### Copia de la base

`scripts/copia-mongo.sh` guarda la base en `~/respaldos/maestrohub` sin detener Vigía. Los domingos copia todo; los demás días deja afuera las mediciones por AP, que vencen a los 90 días. Conserva las últimas 7 diarias y 4 completas, y borra las que sobran recién cuando la nueva quedó verificada. Trae los usuarios con su contraseña cifrada: la carpeta es solo para su dueño. **Está en el mismo disco que la base**: no cubre una falla del disco. El `.env` y `certs/` no van en la copia.

```bash
scripts/copia-mongo.sh --estado          # última copia; sale con 1 si falló o tiene más de 26 h
scripts/copia-mongo.sh --prueba          # copia sin borrar nada (con «completa» al final, la base entera)
scripts/copia-mongo.sh --ver-rotacion    # qué copias sobran hoy
```

Se programa en el cron del usuario del despliegue (`crontab -e`):

```
10 4 * * * $HOME/MaestroHub/scripts/copia-mongo.sh >> $HOME/respaldos/copia-maestrohub.log 2>&1
```

El resultado queda en `estado-copias/estado.json`, la única carpeta de esto que ve el backend, de solo lectura (`GET /api/copias`, solo administradores): Vigía lo muestra en Ajustes y avisa con una franja si falló o está atrasada.

Para revisar una copia, restaurarla en una base aparte y sin red, nunca sobre la que está en uso:

```bash
docker run -d --name prueba-copia --network none --memory 2g mongo:4.4 --wiredTigerCacheSizeGB 1 --setParameter ttlMonitorEnabled=false
docker exec -i prueba-copia mongorestore --gzip --archive < ~/respaldos/maestrohub/<archivo>.archive.gz
```

## Desarrollo

```bash
docker compose -f docker-compose.yml -f docker-compose.dev.yml up
```

Backend con `node --watch` y Vite con recarga en caliente; sin Nginx (el login lo exige el backend igual: crear un usuario con `crear-usuario.js`). Todo puerto queda en `127.0.0.1`: web en `http://127.0.0.1:5173`, API en `http://127.0.0.1:3000/api` y Mongo en `127.0.0.1:27017`.

Sin Docker: `cd backend && npm ci && npm run dev` (necesita `MONGO_URI` y las variables de cnMaestro; sin `HOST` escucha solo en `127.0.0.1`) y `cd frontend && npm ci && npm run dev` (Vite en `:5173`, con proxy a `/api` y `/socket.io`).

## Pruebas

Backend, con un Mongo 4.4 temporal (`127.0.0.1:27118`, datos en memoria) que solo toca el contenedor `maestrohub-mongo-prueba`:

```bash
cd backend
bash tests/mongo-prueba.sh up
node --test --test-concurrency=1
bash tests/mongo-prueba.sh down
```

Sin ese Mongo, las pruebas que lo necesitan **fallan** a propósito. Con `SIN_MONGO=1 node --test --test-concurrency=1` se saltean de forma explícita (con aviso) y corren solo las demás. Se puede apuntar a otro Mongo con `MONGO_URI_PRUEBA`.

Frontend:

```bash
cd frontend
npm test && npm run lint && npm run build
```

## API

Todo bajo `/api` y con sesión, salvo `GET /api`, `GET /salud` y `POST /sesion`. Las escrituras exigen `Origin` igual a `Host`. Los tiempos son milisegundos epoch.

| Método | Ruta | Descripción |
|---|---|---|
| `GET` | `/api` | Chequeo de Docker (`{"status":"ok"}`) |
| `GET` | `/salud` | Última ronda, última exitosa, error, rondas y huecos de hoy, AP conocidos y en línea |
| `POST` | `/sesion` | Entrar (`usuario`, `clave`); fija la cookie. Sin sesión; con freno de intentos |
| `GET` | `/sesion` | Quién soy (usuario, nombre, rol) |
| `DELETE` | `/sesion` | Salir |
| `PUT` | `/sesion/clave` | Cambiar la propia clave |
| `GET` `POST` `PUT` | `/usuarios`, `/usuarios/:usuario` | Listar, crear y editar (rol, activo, clave) usuarios (solo admin) |
| `GET` | `/ahora` | Salud, resumen, alarmas y grilla de la última hora (se recalcula una vez por ronda) |
| `GET` | `/aps` | Identidades de AP |
| `GET` | `/ap/:mac?desde=&hasta=` | Clientes, métricas y eventos de un AP (24 h por defecto, máximo 30 días, series reducidas a 1.000 puntos) |
| `GET` | `/eventos?desde=&hasta=&torre=&clase=&estado=&mac=&incidenteId=&page=&limit=` | Eventos paginados (`limit` por defecto 50, máximo 200) |
| `GET` | `/eventos.csv` | Mismos filtros, en CSV |
| `GET` | `/eventos/:id`, `/incidentes/:id` | Detalle con evidencia |
| `GET` | `/alarmas?desde=&hasta=&red=&torre=&mac=&clase=&causa=&estado=&pagina=` | Alarmas guardadas paginadas (50 por página) |
| `GET` | `/alarmas/:id` | Alarma guardada con la historia del AP y de sus clientes |
| `PUT` | `/alarmas/:id/clasificacion` | Causa y nota (500 caracteres como máximo) |
| `POST` | `/eventos/:id/reconocer`, `/eventos/:id/cerrar`, `/incidentes/:id/reconocer` | Acciones del operador (reconocer lleva causa y nota) |
| `GET` | `/config` | Umbrales, modelos con umbrales propios, lista negra (`excluidos`, con `nombresExcluidos` de solo lectura) e historial |
| `PUT` | `/config` | Guarda los ajustes con validación estricta (solo admin) |
| `GET` | `/reportes/coincidencias?desde=&hasta=&torre=` | Reporte de coincidencias (30 días por defecto, máximo 90; caché de 10 minutos; un solo cálculo a la vez, si hay otro responde 503) |
| `GET` | `/reportes/coincidencias.csv` | Lo mismo en CSV (UTF-8 con BOM) |

Socket.IO emite `ronda` y `alarma`. No manda el estado al conectar: la interfaz lo pide por REST.

## Documentación

- `docs/superpowers/specs/2026-11-12-vigia-epmp-design.md`: diseño del rediseño Vigía ePMP (login, alarmas guardadas, comparar).
- `docs/superpowers/specs/2026-11-05-epmp-perdida-clientes-design.md`: diseño de esta versión.
- `docs/superpowers/plans/2026-11-05-epmp-perdida-clientes.md`: plan de implementación.
- `docs/MEJORAS_IMPLEMENTADAS_2026-09-02.md` y `docs/REVISION_CODIGO_2026-09-02.md`: historia de la versión anterior (multiservidor). No describen el código actual.
