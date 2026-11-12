# Vigía ePMP: rediseño, alarmas guardadas, comparativa y login

Estado: diseño para aprobación de Hernán. Nada construido.
Base: MaestroHub en `/home/ngn/MaestroHub`, rama local `epmp-analisis` (a1fda67), ver `docs/superpowers/specs/2026-11-05-epmp-perdida-clientes-design.md` y `CLAUDE.md`.

## 1. Intención

MaestroHub ya detecta cuándo un AP ePMP pierde clientes. Hernán quiere tres cosas más:

1. **Leer más rápido.** Las pantallas tienen mucho texto (por ejemplo, la del evento: párrafos, una tabla de 7 columnas, recuadros de identidad). Le gusta la información de la página del AP, pero la quiere mejor organizada, con gráficos más claros, y con un aspecto moderno y profesional.
2. **Comparar alarmas.** Cada pérdida de clientes debe quedar guardada con todos los valores del AP y de sus clientes, desde antes de la caída hasta después de la recuperación, para superponer las curvas de varias alarmas alineadas en el momento de la caída y buscar qué tienen en común.
3. **Cerrar la herramienta.** Nadie ve nada sin entrar, y cada persona entra con su usuario.

La app pasa a llamarse **Vigía ePMP** (en el menú, "Vigía").

### Éxito

- Ante una alarma, un operador entiende en segundos qué pasó: cuándo, a cuántos clientes, si el AP siguió vivo, qué cambió.
- Hernán puede elegir alarmas guardadas (por ejemplo, todas las clasificadas "radio / AP") y ver si algún valor se movía igual antes de caer.
- Cada reconocimiento y clasificación queda firmado por su usuario.

### Sería un fracaso si

- Se pierden las horas previas de una alarma porque nadie la reconoció a tiempo.
- La comparativa engaña: mezcla escalas (un AP de 5 clientes contra uno de 50) o presenta una coincidencia como causa (regla vigente: "coincide", nunca "causa").
- Guardar alarmas o grabar rondas degrada a `ngn-app` (comparte la VM: 2 vCPU, 3,8 GB, sin swap) o al colector.
- Se pierde información que hoy existe (los datos están, solo cambia cómo se muestran).

## 2. Alcance

**Objetivos**
- Rediseño visual y de estructura de todas las pantallas, con el estilo "B" elegido (sección 4).
- Cambio de nombre visible a Vigía ePMP.
- Alarmas guardadas automáticamente (sección 5) y pantalla de comparativa (sección 6).
- "Reconocer" con clasificación de causa y nota (sección 5.4).
- Login propio con usuarios y dos roles (sección 7).

**Fuera de alcance**
- Cambiar el detector, los umbrales o la agrupación en incidentes.
- Leer el syslog de `ngn-app`, entrar a los AP o actuar sobre ellos (la herramienta solo lee de cnMaestro).
- Recuperar contraseña por mail.
- Renombrar contenedores, volúmenes, base de Mongo o carpeta del repo (ver 9).

## 3. Datos que hay y su ritmo (medido)

| Dato | Fuente hoy | Ritmo real | Retención hoy |
|---|---|---|---|
| Clientes en línea / fuera de línea, nosta, AP en contacto | `estado_ap` | 30 s | 90 d |
| CPU, tráfico, uso de trama, retransmisión, dropCount, frecuencia, ancho, potencia, DFS, GPS, reinicios, alarmas | `metricas_ap` | 5 min (cnMaestro) | 90 d |
| Caída/vuelta de cada cliente, motivo, dnTime | `transiciones_sm` | 30 s | 1 año |
| Señal y radio de cada cliente (RSSI, SNR, MCS, retransmisión, txcap/txqul, throughput, upTime) | solo en las rondas crudas (`GRABAR_RONDAS`, gzip) y un anillo en memoria de 10 muestras | 5 min (cnMaestro); en línea cada 30 s | rondas: se apagan a las 48 h / 3 GB |
| Eventos | `eventos` | — | 1 año |

Las rondas crudas pesan ~0,57 MB comprimidas cada 30 s: ~1,6 GB por día.

## 4. Interfaz

### 4.1 Lenguaje visual (estilo B)

