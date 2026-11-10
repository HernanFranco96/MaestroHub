# MaestroHub ePMP: análisis de pérdida de clientes

Estado: diseño para aprobación de Hernán. Nada construido.

## 1. Intención

Los AP ePMP pierden clientes en sesión y hoy no se sabe por qué. MaestroHub deja de ser un monitor general de tres servidores y pasa a ser una herramienta para **detectar cuándo empieza una pérdida de clientes y explicar qué tenía de distinto ese AP en ese momento**.

Éxito significa que, ante una caída, un operador pueda responder en menos de un minuto:

1. ¿Cuándo empezó, con precisión de 30 segundos?
2. ¿A qué AP y clientes afectó? ¿Fue un AP, un nodo o toda la red?
3. ¿Qué valores estaban fuera de lo normal antes y después?
4. ¿Se repite el patrón en otros casos?

## 2. Alcance

**Objetivos**
- Tomar muestras solo del cnMaestro `181.225.12.100`, solo equipos ePMP, cada 30 segundos.
- Guardar las muestras y comparar cada muestra nueva con las anteriores del mismo AP.
- Generar alarmas de pérdida de clientes, con apertura y cierre.
- Generar reportes por evento y de coincidencias entre eventos.

**Fuera de alcance en esta versión**
- PMP450, servidores `.106` y `.107`, LTU y UISP. **Consecuencia: los PMP450 dejan de monitorearse en esta herramienta.**
- Leer el syslog de `ngn-app` o entrar por SSH a los AP. Queda como mejora futura, sujeta a autorización de Hernán.
- Reiniciar equipos o cambiar configuración: la herramienta solo lee.

**Sería un fracaso si**
- Muestra una causa como cierta cuando solo es una coincidencia.
- Presenta datos congelados como si fueran actuales.
- Una falla de cnMaestro o de la herramienta aparece como caída masiva de AP.
- Degrada a `ngn-app`, que comparte la VM.

## 3. Lo medido (2026-11-05)

Consulta `GET /0/cn-srv/stats/devices?mode=ap&all=true&limit=0&fields=...`, 30 rondas seguidas sin errores.

| Dato | Resultado |
|---|---|
| Equipos devueltos | 5.299: 324 AP ePMP, 4.604 SM ePMP, 371 de otros tipos. Los filtros de tipo se ignoran, hay que filtrar en la app |
| Lista completa de la medición | 1,54 MB por red (15,6 MB sin comprimir), 1,6 s |
| **Lista de análisis (sección 5.1)** | **0,57 MB por red (4,37 MB sin comprimir), 0,6 s, unos 1,6 GB/día** |
| Vínculo cliente-AP | `pmac` del SM = `mac` del AP |
| `sys.online` del SM y `online` del AP | Cambian casi en vivo, entre rondas de 30 s |
| CPU, throughput, utilización, retransmisiones y RF | Cada 300 s por equipo, en momentos distintos para cada uno |
| Cuando se pierde contacto con el AP | CPU, throughput y `sys.nosta` quedan **congelados** en el último valor |
| `sys.dnTime` del SM | Marca la caída con precisión de segundos |
| `sys.lastCls` | Casi siempre `DEV_PING_TIMEOUT`: da poca información de causa |

**Caso real captado:** 13 AP del nodo Yrigoyen (Cutral Co) en dos grupos que se alternaron, cambiando a offline en el mismo segundo (10:01:27, 10:05:57, 10:09:57). Al volver, `sys.nosta` bajó (43 a 15 en un AP) y `radio.dropCount` saltó (0 a 164).

### Consecuencias de diseño

1. **"Las últimas 10 muestras" no significa lo mismo para todos los valores.** Diez muestras de clientes online son 5 minutos; diez valores distintos de CPU son 50 minutos. Se usan dos ventanas (sección 6).
2. **cnMaestro no puede mostrar la CPU en el instante de la caída.** La herramienta muestra la evolución previa y la antigüedad exacta de cada dato.
3. **"Offline en cnMaestro" no prueba que se perdiera la sesión.** Puede haberse cortado solo el camino hasta cnMaestro. La herramienta debe distinguirlo (sección 6.3).

## 4. Arquitectura

Se conserva el stack actual (Node, Express, Mongoose, Socket.IO, React, Vite, Tailwind, recharts, MongoDB 4.4, Docker Compose). Es decisión de Claude: reutiliza lo existente y no agrega piezas nuevas de infraestructura.

