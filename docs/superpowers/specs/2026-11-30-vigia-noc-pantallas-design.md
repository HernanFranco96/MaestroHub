# Vigía ePMP para el NOC: Reportes, APs, ficha de AP, Ajustes y Mi cuenta (bloque 4)

Fecha: 2026-11-30 · Estado: acordado con Hernán en la conversación.
Continúa `2026-11-30-vigia-noc-alarmas-design.md` (bloque 1: Ahora, Alarmas, avisos, tema oscuro, `alarmas_vista`).

## Intención

Las personas del **NOC** usan Vigía para detectar pérdida de clientes ePMP y, cuando un AP o una torre se cae seguido,
**arman un pedido a campo** para que lo revisen. Las pantallas que quedan tienen que servir a eso:

- **Reportes** hoy es estadística de coincidencias (prueba de Fisher), tarda ~15 s y no responde lo del día a día:
  «qué torres y AP se caen más, cuántos clientes afecta y por qué». Pasa a ser un ranking con acción de pedido.
- **APs** es una tabla plana cortada en 200, sin estado ni clientes ni alarmas; pasa a ser la vista operativa de la red.
- **Ficha de AP**, **Ajustes** y **Mi contraseña** necesitan ajustes chicos para ser coherentes con lo anterior.

## Objetivos

1. Reportes responde en ~1 s: resumen del período, ranking de torres y de AP, reparto por causa, tipo y hora.
2. «Armar pedido»: un texto listo para pegar en el pedido a campo, desde el ranking y desde la ficha de AP.
3. APs muestra estado actual, clientes y alarmas recientes de todos los AP, ordenable y filtrable.
4. Ajustes agrupado y con el texto de la detección lenta al día; «Mi cuenta» reúne contraseña, avisos y tema.

## No objetivos

- Integrar un sistema de tickets (el pedido se copia y se pega donde el NOC lo cargue).
- Cambiar la detección o las reglas de las alarmas.
- Rediseñar Comparar y Usuarios más allá de retoques de consistencia.

## Anti-objetivos

- Borrar el análisis estadístico actual: pasa a una pestaña «Análisis avanzado», igual que hoy.
- Consultas pesadas por pedido: nada que lea `alarmas` (pesada), `metricas_ap` o `estado_ap` completos; la VM comparte
  2 núcleos con Centinela.

## Restricciones

- Las del bloque 1 (stack, tokens de `tema.css` con claro/oscuro, español, Mongo 4.4, `limit` + `maxTimeMS`, lista
  negra fuera de todo, íconos lucide, nunca solo color).
- Fuentes de datos: `alarmas_vista` (una fila por alarma: torre, red, macs, aps[] con antes/ahora/min, gravedad, tipo,
  motivo, causa, clientesPerdidos, inicioTs, finTs, estado), `aps` (identidad: nombre, ip, modelo, firmware, torre, red),
  `estado_ap` de la hora en curso (estado actual por AP, como la grilla de Ahora: `leerEstadosGrilla`).
- `navigator.clipboard` solo existe en contexto seguro: Vigía va por HTTP, así que «Armar pedido» abre un cuadro con el
  texto seleccionado y botón «Copiar» que usa el portapapeles si existe y si no, `document.execCommand("copy")` sobre el
  texto seleccionado (y siempre queda el texto visible para copiar a mano).

## Diseño por pantalla

### Reportes

```
 Reportes                                   [Resumen] [Análisis avanzado]
 Período: [Hoy] [7 días] [30 días] [Personalizado ▾]      Red: [todas ▾]
 ┌ 134 alarmas · 2.913 clientes afectados · 41 torres · 62 sin clasificar ┐
 Torres que más se caen                     AP que más se caen
 1. Iglesia Adoración  12 alarmas · 4.100   1. AP118 Aguas     9 · 230   [Armar pedido]
    motivo típico: AP sin respuesta [Armar pedido]
 Causas (clasificadas)      Tipo de alarma           Por hora del día (0–23 h)
 Radio/AP 40 % ▇▇▇▇         Caída de clientes 60 %   ▁▂▃▇▅▂ ...
```

- Período por atajos y personalizado (máx. 90 días, como hoy). Red opcional.
- Resumen: cantidad de alarmas, clientes afectados (suma de `clientesPerdidos` conocidos), torres distintas, sin
  clasificar (`causa` null).
