# Fixtures

## yrigoyen-2026-11-05.json.gz

Corte de luz real en la torre Yrigoyen (2026-11-05), **confirmado por Hernán**. Son las 30 rondas (cada 30 s, unos 15 min)
medidas ese día, anonimizadas. Se usa en `replay.test.js` como caso etiquetado de falla de energía en una torre.

- Formato: gzip de `{ rondas: [{ ts, equipos: [...] }], afectados: [mac, ...] }`. Cada equipo repite el formato crudo de
  cnMaestro (`mac, pmac, mode, eType, lstUpd, online, offline, totalDevices, sys, radio, gps, alarms, model, tid, nid`),
  de modo que pasa por `normalizarRonda` igual que una respuesta real. `afectados` son las 13 MAC de los AP de la torre.
- Anonimizado con `scripts/anonimizar-grabacion.js`: MAC con HMAC y una clave aleatoria que se descartó (ya no se puede
  revertir; las MAC seudónimas empiezan en `02:`), torres como `torre-xxxxxx` salvo la afectada, que es `torre-Y`, y redes como
  `red-xxxx`. Sin nombres, IP, coordenadas, números de serie ni firmware. De `lastCls`/`lastRbt` solo se conservan `code` y `uTs`.
- La grabación no traía `tid`, `nid` ni `eType`: se agregaron con una tabla MAC-torre pedida una vez a la API real. Un AP que ya no
  está en la API tiene `tid: null`.
- Los SM traen solo `mac, pmac, mode, eType, lstUpd, sys.online, sys.dnTime, sys.lastCls`; **se quitó su `radio`** para quedar
  bajo los 5 MB (con radio superaba el límite). Los AP conservan las métricas que usa el motor.
- Hay 17 AP sin contacto desde la primera ronda, ajenos a torre-Y. Su causa se desconoce; la prueba solo congela lo observado.

Regenerar (necesita la grabación original y acceso a cnMaestro; la clave nueva produce otros seudónimos y obliga a
actualizar los nombres de torre de la prueba):

    node --env-file=../.env scripts/anonimizar-grabacion.js tabla /tmp/tabla.json
    node scripts/anonimizar-grabacion.js fixture ~/mh-medicion/rondas ~/mh-medicion/afectados.txt /tmp/tabla.json tests/fixtures/yrigoyen-2026-11-05.json.gz

Borrar `/tmp/tabla.json` al terminar: tiene nombres reales.
