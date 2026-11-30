# Vigía ePMP para el NOC: Ahora y Alarmas (rediseño, bloque 1)

Fecha: 2026-11-30 · Estado: decisiones acordadas con Hernán en la conversación; documento revisado por un constructor
Maquetas de referencia: `docs/superpowers/maquetas/2026-11-30-ahora-layout.html` (se eligió la opción B) y
`docs/superpowers/maquetas/2026-11-30-alarmas-historial.html`.
En las maquetas, donde dice «probable corte de luz» vale lo de este documento («Torre sin contacto», no se oculta sola);
y el ejemplo de Iglesia Adoración con «0 de 9 AP responden» es ilustrativo (en el caso real 8 de 9 respondían).

## Intención

Vigía lo usa el **NOC** para detectar **en tiempo real la pérdida de clientes ePMP** (total o progresiva), encontrar el
motivo y enterarse en el momento en que ocurre. Cada operador lo abre en **su PC**, junto a otras herramientas.

Hoy la interfaz es prolija pero no ayuda a esa tarea: una caída de una torre aparece como 9 alarmas sueltas (una por AP),
todas «Sin clasificar» (5 de 1.668 alarmas fueron reconocidas); «Ahora» muestra cuatro números sin contexto; el filtro de
Alarmas es un formulario de 8 campos; nada avisa si el operador está en otra ventana.

El pedido es una interfaz **más profesional, moderna y agradable** que además **mejore los criterios y el uso**.

## Objetivos

1. En «Ahora», saber en segundos si se están perdiendo clientes, dónde, cuántos y por qué, sin cambiar de pantalla.
2. Una alarma por torre (cuando el backend ya la agrupa en un incidente), no una por AP.
3. Clientes perdidos como dato principal de cada alarma; gravedad derivada de eso.
4. Un **motivo probable** a la vista, con las señales que lo respaldan, que el operador confirma o corrige con un clic.
5. Enterarse de una alarma nueva aunque la pestaña no esté al frente.
6. Modo oscuro opcional por operador.

## No objetivos (este bloque)

- Detectar la pérdida **progresiva** (es el bloque 3: primero se analizan los datos). La interfaz deja lugar para el tipo
  «Progresiva» pero no lo inventa.
- Rediseñar APs, Reportes, Comparar, Ajustes y Usuarios (bloque 4), más allá de heredar el tema y el menú.
- Integrar Centinela (logs de MikroTik/UPS) para confirmar cortes de luz.
- Avisar fuera de Vigía (mail, WhatsApp, Telegram): el NOC no avisa a nadie.

## Anti-objetivos

- Que los **cortes de luz** confirmados molesten: el NOC los detecta con otras herramientas. Pero tampoco esconder una
  torre caída por enlace: Vigía no distingue luz de enlace (ver «Torre sin contacto»), así que nada se oculta solo.
- Que el diseño «moderno» baje la legibilidad o la densidad: es una herramienta de trabajo de muchas horas.
- Romper lo que funciona: gráficos de la alarma, Comparar, Reportes, CSV, accesos por rol, pruebas de contraste.
- Sumar carga al servidor (VM de 2 núcleos compartida con Centinela): nada de consultas pesadas nuevas por cada ronda.

## Restricciones

- Stack actual: React 19 + Vite + Tailwind 4 (tokens en `frontend/src/tema.css`), lucide-react, recharts, socket.io.
  Backend Node + Mongo 4.4 (sin `$getField`), contenedor con raíz de solo lectura.
- `src/utils/contraste.test.js` comprueba el contraste de los tokens: el tema oscuro tiene que pasar las mismas pruebas.
- Vigía se sirve por **HTTP** (`http://10.10.131.114:8081`). La API de notificaciones del navegador **solo funciona en
  contexto seguro (HTTPS o localhost)**. Ver «Avisos».