- Fondo claro (`#f8fafc`), tarjetas blancas con borde fino y radio 10 px, **menú lateral oscuro fijo** (`#0f172a`) con el logo y el nombre.
- Tipografía sans moderna para texto y monoespaciada con cifras tabulares para números, MAC e IP. Las fuentes se sirven desde el propio build (la CSP actual no permite orígenes externos).
- Un color por métrica, el mismo en todas las pantallas (clientes azul, CPU violeta, tráfico verde, uso de canal rosa, retransmisión ámbar, señal cian). La franja de una alarma se marca en rojo translúcido con línea punteada en el inicio.
- Estados como etiquetas redondeadas (rojo abierta, ámbar reconocida, verde recuperada, gris sin clasificar), con icono además del color.
- Menos texto: las explicaciones de ayuda pasan a un icono "i" con tooltip; los párrafos de "afirmación" y "fuera de lo normal" se reemplazan por etiquetas cortas.
- Se conservan las exigencias actuales: accesibilidad (contraste 4,5:1, foco visible, objetivos de 44 px en móvil, `aria`), gráficos sincronizados (`syncId`), marca de datos viejos, huecos como cortes de línea, "coincide" nunca "causa", nada presentado como vigente con frescura `sin_datos`.
- Maquetas de referencia (aprobadas como dirección): `ap-direcciones.html` opción B y `alarma-y-comparativa.html` (copiadas a `docs/superpowers/specs/maquetas/2026-11-12-vigia/`).

### 4.2 Estructura

Menú lateral: **Ahora · APs · Alarmas · Comparar · Reportes · Ajustes** (Ajustes y Usuarios solo para administrador), y abajo el usuario con "Salir". La barra de frescura queda arriba del contenido. En pantallas angostas el menú se pliega en un botón.

**Página del AP** (`/ap/:mac`)
- Cabecera de una línea: nombre, red, torre, modelo, frecuencia, IP, firmware; a la derecha una etiqueta de estado ("Sin clientes desde 10:05", "Normal · 5 clientes").
- Arriba a la derecha: rango (6 h, 24 h, 7 d, 10 d) y Actualizar.
- Gráfico grande de clientes en línea (y fuera de línea) con las alarmas como franjas.
- Debajo, cada métrica como una fila fina: nombre, gráfico, valor actual a la derecha (en rojo si está fuera de su rango normal): CPU, tráfico (bajada y subida), uso del canal, retransmisión, GPS. Al pasar el mouse, una línea vertical marca el mismo instante en todas.
- Al pie: lista compacta de alarmas del AP con enlace a cada una.

**Página de una alarma** (`/alarmas/:id`, reemplaza a `/eventos/:id`; la ruta vieja redirige)
- Migas: Alarmas › AP › fecha.
- Título ("Pérdida total de clientes · AP25-Batallon"), etiqueta de estado y duración, datos del AP en una línea, etiqueta de clasificación. Botones: **Reconocer** (sección 5.4), **Comparar** (abre la comparativa con esta alarma elegida), **CSV**.
- Cuatro cifras: clientes antes → mínimo, hora de inicio, duración, repeticiones en 30 días (AP y torre).
- **Línea de tiempo guardada** (sección 5): gráfico grande de clientes y filas finas de CPU, tráfico, uso de canal, retransmisión y SNR mediana de los clientes, de −6 h a +1 h, con la franja de la alarma.
- **Clientes afectados**: tabla corta (MAC, señal antes: RSSI y SNR, motivo en palabras, si volvió y a los cuántos, si volvió reiniciado). Al hacer clic en un cliente, sus curvas de señal en la ventana guardada.
- **Qué cambió**: etiquetas cortas a partir de la evidencia existente (valores fuera de su banda, cambios discretos, reinicio del AP, AP sin contacto), más las acciones conocidas en la ventana (por ejemplo, reinicio manual).
- Si el evento tiene varios episodios, un selector de episodio como hoy.
- Si la alarma pertenece a un incidente de torre o red, enlace al incidente.

**Comparar** (`/comparar?ids=…`)
- Lista de alarmas elegidas como leyenda (color, AP, fecha, clasificación), con quitar y "+ Agregar alarma" (buscador por AP, torre, fecha y clasificación).
- Grilla de gráficos, uno por parámetro, con las curvas superpuestas y el **minuto 0 en la caída**; eje de −6 h a +1 h después de la recuperación (la más larga manda).
- Selector "Valores reales" / "% de lo habitual" (lo habitual = mediana del propio AP en las 6 h previas). Clientes se muestra por defecto en %.
- Parámetros: clientes, retransmisión, SNR y RSSI medianos de los clientes, uso del canal, tráfico, CPU, dropCount; los discretos (frecuencia, potencia, GPS, reinicios) como marcas sobre la línea de tiempo de cada alarma.
- Límite: hasta 8 alarmas a la vez (legibilidad).

**Alarmas** (`/alarmas`): lista filtrable (fecha, red, torre, AP, clase, clasificación, estado) con casillas para mandar varias a Comparar.

**Ahora, Reportes, Incidente, Ajustes**: mismo contenido que hoy, con el estilo nuevo: cifras arriba en tarjetas, tablas compactas, ayudas en "i". La grilla de AP de Ahora conserva su lógica.

