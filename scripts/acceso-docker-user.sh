#!/usr/bin/env bash
# Limita el puerto publicado de MaestroHub (por defecto 8081) a una red de gestión, con reglas en la cadena
# DOCKER-USER de iptables. Docker publica los puertos por DNAT y salta las reglas de ufw/INPUT, por eso va aquí.
#
# Uso:
#   scripts/acceso-docker-user.sh <rango-CIDR> [--puerto N]   permite ese rango y rechaza al resto
#   scripts/acceso-docker-user.sh --quitar [--puerto N]       quita las reglas de este script
#   scripts/acceso-docker-user.sh --persistir <rango-CIDR> [--puerto N]
#                                                             instala un servicio de systemd que las aplica en cada arranque
#   scripts/acceso-docker-user.sh --estado [--puerto N]       muestra las reglas actuales
# Ejemplo: sudo scripts/acceso-docker-user.sh 10.10.128.0/24
#
# Las reglas llevan el comentario "maestrohub-acceso-<puerto>"; el script solo toca las que tienen esa marca.
# Es idempotente: ejecutarlo dos veces deja las mismas reglas. Cambiar de rango reemplaza las anteriores.
#
# Se corre como root. NO se aplica solo: alguien con permisos decide el rango y lo ejecuta.
#
# Persistencia: las reglas de iptables se pierden al reiniciar. --persistir crea
# /etc/systemd/system/maestrohub-acceso-<puerto>.service (After=docker.service) que vuelve a aplicarlas al arrancar
# y las quita al detenerlo. Alternativa: iptables-persistent/netfilter-persistent, pero Docker recrea sus propias
# cadenas al iniciar y conviene que este servicio corra después de Docker.
#
# Lo que hace cada regla (el DNAT ya ocurrió cuando el paquete llega a DOCKER-USER, por eso se compara el puerto
# original del cliente con conntrack y no el puerto interno del contenedor):
#   1. ACCEPT  desde el rango permitido (se inserta primero)
#   2. REJECT  el resto (se inserta después, debajo del ACCEPT: si falla, el puerto queda abierto, no cerrado para todos)
# Si al quitar reglas viejas falla un borrado, el script se detiene e informa cuántas quitó.
# Solo alcanzan conexiones nuevas que llegaron por DNAT al puerto publicado (--ctstate DNAT), no las salientes de
# otros contenedores que casualmente usen ese puerto de destino. Probar con curl desde la propia VM NO prueba esto:
# el tráfico local no pasa por DOCKER-USER. Hay que probar desde un equipo dentro del rango y desde uno fuera.
set -euo pipefail

PUERTO=8081
CADENA=DOCKER-USER

uso() { sed -n '2,13p' "$0" | sed 's/^# \{0,1\}//' >&2; }
error() { echo "error: $*" >&2; }

# Valida a.b.c.d/n: cuatro octetos de 0 a 255 y máscara de 0 a 32. Sin ceros a la izquierda.
cidr_valido() {
  local cidr=$1 ip mascara o
  [[ $cidr =~ ^[0-9]{1,3}(\.[0-9]{1,3}){3}/[0-9]{1,2}$ ]] || return 1
  ip=${cidr%/*}
  mascara=${cidr#*/}
  (( 10#$mascara <= 32 )) || return 1
  local IFS=.
  # shellcheck disable=SC2086  # separación por puntos intencional
  set -- $ip
  for o in "$@"; do
    [[ $o == 0 || $o =~ ^[1-9][0-9]*$ ]] || return 1
    (( o <= 255 )) || return 1
  done
}

puerto_valido() { [[ $1 =~ ^[1-9][0-9]{0,4}$ ]] && (( $1 <= 65535 )); }

MODO=aplicar
RANGO=
while (( $# > 0 )); do
  case $1 in
    --quitar) MODO=quitar ;;
    --estado) MODO=estado ;;
    --persistir) MODO=persistir ;;
    --puerto)
      [[ $# -ge 2 ]] || { error "--puerto necesita un número"; exit 2; }
      puerto_valido "$2" || { error "puerto inválido: $2"; exit 2; }
      PUERTO=$2
      shift ;;
    -h|--help) uso; exit 0 ;;
    -*) error "opción desconocida: $1"; uso; exit 2 ;;
    *)
      [[ -z $RANGO ]] || { error "solo se admite un rango"; exit 2; }
      RANGO=$1 ;;
  esac
  shift
done

case $MODO in
  aplicar|persistir)
    [[ -n $RANGO ]] || { error "falta el rango, por ejemplo 10.10.128.0/24"; uso; exit 2; }
    cidr_valido "$RANGO" || { error "rango inválido: '$RANGO' (se espera a.b.c.d/n, por ejemplo 10.10.128.0/24)"; exit 2; }
    ;;
  quitar|estado)
    [[ -z $RANGO ]] || { error "$MODO no recibe rango"; exit 2; }
    ;;
esac

MARCA="maestrohub-acceso-$PUERTO"