```
cnMaestro .100
   │ cada 30 s, sin solaparse
   ▼
Colector ──► filtra ePMP ──► normaliza ──► detecta muestras nuevas
                                              │
                ┌─────────────────────────────┤
                ▼                             ▼
         Guarda muestras                 Comparador (función pura)
                                              │
                                              ▼
                               Eventos ──► Agrupador por nodo/red ──► Alarmas
                                              │
                                              ▼
                                   API REST + Socket.IO (cambios)
                                              │
                                              ▼
                                        Interfaz web
```

### Qué pasa con el código actual

| Elemento | Acción |
|---|---|
| `capturar_450.controller.js`, `procesador.aps.js`, `capturar_100.controller.js`, `procesador.100.aps.js` | Se eliminan; los reemplaza un único colector |
| `lib/analisis/cpu.js`, `clientes.js`, `monitor.service.js`, `event.repository.js` | Se reemplazan por el comparador. Esto elimina el bug de alarmas de CPU que no cierran |
| `cnmaestro.service.js` | Se conserva y se corrige: sesión renovada solo al expirar o ante 401/403, timeout que cubra el cuerpo, error si la respuesta no trae la lista de equipos |
| `socket.service.js` | Se reescribe: envía cambios, no el estado completo |
| `Dashboard`, `EventTable`, `MetricsChart`, `ApHistoryView` | Se reemplazan por las pantallas de la sección 8 |
| Colecciones actuales (`devices`, `metrics`, `events`, `configs`) | Sin migración. Se arranca con base nueva. **El borrado de la base actual requiere confirmación de Hernán en ese momento** |
| `docker-compose.override.yml` y parche `$first` | El override se versiona; el parche desaparece con la ruta |

## 5. Datos

### 5.1 Lista de campos

- **AP y SM:** `tid,nid,mac,pmac,eType,mode,loc,online,offline,totalDevices,lstUpd,model,sn`
- **Sistema:** `sys.online,sys.nosta,sys.cpus,sys.upTime,sys.dnTime,sys.rebCnt,sys.lastCls,sys.lastRbt`
- **Radio:** `radio.dlTPut,radio.ulTPut,radio.dlframeutil,radio.dlRetransPktsPer,radio.ulRetransPktsPer,radio.dropCount,radio.dlRSSI,radio.ulRSSI,radio.dlSNR,radio.ulSNR,radio.dlMCS,radio.ulMCS,radio.txPower,radio.rfFreq,radio.chWidth,radio.dfsSts,radio.txcap,radio.txqul`
- **GPS y alarmas:** `gps.numTracked,gps.syncState,alarms.critical,alarms.major`

**Identidad:** nombre, IP y firmware no vienen en esa lista (`name` y `sw_version` no existen en la respuesta). Se piden al arrancar, cada hora y al aparecer una MAC nueva, con `mac,eType,mode,tid,nid,model,sn,cfg.name,net.ip,mgmt.actSw` (unos 0,8 MB, unos 20 MB/día). Pedir los objetos enteros (`net`, `cfg`, `mgmt`) devuelve HTTP 500 en la API real: van con ruta punteada.

El constructor debe verificar cada campo contra una respuesta real al implementar. Una lista corta sin `eType` llegó a devolver 500. El significado de los campos sin documentar (`txcap`, `txqul`, `dropCount`) es una interpretación hasta validarlo: se muestran con su nombre original junto a la etiqueta.

### 5.2 Colecciones

| Colección | Contenido | Volumen estimado |
|---|---|---|
| `aps` | Identidad del AP por MAC: nombre, IP, modelo, firmware, torre (`tid`), red (`nid`) | 324 docs |
| `estado_ap` | Un documento por AP y hora, con una entrada cada 30 s: hora, clientes online/offline, `sys.nosta`, `sys.online`, antigüedad del dato | ~7.800 docs/día, ~30 MB/día |
| `metricas_ap` | Una muestra por cada `lstUpd` nuevo del AP, más mediana y extremos de sus SM (RSSI, SNR, MCS, retransmisión, capacidad) | ~93.000 docs/día, ~30 MB/día |
| `transiciones_sm` | Solo cambios de estado de un SM: hora, AP, motivo | Bajo; ~1.200 en 15 min durante un incidente |
| `eventos` | Evento detectado con su clasificación, evidencia congelada y estado | Bajo |
| `incidentes` | Agrupación de eventos del mismo nodo o de toda la red | Bajo |
| `muestras_recolector` | Una por ronda: duración, equipos, errores, huecos | 2.880 docs/día |
| `config` | Umbrales y exclusiones, con historial de quién cambió qué | Bajo |