- Español en toda la interfaz y el código (como el resto del proyecto).
- Pruebas: backend `node --test` (con Mongo de prueba), frontend `node --test src/utils/*.test.js` (funciones puras).

## Enfoques considerados

| | Enfoque | Qué cuesta | Decisión |
|---|---|---|---|
| A | Evolucionar la base actual: mismos tokens y stack, componentes renovados, pantalla por pantalla | Poco riesgo, despliegues chicos, conserva pruebas | **Elegido** (recomendado y aceptado) |
| B | Migrar a una librería de componentes (shadcn/ui) | Migración de todas las pantallas a la vez, dependencias nuevas, rehacer pruebas | Descartado |
| C | Rehacer de cero como consola NOC | El más largo; tira lo que funciona (gráficos, reportes, comparar) | Descartado |

Para la pantalla «Ahora» se mostraron dos disposiciones y Hernán eligió la **B: lista de alarmas activas a la izquierda y
detalle de la elegida a la derecha** (la A era una lista de tarjetas que abre el detalle en otra pantalla).
El nombre se mantiene **«Alarmas»** (se propuso «Caídas» y Hernán prefirió «Alarmas», como nombre y como lógica:
cada fila es una alarma con gravedad y estado).

## Unidad de alarma (cómo se agrupa)

El backend ya agrupa: cada **evento** es la pérdida de clientes de un AP (`eventos`, clase `caida_clientes` o
`ap_sin_contacto`); varios eventos de una torre que coinciden forman un **incidente** (`incidentes`, alcance `torre` o
`red`). La interfaz muestra como **una alarma**:

- un **incidente** (torre o red), con sus eventos/AP plegados debajo; o
- un **evento suelto** (sin `incidenteId`), que es una alarma de un solo AP.

Un evento que pertenece a un incidente no aparece suelto. Esto aplica a «Ahora» y a «Alarmas».

## Datos de cada alarma

- **Clientes**: «antes → ahora». Antes = suma de `referencia` de sus eventos; ahora = clientes en línea actuales de esos
  AP (cerradas: clientes al cierre o los del cierre del evento). **Clientes perdidos** = antes − ahora (mínimo 0).
- **AP afectados**: «N de M AP de la torre» (M = AP conocidos de esa torre, sin los excluidos).
- **Tipo**:
  - *Toda la torre*: el incidente abarca todos los AP conocidos de la torre.
  - *AP sin respuesta*: clase `ap_sin_contacto`.
  - *Caída de clientes*: el resto.
  - *Torre sin contacto (luz o enlace)*: ver abajo.
  - (*Progresiva*: reservado para el bloque 3.)
- **Gravedad** (propuesta aceptada):
  - **Crítica**: toda la torre, o pérdida total (ahora = 0 con antes ≥ 5), o ≥ 50 clientes perdidos.
  - **Alta**: 20–49 clientes perdidos (y, en el bloque 3, las progresivas).
  - **Media**: < 20 clientes perdidos.
  - **Info**: alarma que el operador clasificó como «Corte de luz» (causa `corte_luz`). Deja de avisar.
- **Estado**: `abierto` → «Activa · sin reconocer»; `reconocido` → «Activa · reconocida»; `cerrado` → «Cerrada» con quién
  la cerró o reconoció si se sabe (si cerró sola: «Cerrada · se recuperó»).

### Torre sin contacto (luz o enlace)

Una alarma es «Torre sin contacto (luz o enlace)» cuando **todos sus AP** son de clase `ap_sin_contacto`, son **2 o más**,
y sus inicios caen dentro de **2 minutos** entre sí. Vigía no puede distinguir un corte de luz de una caída del enlace
(backhaul/switch) hacia la torre: en ambos casos los AP quedan inaccesibles. Por eso **no se oculta sola** (decisión de
Hernán, por recomendación): su gravedad sale de los clientes (normalmente Crítica) y el texto invita a confirmar con las
otras herramientas. Pasa a Info solo cuando el operador la clasifica como «Corte de luz». El atajo «Ocultar torres sin
contacto» la saca de la vista a pedido. Un AP solo sin contacto no se marca así (puede ser el AP). Umbrales en un solo
lugar para ajustarlos con datos.

