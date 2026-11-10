<p align="center">
  <img src="frontend/public/maestrohub.png" alt="MaestroHub" width="180" />
</p>

<h1 align="center">MaestroHub</h1>

<p align="center">
  Detecta cuándo empieza una pérdida de clientes en los AP ePMP y muestra qué tenía de distinto ese AP en ese momento.
</p>

---

## Qué hace

MaestroHub lee del cnMaestro `181.225.12.100` (solo equipos ePMP) cada 30 segundos, guarda las muestras en MongoDB y compara cada muestra nueva con las anteriores del mismo AP. Cuando los clientes de un AP caen, abre un **evento** con la evidencia congelada de ese momento. Si varios AP de una torre caen a la vez, los agrupa en un **incidente** de torre, y si cae una parte grande de la red, en un incidente de red. Todo se ve en una web que se actualiza por Socket.IO.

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
| `/` (Ahora) | Frescura de los datos, resumen, alarmas abiertas agrupadas por incidente y grilla de AP de la última hora |
| `/eventos/:id`, `/incidentes/:id` | Línea de tiempo, AP y clientes afectados, tabla de evidencia con la antigüedad de cada dato |
| `/ap/:mac` | Clientes y métricas del AP con los eventos marcados (24 h por defecto, máximo 30 días) |
| `/reportes` | Reporte de coincidencias y descarga en CSV |
| `/ajustes` | Umbrales, modelos con umbrales propios y equipos excluidos, con historial de cambios |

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
    API --> Nginx["Nginx (login para escribir)"]
    Sock --> Nginx
    Nginx --> Web["Interfaz React"]
```

Backend (`backend/src`, Node 22, ESM):

| Carpeta | Contenido |
|---|---|
| `colector/` | `colector.js` (ronda cada 30 s), `clienteCnMaestro.js` (login y consulta, certificado fijado por huella), `normalizar.js`, `anilloSm.js`, `campos.js` |
| `comparador/` | Funciones puras: `detector.js` (máquina de estados por AP), `agrupador.js` (incidentes), `evidencia.js`, `salud.js` (ceguera o duda de cnMaestro), `estadistica.js` |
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
| `aps`, `config`, estado del motor | sin vencimiento |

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

2. **Variables de entorno.** `cp .env.example .env` y completar los valores. Nombres: `MONGO_ROOT_USER`, `MONGO_ROOT_PASSWORD`, `MONGO_DATABASE`, `MONGO_APP_USER`, `MONGO_APP_PASSWORD`, `CNMAESTRO_HOST`, `CNMAESTRO_USER`, `CNMAESTRO_PASS`, `CNMAESTRO_CERT_PATH`, `BACKEND_PORT`, `FRONTEND_PORT`, `GRABAR_RONDAS`. Si existe, conviene una cuenta de solo lectura de cnMaestro. `MONGO_APP_USER` y `MONGO_APP_PASSWORD` deben ser solo letras y números (por ejemplo `openssl rand -hex 24`): el valor va literal a `createUser` y decodificado como URL en `MONGO_URI`, y con otros caracteres las dos lecturas no coinciden; `01-usuario.js` falla con un mensaje claro si no se cumple. El usuario `MONGO_APP_USER` (permiso `readWrite` solo sobre su base) lo crea `backend/mongo-init/01-usuario.js` **únicamente al crear el volumen vacío**: cambiar esas variables después no cambia el usuario ya creado.

3. **Usuarios que pueden escribir.** Modificar ajustes y reconocer o cerrar alarmas exige login. Nginx lee `./secretos/.htpasswd`. Se monta el directorio `./secretos` (ignorado por git) como solo lectura en `/etc/nginx/secretos`, y no el archivo suelto: un archivo montado individualmente sigue apuntando al inode viejo cuando se lo reemplaza con `mv` o con un editor, y quitar a una persona no tendría efecto.

   ```bash
   mkdir -p secretos
   openssl passwd -apr1 | sed 's/^/hernan:/' >> secretos/.htpasswd   # pide la clave dos veces; repetir por cada persona cambiando el nombre
   chmod 644 secretos/.htpasswd
   ```

   `frontend/.htpasswd.example` explica el formato. El nombre de usuario queda en el historial de ajustes. **Si la carpeta `secretos/` no existe**, `docker compose up` falla con un error de montaje, a propósito, para no arrancar sin login. Si el archivo falta, está vacío o Nginx no puede leerlo, la web se ve igual y las escrituras responden 401 o 403. Para agregar o quitar personas se edita el archivo (para quitar, mejor escribir uno nuevo y reemplazarlo con `mv`): Nginx lo relee solo, sin reiniciar. Probado: tras reemplazar el archivo con `mv`, el usuario quitado recibe 401 en el siguiente pedido.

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
   curl -s -o /dev/null -w '%{http_code}\n' -X PUT http://<ip>:8081/api/config            # 401 sin usuario
   curl -s -o /dev/null -w '%{http_code}\n' http://<ip>:8081/api/ahora                    # 200 sin usuario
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

Después seguir los pasos 1, 3, 4 y 5 del Despliegue (certificado, `secretos/`, levantar, regla de acceso). El stack nuevo usa el volumen nuevo `mongo_epmp` (vacío, por eso se crea el usuario de la aplicación) y no migra datos: el volumen viejo `maestrohub_mongo_data` no se toca ni se monta.

### Seguridad en pocas líneas

- Escrituras (cualquier método que no sea `GET` o `HEAD` bajo `/api/`: `PUT`, `POST`, etc.): login básico en Nginx. Nginx fija `X-Remote-User` con el usuario autenticado y pisa lo que mande el cliente (en `GET` y `HEAD` va vacío aunque el cliente mande `Authorization`); sin login el pedido de escritura no llega al backend. `Authorization` no se reenvía.
- El backend confía en `X-Remote-User`, por lo que solo debe ser alcanzable por Nginx y por `127.0.0.1` de la VM. Límites conocidos: una shell del usuario `ngn` en la VM puede leer `.env` (con las claves), llamar al backend directo en `127.0.0.1:${BACKEND_PORT}` y falsificar el autor del historial de ajustes; y los `POST` (reconocer, cerrar) no registran quién actuó, solo el `PUT` de ajustes guarda el usuario.
- `/socket.io/` no pide login: solo publica datos de lectura.
- Contenedores con `no-new-privileges` y `cap_drop: ALL` (Mongo conserva solo las capacidades que necesita su entrypoint). Nginx sin root (`nginx-unprivileged`, escucha en 8080 dentro del contenedor) y backend y frontend con el sistema de archivos de solo lectura. No hay `cors()` abierto: el navegador usa un solo origen.
- Imágenes con versión fija: `node:22.23.4-alpine`, `nginxinc/nginx-unprivileged:1.30.6-alpine` y `mongo:4.4`. Dependencias npm con versión exacta y `npm ci` en las imágenes. Al reconstruir conviene correr `npm audit --omit=dev` en `backend` y en `frontend`.

### Grabar las rondas crudas (opcional)

Con `GRABAR_RONDAS=/rondas` en `.env`, el colector guarda cada ronda cruda en gzip en el volumen `rondas_epmp` (`ronda-<ts>.json.gz`). Para copiarlas: `docker cp maestrohub-backend:/rondas ./rondas`. Sirven para armar pruebas con datos reales (`backend/scripts/anonimizar-grabacion.js`). Vacío significa que no graba.

La grabación se detiene sola a las 48 h desde la primera ronda grabada o al llegar a 3 GB en el directorio, lo que ocurra primero, y lo deja en el log del backend ("grabación de rondas detenida"). Cuenta lo que ya hay en el volumen, así que reiniciar el backend no la reanuda: para grabar otra vez hay que vaciar el volumen `rondas_epmp` (una ronda pesa unos 0,6 MB, unos 1,6 GB por día).

## Desarrollo

```bash
docker compose -f docker-compose.yml -f docker-compose.dev.yml up
```

Backend con `node --watch` y Vite con recarga en caliente; sin Nginx ni login. Todo puerto queda en `127.0.0.1`: web en `http://127.0.0.1:5173`, API en `http://127.0.0.1:3000/api` y Mongo en `127.0.0.1:27017`.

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