**Métricas por SM no se guardan todas:** serían 1,3 M de documentos por día, unos 265 MB. El colector mantiene en memoria las últimas 10 de cada SM (unos 34 MB) y, cuando ocurre un evento, copia las de los clientes afectados dentro del evento. Tras un reinicio esa memoria tarda unos 50 minutos en reconstruirse; si hay un evento antes, se indica que el detalle es parcial.

Las cifras de volumen son cálculos, no mediciones. En total, unos 165 MB/día en disco. Se validan con `db.stats()` tras una semana.

### 5.3 Retención

Decisión de Claude, ajustable: 90 días para `estado_ap` y `metricas_ap`, 30 días para `muestras_recolector`, 1 año para `transiciones_sm`, eventos e incidentes. Se implementa con índice TTL sobre un campo fecha. Estimación a 90 días: unos 15 GB, dentro de los 98 GB libres.

### 5.4 Protección de la VM

- Límites de memoria y CPU en todos los contenedores, también en el backend.
- Sin `$lookup` por AP ni consultas sin límite: todas las rutas filtran por rango de tiempo y usan `maxTimeMS`.
- Ordenamientos siempre sobre índice, porque Mongo 4.4 falla al superar 100 MB en memoria.
- Backend sin bloquear: si una ronda supera 25 s, la siguiente se saltea y queda registrada como hueco.

## 6. Comparador

Funciones puras, sin acceso a base ni red, para poder probarlas con datos grabados.

### 6.1 Detección de pérdida de clientes

Por cada AP, en cada ronda de 30 s:

- **Referencia:** mediana de clientes online de las últimas 10 muestras válidas (5 minutos).
- **Caída brusca:** la muestra nueva queda por debajo de la referencia en al menos **30 %** y **5 clientes**.
- **Pérdida total:** de 5 o más clientes a 0.
- **Caída gradual:** en una ventana de 20 muestras (10 minutos), una baja sostenida de al menos 30 % y 5 clientes sin ningún salto brusco.
- **Inicio del evento:** la primera muestra que rompe la referencia, refinada con el `sys.dnTime` más temprano de sus SM si existe.
- **AP sin contacto:** si `sys.online` del AP es false en 2 muestras seguidas, se abre un evento **aunque no se cumplan los umbrales de clientes**. Evita que los 92 AP con menos de 5 clientes queden sin aviso.
- **Muestra válida:** solo con `sys.online` true y sin hueco de recolección. Las muestras sin contacto no alimentan la referencia.
- **Fin del evento:** clientes de vuelta al 90 % de la referencia previa durante 4 muestras seguidas. La referencia queda fija mientras dure el evento.
- **Sin recuperación:** si el AP sigue en línea y no recupera en 2 horas, el evento se cierra como "sin recuperación" y la referencia se recalcula. Así, clientes movidos o dados de baja no dejan una alarma abierta para siempre.
- **AP que no vuelve:** su evento sigue abierto, sin repetir avisos, en una sección "sin contacto prolongado", y un operador puede cerrarlo.
- **Sin referencia:** un AP con menos de 5 muestras válidas no genera eventos de clientes, solo de contacto. Se usan las disponibles, hasta 10.

Los umbrales son configurables, globales y por modelo. Son valores iniciales de Claude y deben ajustarse tras dos semanas de datos reales.

### 6.2 Comparación de valores

Al abrir un evento se congela esta evidencia:

- Últimas 10 muestras **distintas** de cada valor del AP (unos 50 minutos), y la primera muestra posterior a la recuperación.
- Referencia normal del AP: mediana y rango intercuartílico de la misma franja horaria en los 7 días anteriores. Si no hay datos suficientes, se indica.
- Cada valor marcado como normal o fuera de rango, con su **antigüedad respecto del inicio**.
- Cambios discretos: frecuencia, ancho de canal, potencia, firmware, sincronismo GPS, DFS y `rebCnt` (reinicios; `upTime` no se usa, ver 6.3).
- Estado de los SM afectados: lista, últimas 10 métricas, y cuánto tardó cada uno en volver.