### Motivo probable

Se arma con la evidencia que el motor ya guarda en cada episodio (`episodios[].evidencia`: campos discretos `rfFreq`,
`chWidth`, `txPower`, `dfsSts`, `gpsSync`, `rebCnt`, `firmware`, y numéricos `cpu`, `retransDl`, `frameDl`, `dropCount`,
`gpsSats`, con su estado «normal/fuera») y con la clase:

| Señal | Texto |
|---|---|
| clase `ap_sin_contacto` | AP sin respuesta |
| `rebCnt` subió / uptime bajo al volver | El AP se reinició |
| cambió `rfFreq` o `chWidth` | Cambio de canal |
| cambió `dfsSts` | DFS (radar) |
| `gpsSync` perdido o `gpsSats` fuera | Pérdida de GPS / sincronismo |
| `retransDl` o `frameDl` fuera | Interferencia o canal saturado |
| `firmware` cambió | Cambio de firmware |
| nada de lo anterior | Sin motivo visible |

Se muestra el primero que aplique en ese orden como **motivo probable** y la lista completa como **señales** (cada una
con ✓/✗ y el valor). En un incidente se resume sobre sus AP («7 de 9 AP se reiniciaron»).

**Confirmar / Corregir**: usa la clasificación existente (`PUT /api/alarmas/:id/clasificacion`, causas de
`backend/src/alarmas/causas.js`, **sin agregar causas**: Reportes no cambia) y el reconocimiento existente
(`POST /api/eventos/:id/reconocer`, `/api/incidentes/:id/reconocer`).

- *Confirmar* = reconocer + guardar la causa que corresponde al motivo. Solo aparece cuando hay correspondencia clara:
  reinicio, cambio de canal, DFS, GPS/sincronismo, interferencia y firmware → `radio_ap`. Para «AP sin respuesta»,
  «Torre sin contacto» y «Sin motivo visible» no hay Confirmar: solo *Corregir* (el operador elige: corte de luz, enlace,
  radio/AP…).
- *Corregir* = el diálogo de clasificación actual, con la causa sugerida preseleccionada si la hay.
- En un incidente se aplica a todas sus alarmas: ruta nueva `PUT /api/incidentes/:id/clasificacion` que clasifica cada
  alarma de sus eventos (decisión mía).

## Pantalla «Ahora» (opción B)

```
┌ franja ───────────────────────────────────────────────────────────────────────────┐
│ ● En vivo · datos de hace 12 s      308/310 AP · 4.163 clientes · −7 % vs. 1 h     │
├──────────────────────────────┬────────────────────────────────────────────────────┤
│ 2 alarmas activas            │ Iglesia Adoración · Cutral Co   [Crítica] [Activa]  │
│ ▌Iglesia Adoración  · 9 AP   │ 9 de 9 AP · 270 → 8 clientes · desde 10:26          │
│  −262 clientes · hace 6 min  │ [curva de clientes de la alarma, 6 h antes → ahora] │
│  [Crítica] [Toda la torre]   │ Motivo probable: AP sin respuesta en toda la torre  │
│ ▌AP217 Nahuel Huapi · 1 AP   │  ✗ AP que responden 0/9 · ✓ reinicio no · ✓ canal  │
│  −56 clientes · hace 2 h     │  ✓ GPS en sincronía · …                              │
│ ┄ 2 probables cortes de luz ▾│ [Confirmar motivo] [Corregir] [Abrir detalle]       │
├──────────────────────────────┴────────────────────────────────────────────────────┤
│ AP en la última hora (la grilla actual, con nombres completos y leyenda de códigos)│
└────────────────────────────────────────────────────────────────────────────────────┘
```

