#!/bin/bash
# Copia de la base de Vigía, para cron. Domingo: base completa. Los demás días: todo menos las mediciones, que pesan y vencen solas.
#   copia-mongo.sh                      copia del día y rotación
#   copia-mongo.sh --prueba [completa]  copia sin borrar nada: ni copias viejas ni el contenedor auxiliar
#   copia-mongo.sh --estado             última copia; sale con 1 si falló o tiene más de 26 h
#   copia-mongo.sh --ver-rotacion       qué copias borraría hoy, sin borrarlas
# La copia trae los usuarios con su contraseña cifrada: carpeta y archivos quedan solo para el dueño.
set -Eeuo pipefail
umask 077

DIR=${COPIAS_DIR:-$HOME/respaldos/maestrohub}
MONGO=${COPIAS_MONGO:-maestrohub-mongodb}
IMAGEN=mongo:4.4
MINIMO_LIBRE_MB=10240
declare -A GUARDAR=([diaria]=7 [completa]=4)
SIN_MEDICIONES=(metricas_ap estado_ap muestras_recolector sesiones)
SELLO=$(date +%Y%m%d-%H%M%S)
# Aparte de las copias y legible por el backend, que lo monta de solo lectura: dice cómo salió la última, nada más.
ESTADO=${COPIAS_ESTADO:-$(dirname "$(readlink -f "$0")")/../estado-copias/estado.json}

# Copias de un tipo que sobran, de la más nueva a la más vieja. Solo nombres con la forma exacta que pone este script.
sobrantes() {
  find "$DIR" -maxdepth 1 -type f -regextype posix-extended -regex ".*/maestrohub-$1-[0-9]{8}-[0-9]{6}\.archive\.gz" | sort -r | tail -n +$((GUARDAR[$1] + 1))
}

anotar() { # ok|error, texto
  python3 - "$ESTADO" "$1" "$TIPO" "$2" "${ARCHIVO:-}" "${BYTES:-0}" "$SECONDS" <<'PY'
import json, os, sys, time
ruta, res, tipo, texto, archivo, b, s = sys.argv[1:]
try: previo = json.load(open(ruta))
except Exception: previo = {}
ahora = int(time.time())
nuevo = {"resultado": res, "tipo": tipo, "detalle": texto, "ts": ahora, "segundos": int(s), "ultimaBuena": previo.get("ultimaBuena")}
if res == "ok": nuevo["ultimaBuena"] = {"ts": ahora, "tipo": tipo, "archivo": archivo, "bytes": int(b)}
with open(ruta + ".nuevo", "w") as f: json.dump(nuevo, f, ensure_ascii=False)
os.chmod(ruta + ".nuevo", 0o644)
os.replace(ruta + ".nuevo", ruta)
PY
}

fallar() { trap - ERR; echo "$(date '+%F %T') ERROR $1" >&2; anotar error "$1"; exit 1; }

ver_estado() {
  python3 - "$ESTADO" <<'PY'
import json, sys, time
try: e = json.load(open(sys.argv[1]))
except Exception: print("Todavía no hay ninguna copia."); sys.exit(1)
b = e.get("ultimaBuena"); h = (time.time() - b["ts"]) / 3600 if b else None
print("Último intento:", e["resultado"], "-", e["tipo"], "-", e["detalle"])
print("Última buena:", f'{b["archivo"]} ({b["bytes"] / 1e6:.0f} MB, hace {h:.1f} h)' if b else "ninguna")
sys.exit(0 if e["resultado"] == "ok" and h <= 26 else 1)
PY
}

PRUEBA=0
TIPO=diaria
[ "$(date +%u)" = 7 ] && TIPO=completa
case "${1:-}" in
  "") ;;
  --prueba) PRUEBA=1; TIPO=${2:-diaria}; [ -n "${GUARDAR[$TIPO]:-}" ] || { echo "Tipo desconocido: $TIPO" >&2; exit 2; } ;;
  --estado) ver_estado; exit ;;
  --ver-rotacion) for t in diaria completa; do sobrantes "$t"; done; exit ;;
  *) echo "Opción desconocida: $1" >&2; exit 2 ;;
esac

mkdir -p "$DIR"
exec 9> "$DIR/.cerrojo"
flock -n 9 || { echo "Ya hay otra copia en curso." >&2; exit 1; }
# Dentro de un $(...) solo se sale: el error lo anota una vez el proceso principal.
trap '[ "$BASH_SUBSHELL" = 0 ] || exit 1; fallar "error inesperado (línea $LINENO del script)"' ERR

LIBRE=$(df -Pm "$DIR" | awk 'NR == 2 { print $4 }')
[ "$LIBRE" -ge "$MINIMO_LIBRE_MB" ] || fallar "quedan $LIBRE MB libres y hacen falta $MINIMO_LIBRE_MB"

[ "$(docker inspect -f '{{.State.Running}}' "$MONGO" 2>/dev/null || true)" = true ] || fallar "la base ($MONGO) no está en marcha"
RED=$(docker inspect -f '{{range $k, $v := .NetworkSettings.Networks}}{{$k}}{{"\n"}}{{end}}' "$MONGO" | head -1)
BASE=$(docker exec "$MONGO" printenv MONGO_INITDB_DATABASE)
USUARIO=$(docker exec "$MONGO" printenv MONGO_INITDB_ROOT_USERNAME)
EXCLUIR=()
[ "$TIPO" = completa ] || for c in "${SIN_MEDICIONES[@]}"; do EXCLUIR+=(--excludeCollection "$c"); done
AUXILIAR=(--rm)
[ "$PRUEBA" = 0 ] || AUXILIAR=()

# En un contenedor aparte y con límites: la base en uso está cerca de su tope de memoria. La clave entra por la entrada
# estándar, así no queda en disco ni en la lista de procesos.
PARCIAL=$DIR/en-curso.parcial
docker exec "$MONGO" printenv MONGO_INITDB_ROOT_PASSWORD \
  | python3 -c 'import json, sys; print("password: " + json.dumps(sys.stdin.read().rstrip("\n")))' \
  | docker run -i "${AUXILIAR[@]}" --name "maestrohub-copia-$SELLO" --network "$RED" --memory 1g --cpus 2 --entrypoint mongodump "$IMAGEN" \
      --config /dev/stdin --host "$MONGO" --username "$USUARIO" --authenticationDatabase admin --db "$BASE" "${EXCLUIR[@]}" \
      --numParallelCollections 1 --gzip --archive > "$PARCIAL" 2> "$DIR/ultima.log" \
  || fallar "no se pudo copiar la base; el detalle está en ultima.log, junto a las copias"
grep -q "done dumping $BASE.alarmas " "$DIR/ultima.log" || fallar "la copia no trae las alarmas"
gzip -t < "$PARCIAL" || fallar "el archivo quedó dañado"

ARCHIVO=$DIR/maestrohub-$TIPO-$SELLO.archive.gz
mv -n "$PARCIAL" "$ARCHIVO"
BYTES=$(stat -c %s "$ARCHIVO")
(cd "$DIR" && sha256sum "${ARCHIVO##*/}" > "$ARCHIVO.sha256")

# Recién con la copia nueva verificada se borran las que sobran.
sobrantes "$TIPO" | while IFS= read -r viejo; do
  if [ "$PRUEBA" = 1 ]; then echo "prueba, no se borra: $viejo"; else rm -f -- "$viejo" "$viejo.sha256"; fi
done
anotar ok "$((BYTES / 1000000)) MB"
echo "$(date '+%F %T') copia $TIPO lista: $ARCHIVO, $((BYTES / 1000000)) MB en $SECONDS s"