### 6.3 Clasificación

| Tipo | Condición | Qué se puede afirmar |
|---|---|---|
| **Clientes caen con AP en línea** | `sys.online` del AP sigue en true | Pérdida en clientes, confirmada por cnMaestro |
| **AP sin contacto** | `sys.online` del AP pasa a false | "Pérdida aparente": puede ser AP, nodo o camino a cnMaestro |
| **AP sin contacto, pérdida confirmada** | Al volver, `sys.nosta` queda bajo o `dropCount` salta o `rebCnt` indica reinicio | Hubo pérdida real de clientes o reinicio |
| **Gradual** | Regla de 6.1 | Degradación sin corte brusco |

Reinicio: se usa `sys.rebCnt` y no `sys.upTime`. Decisión del arreglo final: en la grabación, `upTime` varía ±30 s sin que haya reinicio. Costo: un reinicio que no cambie `rebCnt` no confirma la pérdida.

Agrupación:

- **Nodo = torre (`tid`).** Verificado: 67 torres, 50 con 3 AP o más; Yrigoyen tiene exactamente los 13 AP afectados. `nid` es la ciudad o red (12 valores). El código actual los nombra al revés (`sitio`/`nodo`); el código nuevo usa `torre` y `red`. Los 10 AP sin `tid` no forman incidentes de nodo.
- **Incidente de nodo:** se abre con 3 o más AP de la misma torre con eventos que comienzan en una ventana de 60 s. Los eventos siguientes de esa torre se suman mientras siga abierto, y se cierra tras 15 minutos con todos sus AP recuperados. Un caso alternante como Yrigoyen da **un incidente**, con varios episodios en su línea de tiempo.
- **Incidente de red:** más del 25 % de los AP en una ventana de 60 s, y en más de una torre.
- **Duda sobre cnMaestro:** si el incidente de red llega con la lista completa y más del 50 % de los AP sin contacto en la misma ronda, se rotula "Posible falla de cnMaestro o de su enlace", sin alarmas por AP. No se ha observado este caso, así que el umbral es inicial.
- **cnMaestro sin datos:** si la consulta falla, no devuelve lista o la cantidad de equipos cae más de 50 %, no se abre ningún evento de AP; se muestra un aviso de ceguera y la ronda se marca como hueco. Un hueco nunca cuenta como caída.

## 7. Alarmas y reportes

**Alarmas**
- Se abren por evento o incidente, nunca una por cliente. Un incidente agrupa sus AP en una sola alarma.
- Estados: abierta, reconocida, cerrada. Se cierran solas al terminar el evento.
- Anti-repetición: si el mismo AP vuelve a caer antes de 30 minutos, se reabre el mismo evento como un episodio nuevo, con su propia evidencia y usando la referencia previa a la primera caída. La alarma muestra "3 veces en 20 min" y, si estaba reconocida o cerrada, vuelve a abierta y avisa una vez.
- En los reportes, cada incidente o evento cuenta como un caso, y sus episodios se muestran aparte.
- Las alarmas de CPU no existen como alarma aparte: la CPU es evidencia dentro del evento.
- En esta versión, los avisos se ven en la web y se publican por una interfaz interna, para agregar luego canales externos sin tocar el comparador. Canal externo: ver pregunta abierta.

**Reporte de evento**
Línea de tiempo, tabla de valores (antes, inicio, después, normal), clientes afectados y texto de "qué estaba fuera de lo normal". Exportable a CSV y con enlace directo.

