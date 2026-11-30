# Vigía NOC: Reportes, APs, ficha de AP, Ajustes y Mi cuenta (bloque 4) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Reportes como ranking operativo con «Armar pedido», APs como vista operativa de la red, y ficha de AP, Ajustes y Mi cuenta coherentes con el bloque 1.

**Architecture:** Dos agregaciones baratas en el backend sobre `alarmas_vista` (resumen del período) y sobre `estado_ap` de la última hora + `alarmas_vista` (estado y alarmas por AP). El frontend arma el texto del pedido con funciones puras y lo copia con un cuadro que funciona sin HTTPS.

**Tech Stack:** Node 22 + Express + Mongo 4.4, React 19 + Vite + Tailwind 4 + lucide-react + recharts, `node --test`.

**Spec:** `docs/superpowers/specs/2026-11-30-vigia-noc-pantallas-design.md` (leerla con este plan; incluye «Respuestas a la revisión del constructor»).

## Global Constraints

- Español en interfaz, código y commits (`Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`).
- Mongo 4.4; toda lectura con `limit` y `maxTimeMS`; nada que lea `alarmas`, `metricas_ap` o `estado_ap` completos.
- AP de la lista negra (`config.excluidos`) fuera de todo; alarmas `prolongado: true` fuera de los reportes.
- Solo tokens de `frontend/src/tema.css` (claro y oscuro); nunca solo color; íconos lucide.
- Clientes afectados: totales y torres = suma de `clientesPerdidos` por alarma; AP = suma por AP de `antes − (min ?? ahora)` de `aps[]`; los null no suman.
- Motivo más frecuente = moda de `motivo.clave`; empate por precedencia sin_respuesta, reinicio, canal, dfs, gps, interferencia, firmware, sin_motivo.
- Estado de AP: `alarma` > `sin_contacto` > `en_linea` > `sin_datos`.
- Pedido de torre: hasta 20 AP y «y N más».
- Pruebas: backend `cd backend && bash tests/mongo-prueba.sh up && npm test`; frontend `cd frontend && npm test`; compilación `docker build -q -t vigia-front-prueba ./frontend`.

## Review Focus

1. Período con alarmas de AP en lista negra o prolongadas: no aparecen en totales ni rankings.
2. Alarma de torre con 9 AP: cuenta 1 en el ranking de torres y 1 para cada AP en el de AP; clientes no se duplican dentro de cada ranking.
3. AP sin muestra en la última hora: estado `sin_datos`, no «en línea».
4. «Copiar» sin `navigator.clipboard` (HTTP): el texto queda seleccionado y visible; nunca falla en silencio.
5. Período de un día sin alarmas: Reportes muestra el resumen en cero y rankings vacíos con texto, sin errores.

---

### Task 1: Resumen del período (backend)

**Files:** Create `backend/src/repos/reportesNoc.js`, `backend/tests/repos.reportesNoc.test.js`; Modify `backend/src/rutas/reportes.js`, `backend/tests/rutas.test.js` (o el archivo de rutas de reportes que exista), `backend/app.js` (repos).

**Interfaces:**
- Produces `resumenPeriodo({ desde, hasta, red, excluidos: Set<string> }) -> { desde, hasta, totales: { alarmas, clientesAfectados, torres, sinClasificar }, torres: [{ torre, alarmas, clientesAfectados, aps, motivo, ultimaTs }], aps: [{ mac, nombre, torre, alarmas, clientesAfectados, motivo, ultimaTs }], causas: [{ causa, n }], tipos: [{ tipo, n }], horas: number[24] }` (rankings ordenados por alarmas desc, luego clientes desc; tope 100; `horas` en hora local America/Argentina/Buenos_Aires de `inicioTs`).
- Ruta `GET /api/reportes/resumen?desde&hasta[&red]` (exige sesión como las demás; valida rango ≤ 90 días con el mismo validador que la ruta de coincidencias).

