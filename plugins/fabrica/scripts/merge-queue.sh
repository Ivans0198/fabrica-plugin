#!/usr/bin/env bash
# Mergea en serie, en el orden dado, PRs que tocan los mismos archivos.
# Uso: fabrica-merge-queue [--method merge|squash|rebase] PR [PR...]
#
# Por cada PR: lo pasa a listo (los del worker salen en borrador), lo pone al
# día con la base, espera a que la CI termine y lo mergea. Después el
# siguiente, que ya se pone al día contra lo recién mergeado. En el primero
# que no queda verde se detiene y no toca los que siguen: ese se arregla (o
# se aceptan sus capturas) y la cola se vuelve a correr desde él.
#
# El método sale de --method, si no de factory.json → mergeMethod, y si no
# es merge.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib/factory-config.sh
source "$HERE/lib/factory-config.sh"

die() { echo "❌ $*" >&2; exit 64; }
usage() { sed -n '3p' "${BASH_SOURCE[0]}" | sed 's/^# *//' >&2; exit 64; }

METHOD=""
PRS=()
while [ $# -gt 0 ]; do
  case "$1" in
    --method) [ $# -ge 2 ] || usage; METHOD=$2; shift 2 ;;
    -h | --help) usage ;;
    *) [[ "$1" =~ ^[0-9]+$ ]] || die "'$1' no es un número de PR"; PRS+=("$1"); shift ;;
  esac
done
[ "${#PRS[@]}" -gt 0 ] || usage
[ -n "$METHOD" ] || METHOD=$(factory_read_value mergeMethod)
METHOD=${METHOD:-merge}
case "$METHOD" in
  merge | squash | rebase) ;;
  *) die "método '$METHOD' no existe: usa merge, squash o rebase" ;;
esac

command -v gh >/dev/null || die "Falta 'gh' (GitHub CLI)"

SETTLE=${FABRICA_MERGE_QUEUE_SETTLE:-20}
INTERVAL=${FABRICA_MERGE_QUEUE_INTERVAL:-30}

rest() {
  local i=$1
  [ "$i" -lt "${#PRS[@]}" ] || return 0
  echo "Sin tocar: ${PRS[*]:$i}" >&2
}

for i in "${!PRS[@]}"; do
  pr=${PRS[$i]}
  state=$(gh pr view "$pr" --json state -q .state)
  case "$state" in
    MERGED) echo "✓ #$pr ya estaba mergeado"; continue ;;
    OPEN) ;;
    *) echo "❌ #$pr está $state" >&2; rest $((i + 1)); exit 1 ;;
  esac
  echo "→ #$pr"
  gh pr ready "$pr" >/dev/null 2>&1 || true
  # Sin cambios nuevos en la base, update-branch no hace nada; con conflictos
  # falla y la cola se detiene ahí.
  if ! gh pr update-branch "$pr" >/dev/null 2>&1; then
    if [ "$(gh pr view "$pr" --json mergeable -q .mergeable 2>/dev/null)" = CONFLICTING ]; then
      echo "❌ #$pr tiene conflictos con la base; resuélvelos y vuelve a correr la cola desde #$pr." >&2
      rest $((i + 1))
      exit 1
    fi
  fi
  # Los checks del commit nuevo tardan unos segundos en aparecer; sin esta
  # espera, --watch vería los del commit anterior, ya verdes.
  sleep "$SETTLE"
  if ! gh pr checks "$pr" --watch --fail-fast --interval "$INTERVAL"; then
    echo "❌ #$pr no quedó verde. Arréglalo, o acepta sus capturas si el cambio visual es el esperado, y vuelve a correr la cola desde #$pr." >&2
    rest $((i + 1))
    exit 1
  fi
  gh pr merge "$pr" "--$METHOD" --delete-branch
  echo "✓ #$pr mergeado"
done