- Ranking de **torres**: alarmas cuya `torre` no es null, agrupadas por torre; columnas: alarmas, clientes afectados,
  AP distintos, motivo más frecuente, última alarma. Top 15, con «ver todas».
- Ranking de **AP**: cada AP de `aps[]` de cada alarma cuenta una vez por alarma; columnas: alarmas, clientes afectados
  (suma de `antes − (min ?? ahora)` del AP), motivo más frecuente, última. Top 15.
- Reparto por **causa** (clasificadas; «Sin clasificar» aparte), por **tipo** y por **hora del día** (hora local de
  `inicioTs`, America/Argentina/Buenos_Aires).
- Cada fila del ranking enlaza a Alarmas filtrada (`/alarmas?torre=…` o `?mac=…` con el período).
- La pestaña **Análisis avanzado** es la pantalla actual sin cambios.
- Fuente: `GET /api/reportes/resumen?desde&hasta[&red]` que agrega `alarmas_vista` con una aggregation acotada
  (`$match` por `inicioTs` y red, sin lista negra) — ~400 alarmas por mes: barato.

### Armar pedido

Un texto plano, por ejemplo:

```
Pedido de revisión — AP118-TPP-AGUAS (torre Aguas, red Esquel)
IP 10.26.128.118 · ePMP3000 (ROW/ETSI) · firmware 5.11.1 · MAC 00:04:56:27:0D:C1
Período: 23/11 – 30/11 · 9 alarmas · 230 clientes afectados en total
Motivo probable más frecuente: Interferencia o canal saturado (5 de 9)
Clasificación del NOC: Radio / AP (4), sin clasificar (5)
Últimas: 30/11 13:50 (41 → 25, Media) · 29/11 16:17 (34 → 13, Alta) · …(hasta 5)
Ver en Vigía: http://10.10.131.114:8081/alarmas?mac=00:04:56:27:0D:C1&desde=…
```

Para una torre: lo mismo con la lista de sus AP afectados (nombre, IP, cantidad de alarmas). Se arma en el frontend con
una función pura a partir de los datos del resumen + la identidad del AP (de `/api/aps`) + las últimas alarmas
(`/api/alarmas?agrupar=1&mac=…` o `&torre=…`). El enlace usa `location.origin`.

### APs

- Tabla: AP (nombre + MAC), **Estado** (En línea / Sin contacto / Con alarma activa / Sin datos, con texto e ícono),
  **Clientes** actuales, **Alarmas 7 d**, Torre, Red, Modelo, Firmware, IP.
- Orden por cualquier columna (por defecto: con alarma activa primero, después sin contacto, después nombre).
- Filtros: buscador (nombre, MAC, IP), red, torre, estado. Sin tope de 200: paginado de 100 en el cliente.
- Menú por fila: Ver ficha · Ver alarmas · Armar pedido.
- Fuente: `GET /api/aps` agrega por AP `estado` y `clientes` (última muestra de la hora en curso, como la grilla) y
  `alarmas7d` (conteo en `alarmas_vista` por `macs`, últimos 7 días, una aggregation) y `alarmaActiva` (alguna vista
  abierta/reconocida que lo contiene, sin las prolongadas). Mismo orden de respuesta que hoy (la ficha de Comparar y
  otros usos siguen funcionando: solo se agregan campos).

### Ficha de AP

- Cabecera con: estado, clientes, alarmas en 7 días, motivo más frecuente, última alarma, botón «Armar pedido».
- Las alarmas del período marcan las progresivas con su etiqueta (ya vienen con tipo en la vista).
- El resto igual.

### Ajustes

- Secciones con título: **Caídas bruscas** (caidaPct, caidaMin, ventana, minMuestras), **Pérdida progresiva**
  (ventanaGradual; texto: «Además de esta ventana corta, Vigía mira bloques de 5 min en ventanas de 1 a 6 h con los
  mismos porcentaje y mínimo»), **Recuperación** (recuperaPct, recuperaMuestras, sinRecuperacionMs, recaidaMs),
  **Sin contacto** (muestrasSinContacto, huecoReiniciaMs), **Torres y red** (incidenteTorreAps, incidenteCierreMs,
  redPct, dudaCnMaestroPct, cegueraCaidaPct), **Lista negra** (como hoy).