**Login** (`/entrar`): logo y nombre, usuario, contraseña, botón Entrar, mensaje claro de error. Sin "olvidé mi contraseña".

**Usuarios** (`/ajustes/usuarios`, solo administrador): crear, desactivar, resetear contraseña, cambiar rol. Cada usuario puede cambiar su propia contraseña.

## 5. Alarmas guardadas

### 5.1 Qué es

Una copia independiente y completa de lo que pasó alrededor de cada evento de pérdida de clientes, que no depende de las retenciones de las demás colecciones y **no vence**.

### 5.2 Cuándo y qué ventana

- Se crea **automáticamente al abrirse el evento** (no espera a que alguien lo reconozca).
- Ventana: **desde 6 h antes del inicio hasta 1 h después de la recuperación** (fin del evento). Si el evento cierra sin recuperación o sigue abierto, la ventana se corta a **24 h después del inicio**.
- Mientras la ventana está abierta, la copia se va completando; al pasar el final queda **cerrada** y no cambia más.
- AP excluidos (lista `excluidos` de Ajustes): sus eventos no se guardan.
- Un evento con varios episodios (recaídas) es una sola alarma guardada; la ventana va de 6 h antes del primer episodio a 1 h después de la recuperación final.

### 5.3 Qué guarda

- **AP**: identidad (nombre, IP, modelo, firmware, torre, red) congelada al inicio; series de clientes en línea, fuera de línea, nosta, AP en contacto y huecos cada 30 s; todas las métricas de `metricas_ap` (cada 5 min).
- **Cada cliente asociado al AP en la ventana** (por `pmac`): en línea/caído cada 30 s, transiciones con motivo y dnTime, y sus métricas de radio (RSSI y SNR de bajada y subida, MCS, retransmisión, txcap/txqul, throughput, upTime para saber si volvió reiniciado) cada vez que cambian.
- **Evento**: clase, episodios, evidencia, clasificación, nota, quién reconoció y cuándo, incidente.
- Tamaño estimado: 1–5 MB por alarma; con ~20 alarmas por día, ~100 MB por mes.

### 5.4 De dónde salen las horas previas de los clientes

Hoy la historia de cada cliente no se guarda. Para tener 6 h previas al crear la alarma:
- La grabación de rondas (`GRABAR_RONDAS`, carpeta `/rondas`) deja de apagarse a las 48 h y pasa a ser **continua y rodante: se conservan las últimas 24 h** (~1,6 GB; hay ~86 GB libres). Se borran los archivos más viejos en cada ronda.
- Al crearse o completarse una alarma, se leen de `/rondas` las rondas de la ventana y se extrae solo el AP y sus clientes.
- 24 h de margen alcanzan: la ventana previa es de 6 h y la copia se arma al abrirse el evento.
- Si las rondas no cubren la ventana (por ejemplo, justo después de desplegar), la alarma guarda lo que haya y lo dice ("datos de clientes desde HH:MM").

### 5.5 Reconocer y clasificar

- Un solo botón **Reconocer**. Abre un menú chico con **causa** (opcional: Corte de luz, Enlace / backhaul, Radio / AP, Reinicio manual, Clientes, Desconocida, Otra) y **nota** (opcional).
- Un clic sin elegir nada = "ya la vi" (pasa a reconocida, sale de pendientes como hoy).
- La causa y la nota se pueden cambiar después; cada cambio queda en un historial con usuario y hora.
- Reconocer un incidente reconoce sus eventos (como hoy) y puede aplicar la misma causa a todos.

## 6. Comparativa: cálculo

- Alineación: tiempo relativo = ts − inicio del evento (inicio refinado con dnTime, el que ve la interfaz).
- Modo "relativo a lo habitual" (decisión de Claude): lo habitual es la mediana del parámetro en las 6 h previas de esa alarma.
  - **Porcentaje** (valor / mediana × 100) solo para magnitudes positivas con mediana > 0: clientes, tráfico, uso del canal, CPU. Si la mediana es 0 o no hay, "sin referencia" y no se dibuja.
  - **Diferencia** (valor − mediana) para magnitudes en dB/dBm o en puntos porcentuales o conteos que normalmente valen ~0: RSSI y SNR (Δ dB), retransmisión (Δ puntos), dropCount (Δ). Así una mediana 0 no deja la curva vacía y un −60 → −70 dBm se lee como −10 dB.
  - El selector dice "Valores reales" / "Comparado con lo habitual" y cada gráfico muestra su unidad (%, Δ dB, Δ pts).
- Métricas de 5 min se dibujan como escalones o puntos unidos; no se interpolan valores que no existen.
- Se calcula en el navegador con los datos de cada alarma guardada (un pedido por alarma, cacheable porque una alarma cerrada no cambia).

