#!/usr/bin/env bash
# Linea de base: una fila por minuto durante 24 h (1440 filas) y termina sola.
# Solo HTTP GET a la portada y `free -m`. No toca ngn-app, oxidized ni su BD.
# Uso: nohup setsid backend/scripts/linea-base-ngn.sh >/dev/null 2>&1 &
set -u
DIR="${HOME}/mh-medicion"
CSV="${DIR}/linea-base.csv"
URL="http://127.0.0.1:8080/"
MAX=1440
mkdir -p "$DIR"
[ -s "$CSV" ] || echo "ts,http_ms,http_code,mem_disponible_mb" > "$CSV"
for ((i = 0; i < MAX; i++)); do
  ts=$(date -Iseconds)
  out=$(curl -s -o /dev/null --max-time 10 -w '%{time_total} %{http_code}' "$URL" 2>/dev/null) || out="0 000"
  set -- $out
  ms=$(awk -v t="$1" 'BEGIN{printf "%d", t*1000}')
  mem=$(free -m | awk '/^Mem:/{print $7}')
  echo "${ts},${ms},${2:-000},${mem}" >> "$CSV"
  sleep 60
done