- Las secciones de uso raro (Sin contacto, Torres y red) plegadas por defecto.
- Mismas validaciones y guardado que hoy.

### Mi cuenta

- Ruta `/cuenta` igual; menú y título «Mi cuenta». Secciones: Contraseña, Avisos de alarmas, Tema (claro/oscuro/del
  sistema — el botón del menú sigue).

### Comparar y Usuarios

- Retoques: encabezados y botones con los mismos estilos que el resto (chips, botones primarios con `sobre-acento`,
  estados vacíos con texto de ayuda). Sin cambios de funcionamiento.

## API (cambios)

- `GET /api/reportes/resumen?desde&hasta[&red]` → `{ desde, hasta, totales: { alarmas, clientesAfectados, torres,
  sinClasificar }, torres: [{ torre, alarmas, clientesAfectados, aps, motivo, ultimaTs }], aps: [{ mac, nombre, torre,
  alarmas, clientesAfectados, motivo, ultimaTs }], causas: [{ causa, n }], tipos: [{ tipo, n }], horas: [24 números] }`.
  Rankings ordenados por alarmas y luego clientes afectados; topes de 100.
- `GET /api/aps` agrega `estado`, `clientes`, `alarmas7d`, `alarmaActiva` a cada AP.

## Pruebas

- Backend: agregación del resumen (fixture con torres, AP repetidos, lista negra, causas null, horas locales) y los
  campos nuevos de `/api/aps`.
- Frontend: funciones puras del texto del pedido (AP y torre), del orden/filtro de APs y de los atajos de período.
- Revisión en el navegador en claro y oscuro antes de desplegar.

## Decisiones tomadas por Claude (para revisar)

- Clientes afectados del ranking = suma de clientes perdidos conocidos (antes − mínimo en cerradas, antes − ahora en
  activas); las alarmas sin dato no suman.
- Un AP cuenta una vez por alarma aunque la alarma sea de torre.
- «Armar pedido» copia texto (no integra tickets) y funciona sin HTTPS con cuadro + botón Copiar.
- Paginado de APs en el cliente (310 AP: una sola respuesta alcanza).
- Secciones plegadas de Ajustes: Sin contacto y Torres y red.

## Respuestas a la revisión del constructor (decisiones de Claude)

- **Clientes afectados:** totales y ranking de torres = suma de `clientesPerdidos` de cada alarma (una vez por alarma);
  ranking de AP = suma por AP de `antes − (min ?? ahora)` tomado de `aps[]` (no se mezclan: cada ranking usa su campo).
- **Datos por AP:** `aps[]` de la vista trae `eventoId, mac, nombre, antes, ahora, min`; torre/red/IP/modelo del AP se
  unen en Node con `aps` (≈320 documentos, barato). Sin `$lookup`.
- **Motivo más frecuente:** `motivo.clave` (motivo probable); la clasificación (`causa`) va aparte. Empate: el de mayor
  precedencia en la tabla de motivos (sin_respuesta, reinicio, canal, dfs, gps, interferencia, firmware, sin_motivo).
- **Qué cuenta:** todas las alarmas del período por `inicioTs` (abiertas, reconocidas y cerradas) salvo las
  `prolongado: true` y las de AP en lista negra.
- **Período:** el cliente calcula `desde`/`hasta` en hora local (Buenos Aires) con el último día completo, como Reportes
  y Alarmas hoy; el servidor valida el máximo de 90 días. «Últimas» = por `inicioTs` descendente.
- **Enlaces a Alarmas:** Alarmas ya acepta `torre`, `mac`, `desde`, `hasta` en la URL (bloque 1).
- **Estado de un AP:** con alarma activa (vista abierta/reconocida no prolongada que lo contiene) > sin contacto (última
  muestra `enLinea: false`) > en línea > sin datos (sin muestra en la última hora). `alarmas7d`: una vez por alarma que
  lo contiene.
- **Pedido de torre:** lista hasta 20 AP (los de más alarmas) y dice «y N más». Sin restricción de rol (operadores
  también).

## Lo que queda al constructor

- Componentes y estructura de archivos; gráficos de barras simples (recharts o barras CSS).
- Formato exacto del texto del pedido dentro del ejemplo.
- Índices si hacen falta para la agregación (probablemente no: `inicioTs` ya tiene índice).