- [ ] **Step 1:** Pruebas con fixture en el Mongo de prueba: 2 torres (una con alarma de 9 AP), un AP en lista negra, una alarma `prolongado: true`, causas null y no null, inicios a distintas horas locales. Asserts: totales exactos; torre con la alarma de 9 AP cuenta 1 alarma; cada uno de sus AP cuenta 1 (RF 2); el AP excluido y la prolongada no aparecen (RF 1); `horas[h]` en hora local; motivo por moda con empate por precedencia; período vacío → ceros y arrays vacíos (RF 5).
- [ ] **Step 2:** Correr → FAIL.
- [ ] **Step 3:** Implementar con una lectura acotada de `alarmas_vista` (`find` por `inicioTs` y red, proyección sin `senales`, `limit` 5000, `maxTimeMS`) y agregación en Node; nombres de AP desde `aps[].nombre`.
- [ ] **Step 4:** Suite backend → PASS.
- [ ] **Step 5:** Commit `feat(reportes): resumen del período para el NOC`.

### Task 2: Estado y alarmas por AP en /api/aps (backend)

**Files:** Modify `backend/src/rutas/aps.js`, `backend/src/repos/vistas.js` (o un repo nuevo chico), `backend/tests/rutas.test.js`.

**Interfaces:**
- Produces: cada AP de `GET /api/aps` agrega `estado: "alarma"|"sin_contacto"|"en_linea"|"sin_datos"`, `clientes: number|null` (última muestra no hueco de la última hora; `leerEstadosGrilla` o equivalente acotado a la última hora), `alarmas7d: number`, `alarmaActiva: boolean` (vista abierta/reconocida, no prolongada, que contiene su mac). Orden y campos actuales sin cambios.
- Repo: `contarAlarmasPorMac({ desde }) -> Map<mac, n>` y `macsConAlarmaActiva() -> Set<mac>` sobre `alarmas_vista`.

- [ ] **Step 1:** Pruebas: AP con muestra `enLinea:false` → `sin_contacto`; AP sin muestra en la última hora → `sin_datos` (RF 3); AP con vista activa → `alarma` aunque esté en línea; una vista prolongada no lo marca; `alarmas7d` cuenta una vez por alarma.
- [ ] **Step 2:** FAIL. **Step 3:** Implementar. **Step 4:** Suite backend → PASS. **Step 5:** Commit `feat(aps): estado, clientes y alarmas por AP`.

### Task 3: Funciones puras y cuadro «Armar pedido» (frontend)

**Files:** Create `frontend/src/utils/pedido.js` (+ test), `frontend/src/utils/periodo.js` (+ test), `frontend/src/componentes/DialogoPedido.jsx`; Modify `frontend/src/utils/aps.js` (+ test).

**Interfaces:**
- `textoPedidoAp({ ap, alarmas, periodo, origen }) -> string` y `textoPedidoTorre({ torre, aps, alarmas, periodo, origen }) -> string` con el formato del ejemplo de la spec (identidad, período, cantidad, clientes, motivo más frecuente «(k de n)», clasificación, hasta 5 últimas, enlace); torre: hasta 20 AP y «y N más».
- `rangoPeriodo(clave: "hoy"|"7d"|"30d", ahora: number) -> { desde, hasta }` en hora local, último día completo.
- `ordenarAps(aps, { columna, sentido })`, `filtrarAps(aps, { q, red, torre, estado })` (orden por defecto: alarma, sin_contacto, resto por nombre).
- `DialogoPedido({ texto, alCerrar })`: `<textarea readonly>` con el texto ya seleccionado y botón «Copiar» (usa `navigator.clipboard` si existe; si no, `execCommand("copy")`); muestra «Copiado» o «Seleccionado: copialo con Ctrl+C» (RF 4).

