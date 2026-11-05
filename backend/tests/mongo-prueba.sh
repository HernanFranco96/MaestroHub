#!/usr/bin/env bash
# Mongo 4.4 temporal para pruebas. Uso: tests/mongo-prueba.sh up|down
# Solo toca el contenedor maestrohub-mongo-prueba (127.0.0.1:27118, datos en tmpfs).
set -euo pipefail
NOMBRE=maestrohub-mongo-prueba
case "${1:-up}" in
  up)
    if docker ps --format '{{.Names}}' | grep -qx "$NOMBRE"; then echo "ya activo: $NOMBRE"; exit 0; fi
    docker run -d --rm --name "$NOMBRE" --memory 400m --tmpfs /data/db \
      -p 127.0.0.1:27118:27017 mongo:4.4 --nojournal --wiredTigerCacheSizeGB 0.25 >/dev/null
    for _ in $(seq 1 30); do
      if docker exec "$NOMBRE" mongo --quiet --eval 'db.adminCommand({ping:1}).ok' 2>/dev/null | grep -qx 1; then
        echo "listo: mongodb://127.0.0.1:27118"; exit 0
      fi
      sleep 1
    done
    echo "Mongo de prueba no respondio en 30 s" >&2; exit 1 ;;
  down)
    docker stop "$NOMBRE" >/dev/null 2>&1 && echo "detenido: $NOMBRE" || echo "no estaba activo: $NOMBRE" ;;
  *) echo "uso: $0 up|down" >&2; exit 2 ;;
esac