**Reporte de coincidencias**
Para un rango de fechas:
- Eventos por nodo, modelo, firmware, frecuencia y hora del día.
- AP más afectados y su frecuencia de eventos.
- **Comparación con períodos normales:** cada condición muestra su frecuencia antes de los eventos frente a su frecuencia normal. Por ejemplo: "CPU sobre lo normal en el 60 % de los eventos y en el 55 % de los períodos sin evento: no distingue". Se muestra siempre la cantidad (n de total). Reglas:
  - **Caso:** un evento, o un incidente una sola vez. Su vector de condiciones es el de su primer evento (menor `inicioTs`, desempate por MAC), no la unión de sus AP. `episodios` suma todos los episodios.
  - **Condiciones:** las banderas de la evidencia al inicio. `cambio_X` se evalúa donde el AP tiene valor de X, y está activa si hubo cambio desde 30 minutos antes del inicio (igual en casos y controles). Quedan fuera de la tabla `clientesOnline_fuera` y `nosta_fuera` (circulares: el evento se define por esa caída) y `cambio_firmware`. El denominador de cada condición cuenta solo donde se evaluó.
  - **Períodos normales (control):** hasta 200 pares (AP, instante), repetibles por una semilla derivada de `desde|hasta|torre`. El AP sale de sortear un evento del rango (más eventos, más peso); el instante, de todo el rango, descartando el futuro. Sin evento del AP a ±1 h, contando también los iniciados antes del rango que lo tocan. Se evalúan con las mismas funciones que la evidencia. Se descartan pares sin métrica de menos de 30 minutos; solo cuentan los que tienen alguna bandera. Presupuesto de 20 s, lectura de eventos incluida, comprobado antes de cada lote; un par que falla se saltea. Se informa cuántos se usaron, descartaron y fallaron. Nota visible: "Períodos normales: momentos sin evento de los mismos AP con eventos en el rango; no incluye AP sin eventos."
  - **"Distingue"** exige las tres cosas: diferencia de al menos 20 puntos, al menos 10 casos y 50 controles evaluados, y prueba exacta de Fisher bilateral con p < 0,01 (se muestra `p`). Con menos casos o controles: "Pocos casos: no concluyente". Texto: "Aparece más (o menos) en los eventos que en períodos normales, con N casos. Puede ser azar; no explica por qué."
  - Un solo cálculo de reporte a la vez, con caché de 10 minutos por rango; otra consulta mientras tanto recibe 503.
  - Firmware: el del AP al abrir el evento, congelado en la evidencia; sin él, el rótulo dice "firmware actual del AP". Las tablas por modelo, firmware y frecuencia cuentan eventos, sin compararlos con cuántos AP hay de cada tipo (nota visible).
  - El CSV (UTF-8 con BOM) lleva filas de contexto: rango, aviso "Coincidencia no significa causa", períodos pedidos/usados/descartados/fallidos y si se truncó.
- Vocabulario: la interfaz dice "coincide", nunca "causa".

## 8. Interfaz

Dirección visual, decisión de Claude con apoyo de `ui-ux-pro-max`:

- **Estilo:** técnico, oscuro, denso y sobrio. Una sola variante de tema.
- **Colores:** fondo `#0F172A`, tarjeta `#1B2336`, borde `#475569`, texto `#F8FAFC`, secundario `#94A3B8`, normal `#22C55E`, crítico `#EF4444`, más un ámbar para atención y un gris azulado para "sin datos". Definidos como variables, no en cada componente.
- **Tipografía:** Inter para texto y números tabulares para las cifras. Se descartó la recomendación Cinzel/Josefin por ser de otro rubro. No se cargan fuentes externas si hay restricción de red.
- **Estado nunca solo por color:** siempre texto e ícono (Lucide, sin emojis). Contraste mínimo 4,5:1, teclado y foco visibles.
- **Movimiento:** mínimo, sin animaciones de entrada ni pulsos permanentes. Respeta `prefers-reduced-motion`.
- **Gráficos:** líneas con marcas de evento y texto alternativo en tabla. Más de 1.000 puntos se reducen en el servidor. La grilla de AP por tiempo imprime valores o símbolos además del color.

Pantallas, con URL propia cada una:

1. **Ahora (`/`):** barra de frescura real ("última muestra hace 12 s", en rojo si supera 90 s), resumen de AP y clientes, alarmas abiertas agrupadas por incidente y grilla de AP por tiempo (última hora, ordenada por gravedad, filtrable por nodo).
2. **Incidente o evento (`/eventos/:id`):** línea de tiempo, AP y clientes afectados, tabla comparativa y antigüedad de cada dato.
3. **AP (`/ap/:mac`):** gráfico de clientes con eventos marcados, gráficos sincronizados de CPU, throughput, utilización y retransmisión, rango por defecto 24 h, máximo 30 días.
4. **Reportes (`/reportes`):** coincidencias y descarga CSV.
5. **Ajustes (`/ajustes`):** umbrales y exclusiones con validación, historial de cambios y efecto explicado.