Todo bajo `/api`. Los tiempos son milisegundos epoch.

| Método | Ruta | Descripción |
|---|---|---|
| `GET` | `/api` | Chequeo de Docker (`{"status":"ok"}`) |
| `GET` | `/salud` | Última ronda, última exitosa, error, rondas y huecos de hoy, AP conocidos y en línea |
| `GET` | `/ahora` | Salud, resumen, alarmas y grilla de la última hora (se recalcula una vez por ronda) |
| `GET` | `/aps` | Identidades de AP |
| `GET` | `/ap/:mac?desde=&hasta=` | Clientes, métricas y eventos de un AP (24 h por defecto, máximo 30 días, series reducidas a 1.000 puntos) |
| `GET` | `/eventos?desde=&hasta=&torre=&clase=&estado=&mac=&incidenteId=&page=&limit=` | Eventos paginados (`limit` por defecto 50, máximo 200) |
| `GET` | `/eventos.csv` | Mismos filtros, en CSV |
| `GET` | `/eventos/:id`, `/incidentes/:id` | Detalle con evidencia |
| `POST` | `/eventos/:id/reconocer`, `/eventos/:id/cerrar`, `/incidentes/:id/reconocer` | Acciones del operador (con login) |
| `GET` | `/config` | Umbrales, modelos con umbrales propios, excluidos e historial |
| `PUT` | `/config` | Guarda los ajustes con validación estricta (con login) |
| `GET` | `/reportes/coincidencias?desde=&hasta=&torre=` | Reporte de coincidencias (30 días por defecto, máximo 90; caché de 10 minutos; un solo cálculo a la vez, si hay otro responde 503) |
| `GET` | `/reportes/coincidencias.csv` | Lo mismo en CSV (UTF-8 con BOM) |

Socket.IO emite `ronda` y `alarma`. No manda el estado al conectar: la interfaz lo pide por REST.

## Documentación

- `docs/superpowers/specs/2026-11-05-epmp-perdida-clientes-design.md`: diseño de esta versión.
- `docs/superpowers/plans/2026-11-05-epmp-perdida-clientes.md`: plan de implementación.
- `docs/MEJORAS_IMPLEMENTADAS_2026-09-02.md` y `docs/REVISION_CODIGO_2026-09-02.md`: historia de la versión anterior (multiservidor). No describen el código actual.