- [ ] **Step 1:** Pruebas de las funciones puras con los valores del ejemplo de la spec (AP118 Aguas) y de una torre con 25 AP («y 5 más»); `rangoPeriodo("hoy", …)` a medianoche local; orden y filtros de APs.
- [ ] **Step 2:** FAIL. **Step 3:** Implementar. **Step 4:** `npm test` y build → PASS. **Step 5:** Commit `feat(ui): texto del pedido a campo, períodos y orden de APs`.

### Task 4: Pantalla Reportes

**Files:** Modify `frontend/src/paginas/Reportes.jsx` (la pantalla actual pasa a `componentes/AnalisisAvanzado.jsx` sin cambios de comportamiento); Create `frontend/src/componentes/ResumenReportes.jsx`.

- Consumes Task 1 (`/api/reportes/resumen`), Task 3 (`rangoPeriodo`, `textoPedido*`, `DialogoPedido`).
- Pestañas «Resumen» (por defecto) y «Análisis avanzado» (en la URL `?vista=avanzado`). Período por atajos + personalizado, red opcional; resumen; rankings de torres y AP (top 15, «ver todas»), con enlace a Alarmas filtrada y «Armar pedido» (pide `/api/alarmas?agrupar=1&mac|torre&desde&hasta` y `/api/aps` para la identidad); repartos por causa, tipo y hora (barras simples). Estados: cargando, error con reintentar, vacío (RF 5).
- [ ] Steps: implementar; `npm test` y build; commit `feat(ui): Reportes con ranking de torres y AP y pedido a campo`.

### Task 5: Pantalla APs y ficha de AP

**Files:** Modify `frontend/src/paginas/APs.jsx`, `frontend/src/paginas/Ap.jsx`.

- Consumes Task 2 (campos nuevos), Task 3 (orden/filtros, pedido, diálogo).
- APs: columnas Estado (texto + ícono), Clientes, Alarmas 7 d, Torre, Red, Modelo, Firmware, IP; orden por encabezado; filtros buscador/red/torre/estado; paginado de 100; menú por fila (Ver ficha · Ver alarmas · Armar pedido).
- Ficha: cabecera con estado, clientes, alarmas 7 d, motivo más frecuente, última alarma y «Armar pedido» (datos de `/api/alarmas?agrupar=1&mac=…&desde=7d`).
- [ ] Steps: implementar; `npm test` y build; commit `feat(ui): APs operativa y cabecera de la ficha con pedido`.

### Task 6: Ajustes, Mi cuenta, Comparar y Usuarios

**Files:** Modify `frontend/src/paginas/Ajustes.jsx` (y `utils/ajustes.js` si agrupa campos), `frontend/src/paginas/Cuenta.jsx`, `frontend/src/componentes/MenuLateral.jsx`, `frontend/src/paginas/Comparar.jsx`, `frontend/src/paginas/Usuarios.jsx`.

- Ajustes en secciones de la spec (Caídas bruscas, Pérdida progresiva con el texto nuevo, Recuperación, Sin contacto y Torres y red plegadas, Lista negra); mismas validaciones y guardado (las pruebas de `ajustes.test.js` siguen verdes).
- «Mi cuenta»: título y menú; secciones Contraseña, Avisos de alarmas, Tema (claro / oscuro / del sistema).
- Comparar y Usuarios: botones primarios con `sobre-acento`, encabezados y estados vacíos como el resto.
- [ ] Steps: implementar; `npm test` y build; commit `feat(ui): Ajustes por secciones, Mi cuenta y retoques`.

### Task 7: Despliegue y revisión

- [ ] Suites completas y build; imágenes `:antes-pantallas`; integrar (ff) en `vigia-epmp`; `docker compose build backend frontend` y `up -d --no-deps backend frontend`; healthy; `/api/salud` sin huecos.
- [ ] Revisión en Chrome (claro y oscuro): Reportes (Hoy/7 d/30 d, Armar pedido de un AP y de una torre, Análisis avanzado), APs (orden, filtros, estados), ficha, Ajustes, Mi cuenta; sin errores de consola.
- [ ] Push a GitHub (`vigia-epmp` y `main`), apagar Mongo de prueba.