El navegador recibe por Socket.IO solo cambios; al reconectar pide el estado por REST. Todo dato con antigüedad mayor a la esperada se ve como "sin datos", nunca como vigente.

## 9. Seguridad

- **Red:** el 8081 se limita a la red de gestión por la cadena `DOCKER-USER`. Rango: ver pregunta abierta.
- **Escrituras:** `PUT` de ajustes y reconocimiento de alarmas requieren login básico en Nginx. Se elimina `VITE_API_KEY`.
- **Validación:** esquema estricto en cada escritura; un valor inválido nunca puede detener el colector.
- **cnMaestro:** cuenta de solo lectura si existe. Validar certificado con huella fijada del servidor en lugar de desactivar TLS en todo el proceso.
- **Otros:** Mongo con usuario propio limitado a su base. Dependencias actualizadas al reconstruir. Sin `cors()` abierto.

## 10. Pruebas y aceptación

- **Grabación real:** las 30 rondas medidas (`~/mh-medicion/rondas`) se conservan como datos de prueba. No incluyen `tid`, así que se les agrega una tabla MAC-torre seudonimizada que conserve los grupos. La primera caída ocurre en la ronda 7 y un grupo arranca sin contacto. Al reproducirlas, el comparador debe abrir **un** incidente en la torre Yrigoyen con sus 13 AP y varios episodios, clasificar como "AP sin contacto" y no alarmar por AP sin cambios. Los otros cortes de la grabación (hasta 16 AP sin contacto) se revisan a mano para definir el resultado esperado.
- **Grabación larga:** el colector de la etapa 1 graba 24 h con la lista final de campos antes de cerrar la etapa 2.
- **Pruebas unitarias:** caídas bruscas, graduales, totales, recuperación, sin recuperación, recaída, reinicio, huecos, cnMaestro sin datos, AP sin referencia, cambio de IP, AP nuevo.
- **Línea de base de `ngn-app`:** antes de la etapa 1 se miden 24 h de tiempo de respuesta HTTP, solo desde afuera de su base, más la memoria disponible de la VM. Es la referencia para comprobar que no empeora.
- **Ensayo:** 48 h de la versión nueva antes de darla por terminada. Reemplaza a la actual sin correr en paralelo, porque la VM tiene poca memoria, la actual se levantó hoy y sus PMP450 quedan fuera de alcance.

Se considera terminado cuando:
- El reporte de un caso real responde las cuatro preguntas de la sección 1.
- Una interrupción simulada de cnMaestro no genera eventos de AP y sí aviso de ceguera.
- `ngn-app` no empeora respecto a sus tiempos previos.
- La red mantiene menos de 2 GB/día de consumo con cnMaestro.

## 11. Orden de entrega

1. **Colector y almacenamiento:** captura y frescura visibles, sin alarmas.
2. **Comparador, eventos y alarmas**, validado con la grabación.
3. **Pantallas Ahora, Evento y AP.**
4. **Reportes y Ajustes.**
5. **Reemplazo de la versión actual**, tras el ensayo.

## 12. Decisiones de Claude a revisar

- Conservar el stack y Mongo 4.4 con ajustes para evitar sus límites.
- Umbrales iniciales de la sección 6, referencia de 7 días y agrupación por torre.
- Retención de la sección 5.3.
- Quitar CPU como alarma independiente y guardar métricas de SM solo por evento.
- Dirección visual de la sección 8.
- Un AP sin contacto siempre abre evento, aunque tenga pocos clientes.
- Cierre "sin recuperación" a las 2 horas y reglas de reapertura y conteo de incidentes.
- Rótulo de duda para posible falla de cnMaestro, con umbral aún no observado.
- Reemplazar la versión actual sin ensayo en paralelo.

## 13. Preguntas abiertas para Hernán

Hernán aprobó avanzar el 2026-11-05 sin responder estas dos. Se usan estos valores por defecto hasta que decida:

1. **Canal de avisos:** solo en la web en esta versión, con la interfaz interna lista para sumar uno externo.
2. **Acceso:** ¿qué computadoras o redes pueden abrir la herramienta? Sin esto, la regla de `DOCKER-USER` queda pendiente y no se cierra la etapa 5.

## 14. Caso confirmado

Hernán confirmó que Yrigoyen (2026-11-05) fue un **corte de luz**. La grabación queda como caso real etiquetado de falla de energía en una torre.