- Franja superior: estado en vivo con la **edad de los datos** y aviso de «datos viejos» si pasan 2 rondas sin muestra;
  AP en línea, clientes en línea y variación contra hace 1 h. Si no hay alarmas activas, la franja dice «Sin pérdidas
  de clientes» en verde y el panel derecho se reemplaza por las últimas alarmas cerradas.
- Lista izquierda: alarmas activas ordenadas por gravedad y luego por clientes perdidos; la primera queda elegida.
  Las «Torre sin contacto» se listan con su gravedad como las demás, con la leyenda «confirmar luz o enlace en las
  otras herramientas».
- Panel derecho: resumen, curva de clientes (la de la alarma guardada si existe; si no, la serie del AP/torre),
  motivo probable y señales, acciones.
- La grilla «AP en la última hora» se conserva abajo, con nombre completo al pasar el mouse, leyenda de «S/C» y «!»,
  y filas de AP con alarma resaltadas.
- Elegir una alarma actualiza la URL (`/?alarma=<id>`) para poder compartirla.

## Pantalla «Alarmas» (historial)

- Atajos (chips) arriba: **Hoy · Activas · Sin reconocer · Críticas · Ocultar torres sin contacto · Red ▾**, con su
  cantidad.
  «Más filtros ▾» despliega el formulario actual (fechas, torre, MAC, clase, clasificación, estado).
- Buscador único: AP, torre o MAC.
- Tabla: **Gravedad · Cuándo (inicio y duración) · Dónde (torre/AP, «N AP ▸» para desplegar) · Clientes (antes → ahora)
  · Tipo y motivo · Estado**. Borde izquierdo con el color de la gravedad.
- Al desplegar una alarma de torre: sus AP con «antes → ahora» cada uno y enlace a cada alarma de AP.
- «Comparar» y las casillas se conservan.
- Los filtros viven en la URL (como hoy).

## Detalle de una alarma (`/alarmas/:id`)

Se conserva la página actual (gráficos, tablas, CSV, comparar, episodios). Cambia la cabecera: arriba gravedad, estado,
clientes antes → ahora y el bloque **Motivo probable + señales + Confirmar/Corregir**, igual que en el panel de «Ahora»
(mismo componente). Para una alarma de torre, la página del incidente (`/incidentes/:id`) recibe la misma cabecera.

## Avisos

Cuando aparece una alarma activa nueva de gravedad **Crítica o Alta** (configurable por operador), o una activa **sube**
a esa gravedad (decisiones mías):

- Las que ya estaban activas al abrir la página no suenan (sí cuentan en el título).
- Se recuerda qué eventos ya se avisaron: si un evento suelto pasa a formar parte de un incidente, el incidente no vuelve
  a sonar por ese evento; suena solo si suma eventos nuevos que lo hacen subir de gravedad.
- Una alarma clasificada «Corte de luz» (Info) no avisa.

1. **Título de la pestaña**: «(2) Alarmas · Vigía»; vuelve a «Vigía» sin alarmas activas sin reconocer.
2. **Ícono de la pestaña** con punto rojo mientras haya activas sin reconocer.
3. **Sonido** corto, opcional (apagado por defecto; el navegador exige que el operador lo active con un clic).
4. **Notificación del navegador**: solo si la página corre en contexto seguro. Con el HTTP actual **no está disponible**;
   el código la usa si existe (`window.isSecureContext && "Notification" in window`) y si no, no la ofrece.

Las preferencias (sonido, gravedad mínima, tema) se guardan en el navegador del operador (`localStorage`, con try/catch).
Llegan por el socket que ya existe (las alarmas nuevas ya se publican para refrescar «Ahora»).

## Tema y estilo

- Tokens actuales para el tema claro; tema oscuro con los mismos nombres bajo `[data-tema="oscuro"]` (paleta de
  referencia: fondo `#0B1120`, tarjeta `#111827`, borde `#1F2937`, texto `#F1F5F9`, secundario `#94A3B8`), validado por
  `contraste.test.js`. Botón en el menú lateral; por defecto sigue la preferencia del sistema.