# Todo lo que sigue toca iptables: solo se llega aquí con los argumentos ya validados.
[[ $(id -u) -eq 0 ]] || { error "hay que correrlo como root (sudo)"; exit 1; }
command -v iptables >/dev/null || { error "no se encontró iptables"; exit 1; }
iptables -n -L "$CADENA" >/dev/null 2>&1 || { error "no existe la cadena $CADENA: ¿está corriendo Docker?"; exit 1; }

# Especificación común de cada regla; $1 = origen, $2 = acción. Una palabra por línea para armar el arreglo de iptables.
regla() {
  printf '%s
' -s "$1" -p tcp -m conntrack --ctstate DNAT --ctorigdstport "$PUERTO" --ctdir ORIGINAL -m comment --comment "$MARCA" -j "$2"
}

# Reglas de esta marca tal como las imprime iptables -S (la marca no lleva espacios, así que sale sin comillas).
# Se compara la marca completa para que el puerto 1000 no confunda las reglas del 10000.
reglas_propias() {
  iptables -S "$CADENA" | grep -E -- "--comment \"?$MARCA\"?( |\$)" || true
}

insertar() { # $1 = posición, $2 = origen, $3 = acción
  local -a spec
  mapfile -t spec < <(regla "$2" "$3")
  iptables -I "$CADENA" "$1" "${spec[@]}"
}

quitar_reglas() {
  local n=0 linea
  local -a spec
  while IFS= read -r linea; do
    # "-A DOCKER-USER <spec>" -> "-D DOCKER-USER <spec>"; las palabras no llevan espacios.
    read -r -a spec <<<"${linea#-A "$CADENA" }"
    if ! iptables -D "$CADENA" "${spec[@]}"; then
      # Se para aquí: seguir dejaría un estado a medias (por ejemplo un REJECT sin su ACCEPT).
      error "no se pudo quitar la regla: $linea"
      error "reglas quitadas antes del fallo: $n. Revisar con: $0 --estado --puerto $PUERTO"
      exit 1
    fi
    n=$((n + 1))
  done < <(reglas_propias)
  echo "reglas quitadas: $n"
}

case $MODO in
  estado)
    salida=$(reglas_propias)
    echo "${salida:-sin reglas de $MARCA en $CADENA}"
    ;;
  quitar)
    quitar_reglas
    echo "El puerto $PUERTO vuelve a quedar abierto para todos los orígenes que Docker publique."
    echo "Si instaló el servicio de systemd, las reglas vuelven en el próximo arranque o reinicio del servicio."
    echo "Para desinstalarlo: systemctl disable --now maestrohub-acceso-$PUERTO.service && rm /etc/systemd/system/maestrohub-acceso-$PUERTO.service && systemctl daemon-reload"
    ;;
  aplicar)
    # Se reemplaza todo lo anterior con la marca: así el resultado no depende de cuántas veces se corrió ni del rango previo.
    quitar_reglas
    # Primero el ACCEPT arriba de todo y después el REJECT justo debajo: si el REJECT falla, nadie queda afuera.
    insertar 1 "$RANGO" ACCEPT
    insertar 2 0.0.0.0/0 REJECT
    echo "Reglas aplicadas en $CADENA para el puerto $PUERTO:"
    echo "  - acepta desde $RANGO"
    echo "  - rechaza el resto"
    reglas_propias
    echo
    echo "No son persistentes: se pierden al reiniciar la VM o el servicio de Docker."
    echo "Para que se apliquen en cada arranque: $0 --persistir $RANGO --puerto $PUERTO"
    echo "Para deshacerlas ahora:                 $0 --quitar --puerto $PUERTO"
    ;;
  persistir)
    UNIDAD="/etc/systemd/system/maestrohub-acceso-$PUERTO.service"
    SCRIPT=$(readlink -f "$0")
    cat > "$UNIDAD" <<UNIT
[Unit]
Description=Limita el puerto $PUERTO de MaestroHub a $RANGO (DOCKER-USER)
After=docker.service
Requires=docker.service

[Service]
Type=oneshot
RemainAfterExit=yes
ExecStart=$SCRIPT $RANGO --puerto $PUERTO
ExecStop=$SCRIPT --quitar --puerto $PUERTO

[Install]
WantedBy=multi-user.target
UNIT
    systemctl daemon-reload
    # enable + restart (y no enable --now): si el servicio ya estaba activo, --now no hace nada y el rango nuevo
    # de la unidad rescrita no se aplicaría. El restart corre ExecStop (--quitar) y luego ExecStart (aplica).
    systemctl enable "maestrohub-acceso-$PUERTO.service"
    systemctl restart "maestrohub-acceso-$PUERTO.service"
    echo "Servicio instalado y activo: $UNIDAD"
    echo "Se vuelve a aplicar en cada arranque, después de Docker. Reglas resultantes:"
    reglas_propias
    echo "Para quitarlo: systemctl disable --now maestrohub-acceso-$PUERTO.service && rm $UNIDAD"
    ;;
esac