## 7. Login y usuarios

- La app entera exige sesión: pantallas, API y Socket.IO. Sin sesión, la API responde 401 y la interfaz lleva a `/entrar`. `/api/salud` queda libre para el healthcheck de Docker.
- Usuarios propios de Vigía, en Mongo, con contraseña con hash fuerte (scrypt de `node:crypto`, sin dependencias nuevas). Separados de `ngn-app` y de cnMaestro.
- Roles: **administrador** (todo, más Ajustes y Usuarios) y **operador** (ver todo, reconocer y clasificar).
- Sesión en cookie `HttpOnly`, `SameSite=Strict`, con vencimiento fijo a las **12 h** de entrar (un turno); no se renueva con el uso (decisión de Claude: simple y sin tocar la sesión en cada pedido). Al vencer, la API responde 401, Socket.IO desconecta y la interfaz lleva a `/entrar` conservando la página a la que volver. Protección contra fuerza bruta: espera creciente tras intentos fallidos por usuario e IP.
- Toda acción de escritura queda con el usuario de la sesión (reemplaza `X-Remote-User`). Se quita el login básico de Nginx y `secretos/.htpasswd`.
- Primer administrador: `hernan`, creado por un comando del backend que se corre una vez en la VM; la contraseña la elige Hernán.
- Aunque haya login, sigue pendiente limitar el puerto 8081 por rango de red (`scripts/acceso-docker-user.sh`, a decisión de Hernán).

## 8. Restricciones

- Reglas de `CLAUDE.md` vigentes: solo lectura de cnMaestro con certificado fijado; un hueco nunca es caída; sin `$lookup` por AP ni consultas sin límite (`maxTimeMS`, orden sobre índice, Mongo 4.4 sin AVX); `comparador/` puro; no tocar `ngn-app`, `oxidized` ni `ngn-netops`; no borrar `maestrohub_mongo_data`.
- Armar una alarma (leer rondas gzip, filtrar, escribir) **no puede trabar el colector**: se hace fuera de la ronda, con concurrencia 1 y en lotes, y un fallo se reintenta sin afectar la ronda.
- Límites de memoria del backend (400 MB) y de Mongo (700 MB) se respetan; las series de una alarma se guardan compactas (arreglos por campo, no un documento por punto).
- Contenedores con sistema de archivos de solo lectura salvo `/tmp` y `/rondas`.
- Pruebas: las mismas exigencias que hoy (`node --test` con el Mongo de prueba; frontend `npm test && npm run lint && npm run build`).

## 9. Decisiones de Claude a revisar

1. Solo cambia el nombre visible (título, menú, login, `README`, `CLAUDE.md`). Contenedores, volúmenes, base de Mongo y carpeta quedan como `maestrohub` para no migrar datos ni romper el despliegue.
2. La ruta `/eventos/:id` pasa a `/alarmas/:id` con redirección; la API conserva `/api/eventos` y suma `/api/alarmas`.
3. Ventana máxima de 24 h para alarmas sin recuperación.
4. Causas de clasificación propuestas en 5.5 (se pueden ajustar).
5. Hasta 8 alarmas por comparativa.
6. Las alarmas guardadas no vencen; si algún día pesan demasiado, se decide una retención.
7. Fuentes servidas localmente (CSP sin orígenes externos).
8. **Relleno de alarmas existentes:** entra en el alcance. Un comando que se corre una vez arma alarmas para los eventos desde el 10/11 18:58 (inicio de la versión actual; son ~40) con lo que haya: `estado_ap`, `metricas_ap`, `transiciones_sm` y, si todavía cubren la ventana, las rondas. Cada alarma guarda qué partes están completas (por ejemplo "clientes: sin señal") y la interfaz lo indica; la comparativa las acepta y dibuja solo lo que tienen. El comando lee de a un evento, con `maxTimeMS`, sin `$lookup`. Nota: la grabación actual de rondas se apaga sola a las 48 h (~12/11 18:58); las rondas de este ensayo se conservan hasta el despliegue para que el relleno tenga señal de clientes.
9. **Índices de la colección de alarmas:** por id de evento (único), (mac, inicio), (torre, inicio), (clasificación, inicio) e (inicio). Sin TTL.
10. **Sesión:** vencimiento fijo a las 12 h, sin vencimiento por inactividad (ver 7).
11. **Comparado con lo habitual:** porcentaje o diferencia según el parámetro (ver 6).

## 10. Pendientes de Hernán fuera de este diseño

- Excluir AP152 y AP153 de Confluencia en Ajustes (`00:04:56:D7:1E:0F`, `00:04:56:D7:1E:DF`).
- Rango de acceso al 8081, huella del certificado de `.100`, merge de `epmp-analisis`.