- Colores de gravedad: crítica (rojo), alta (ámbar), media (azul), info (gris). Nunca solo el color: siempre con texto.
- Inter y JetBrains Mono (números tabulares para cifras). Íconos lucide (sin emojis).
- Foco visible, `aria-live` para la franja de estado (un mensaje atómico, no cada número), `prefers-reduced-motion`.

## API y datos (cambios chicos)

- **Las reglas viven en el backend** (`backend/src/alarmas/vista.js`, funciones puras con pruebas): gravedad, tipo, torre
  sin contacto, motivo y señales. El backend manda los valores ya calculados y el frontend solo los muestra; así no hay
  dos copias de las reglas (el frontend se construye en otro contexto de Docker y no puede importar el backend).
- **Se guardan, no se recalculan en cada lectura**: cada evento suelto y cada incidente lleva un campo `vista`
  (`gravedad`, `tipo`, `torreSinContacto`, `clientesAntes`, `clientesAhora` o `clientesAlCierre`, `motivo`, `apAfectados`,
  `apTorre`) que el motor actualiza cuando el evento/incidente cambia, y un script de relleno lo completa para los
  existentes. Índices para los filtros de los atajos (`vista.gravedad` + `inicioTs`, `estado` + `inicioTs`).
- Identidad de una alarma: el `_id` del incidente si el evento pertenece a uno; si no, el del evento. Una URL con el id de
  un evento que luego se sumó a un incidente lleva al incidente. El estado de un incidente es el suyo (`incidentes.estado`).
- `/api/ahora` agrega `alarmasActivas` (lista agrupada con `vista`), armada de lo que ya lee (eventos abiertos/reconocidos
  e incidentes), sin consultas por ronda nuevas.
- `/api/alarmas` acepta `agrupar=1` y los filtros de los atajos (`gravedad`, `sinReconocer`, `ocultarTorreSinContacto`,
  `q`), con paginado. La lista no agrupada actual sigue funcionando (Comparar la usa).
- El socket que ya publica los cambios de «Ahora» manda también los ids de eventos de cada alarma activa y su gravedad, para
  que el navegador decida los avisos sin repetir.

## Pruebas

- Funciones puras (backend): gravedad, tipo, torre sin contacto, motivo probable y señales, correspondencia motivo→causa,
  agrupación. Frontend: título de la pestaña y decisión de avisar (sin repetir).
- Relleno de `vista` sobre una copia de los datos reales antes de desplegar.
- Rutas: `/api/ahora` y `/api/alarmas?agrupar=1` con Mongo de prueba (fixtures de una torre de 9 AP y de un AP suelto).
- Contraste del tema oscuro.
- Revisión en el navegador de las dos pantallas en claro y oscuro antes de desplegar.

## Lo que queda al constructor

- Componentes y estructura de archivos del frontend.
- Paginado y límites de `/api/alarmas?agrupar=1`.
- Cómo se dibuja la curva del panel cuando la alarma todavía no tiene línea de tiempo guardada.
- El sonido (archivo corto, licencia libre, o generado con WebAudio).
- El orden de despliegue (sugerido: `vista` + relleno → tema → Alarmas → Ahora → avisos).

## Decisiones tomadas por Claude (para revisar)

- Torre sin contacto: 2+ AP, todos sin contacto, inicios dentro de 2 min; no se oculta sola.
- Gravedad Info solo por clasificación «Corte de luz» del operador.
- Correspondencia motivo→causa y qué motivos no tienen «Confirmar».
- Ruta nueva para clasificar un incidente entero.
- Reglas en el backend y guardadas en `vista`; relleno de lo existente.
- Reglas de aviso (nuevas o que suben; no al abrir; sin repetir al agruparse).
- Paleta del tema oscuro y que por defecto siga al sistema.
